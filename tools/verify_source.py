"""Validate the shipped tracks against the local pack. No game process needed."""
import base64
import json
import re
import struct
from pathlib import Path
from convert import read, txt, poses, combat_records, combat_rules, weapon_stats, pose_effect, bones

pack = json.loads((Path(__file__).resolve().parents[1]/'assets/data.json').read_text())
moves = {int(k): c for k,c in pack['moves'].items() if 'combat' in c}
expected = {*range(260,278), *range(279,308), *range(309,315), 331, *range(338,343),
            368,369,374,375,560,561,562,563,565,571,572,573}
original = poses(0)
expected.update(k for k,v in original.items() if v[1] and (
    226<=k<=259 or 315<=k<=328 or 332<=k<=336 or 343<=k<=364 or 370<=k<=373 or
    405<=k<=474 or 478<=k<=479 or 483<=k<=489 or 520<=k<=543 or
    556<=k<=559 or 566<=k<=570))
assert set(moves)==expected
amb = read('Common/character.amb')
act = re.sub('#.*','',txt('Common/character.act'))
records = combat_records()
for key,value in combat_rules().items():
    assert pack['rules'][key] == json.loads(json.dumps(value)),key
for weapon,model in zip(pack['weapons'],['w0_0','w7_0','w5_0','w8_0r','w1_0','w4_0','w9_0r','w10_0r','w11_0']):
    assert weapon['stats'] == weapon_stats(records,model)
for group in pack['groups']:
    tag = str(group[0]) + ('-'+str(group[-1]) if len(group)>1 else '')
    assert 'group('+tag+')' in act,tag
lookup={name.lower().replace('_',' '):n for n,(name,*_) in enumerate(bones(0))}
def sections(actor):
    chunks=re.split(r'(?im)^Pose[ \t]+(\d+)',txt(f'Pmodel/P{actor}.pos'))
    return {int(k):re.sub(r'\s+',' ',re.sub('#.*','',s)).strip().lower()
            for k,s in zip(chunks[1::2],chunks[2::2]) if int(k) in expected}
bodies=sections(0)
for actor in range(1,20):
    body=sections(actor)
    for k in expected:
        assert bodies[k]==body[k],(actor,k)
combat_file=(Path(__file__).resolve().parents[1]/'src/combat.ts').read_text()
blend_table=combat_file.split('const firstBlendEnd: Record<number, number> = {')[1].split('}')[0]
blend_ends={int(k):int(v) for k,v in re.findall(r'(\d+): (\d+)',blend_table)}
expected_ends={}
samples=windows=links=effects=sounds=trails=0
for k,c in moves.items():
    s,e=original[k][1:3]
    assert (s,e+int(k==314))==(c['start'],c['end'])
    raw=base64.b64decode(c['frames'])
    left_track=base64.b64decode(c['left'])
    assert len(raw)==560*(c['end']-s+1)
    for j in range(s,c['end']+1):
        # Independent byte comparison against the AMB source layout.
        i=j*698
        socket=i+526
        row=amb[i+29:i+521]+amb[socket+165:socket+193]+amb[socket+132:socket+160]+amb[socket:socket+12]
        assert row==raw[(j-s)*560:(j-s+1)*560],(k,j)
        left=amb[socket+99:socket+127]+amb[socket+66:socket+94]
        assert left==left_track[(j-s)*56:(j-s+1)*56],(k,j)
        samples+=1
    text=bodies[k]
    rates={n:rate for x,y,rate in c['rates'] for n in range(x,y+1)}
    assert set(rates)==set(range(s,e+1))
    for frame in range(s,e+1):
        rate=1.
        for rule in re.findall(r'(?:action|blend)\s*\{([^}]*)\}',text):
            fields=dict(re.findall(r'(start|end|speed)\s+([\d.]+)',rule))
            if int(fields['start'])<=frame<=int(fields['end']):rate=float(fields['speed'])
        assert rate==rates[frame],(k,frame,rate,rates[frame])
    action_frames=set()
    blend_frames=set()
    for kind,rule in re.findall(r'(action|blend)\s*\{([^}]*)\}',text):
        fields=dict(re.findall(r'(start|end)\s+(\d+)',rule))
        section=set(range(int(fields['start']),int(fields['end'])+1))
        if kind=='action':action_frames.update(section)
        else:
            action_frames.difference_update(section)
            blend_frames.update(section)
    if c['links'] and len(c['exits']) > 1:
        start = c['exits'][0]
        end = next(n for n in range(start+1,e+2) if n not in blend_frames or n in action_frames)-1
        if c['chain'][0][0] <= start and c['chain'][0][1] > end:
            expected_ends[k] = end
    assert c['exits']==[n for n in range(s+1,e+1) if n-1 in action_frames and n not in action_frames and n in blend_frames],k
    assert abs(c['intro']-sum(1/(30*rates[n]) for n in range(s,min(action_frames,default=s))))<1e-6,k
    time=re.search(r'nextpose\s*\{[^}]*time\s+([\d.]+)',text)
    assert c['transition']==(float(time[1]) if time else 0),k
    assert c['hits']==original[k][5] and c['chain']==original[k][6]
    for j,hit in enumerate(re.findall(r'attack\s*\{([^}]*)\}',text)):
        assert c['zones'][j]==[lookup.get(b,b) for b in re.findall('"([^"]+)"',hit)],(k,j)
        windows+=1
    match=re.search(r'\b'+str(k)+r'\s*\(([^)]*)\)',act)
    targets=list(map(int,re.findall(r'\d+',match[1]))) if match else []
    assert targets==c['links'],k
    assert set(targets)-expected<=({203,224,367} if k in (412,413) else set())
    links+=len(targets)
    auto=re.search(r'\blink\s+(\d+)',text)
    assert c['follow']==(int(auto[1]) if auto else None)
    drags=[list(map(float,re.findall(r'[\d.]+',drag))) for drag in re.findall(r'drag\s*\{([^}]*)\}',text)]
    assert drags==c['drags'], k
    trails+=len(drags)
    ef_id=re.search(r'effectid\s+pos(\d+)',text)
    if ef_id:
        num=int(ef_id[1])
        ef=read('SFX/pos%d.ef'%num)
        assert struct.unpack_from('<I',ef,11)[0]==len(c['layers'])+len(c['cues'])
        layers,cues=pose_effect(num)
    else:layers,cues=[],[]
    assert json.loads(json.dumps(layers))==c['layers'] and cues==c['cues']
    assert all(name in pack['sounds'] for _,name in c['audio'])
    effects+=len(layers)
    sounds+=len(cues)
    _,props,mods,offset,_=records[3,k]
    stats=c['combat']
    assert offset==stats['offset']
    assert stats['attackPercent']==sum(m[6] for m in mods if m[2]==3)
    assert props.get(16)==stats['onHitItem']
    item=props.get(16)
    rage=sum(m[6] for m in records[2,item][2] if m[2]==6) if item else 0
    assert rage==stats['rageDelta'],(k,rage)
print('Verified',len(moves),'clips x 20 actors,',samples,'AMB samples,',windows,'attack windows,',
      links,'ACT links,',effects,'layers,',sounds,'sound cues,',trails,'trails')

# Check the source selector and each frame of the four jump directions,
# fall, landing and variable side-impact clips for the whole roster.
assert blend_ends == expected_ends,(blend_ends,expected_ends)
loop_file=(Path(__file__).resolve().parents[1]/'src/reaction.ts').read_text()
loops={int(k):json.loads(v) for k,v in re.findall(r'(?m)^  (\d+): (\[[0-9., ]+\])',loop_file)}
assert set(loops)=={90,91,92,93,94,109,110,118,121}
for actor,person in enumerate(pack['people']):
    table=poses(actor)
    personal=read(f'Pmodel/P{actor}.amb')
    raw_pos=re.split(r'(?im)^Pose[ \t]+(\d+)',txt(f'Pmodel/P{actor}.pos'))
    reactions={int(k):re.sub('#.*','',s) for k,s in zip(raw_pos[1::2],raw_pos[2::2])}
    for k,params in loops.items():
        _,start,end,lo,hi=table[k][:5]
        speeds={a.lower():float(b) for a,b in re.findall(
            r'(?i)(action|blend)\s*\{[^}]*?speed\s+([\d.]+)',reactions[k])}
        rate=speeds.get('action',1)
        assert params==[lo-start,hi-start,rate,speeds.get('blend',rate)],(actor,k,params)
    for k in [*range(151,159),180,*range(90,101),*range(102,107),109,110,112,113,114,115,118,119,120,121]:
        src,s,e=table[k][:3]
        clip=person['walk'].get(str(k),pack['moves'][str(k)])
        link=re.search(r'(?im)^\s*link\s+(\d+)',reactions[k])
        if 95<=k<=120:assert clip.get('recovery')==(int(link[1]) if link else None),(actor,k)
        assert (s,e)==(clip['start'],clip['end']),(actor,k)
        raw=base64.b64decode(clip['frames'])
        source=personal if src else amb
        for j in range(s,e+1):
            i=j*698
            socket=i+526
            row=source[i+29:i+521]+source[socket+165:socket+193]+source[socket+132:socket+160]+source[socket:socket+12]
            assert row==raw[(j-s)*560:(j-s+1)*560],(actor,k,j)
print('Verified jumps, landings and side reactions for 20 actors')

impact=pack['fx']['spearImpacts']
assert set(map(int,impact))=={int(p) for k in [*range(279,295),338,562,563,571]
                              for hit in original[k][5] for p in hit[6:10] if p}
for key,entry in impact.items():
    k=int(key)
    assert entry['layers']==json.loads(json.dumps(pose_effect(k)[0]))
    assert pose_effect(k,file=f'SFX/w07bl{k:03d}.ef')[1]==[[0,entry['sound']]]
    assert entry['sound'] in pack['sounds']
    for layer in entry['layers']:
        texture=layer['texture']
        if texture:
            assert pack['fx']['substitutes'].get(texture,texture) in pack['textures']
print('Verified',len(impact),'spear reaction effects and W07 hit sounds')
