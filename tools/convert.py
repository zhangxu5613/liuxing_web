"""Offline conversion of user-supplied Meteor game files. All reads are local."""
import sys,struct,re,json,zipfile,base64,math
from pathlib import Path
from io import BytesIO
from PIL import Image
import numpy as np
root=Path(sys.argv[1]) if len(sys.argv)>1 else Path.home()/'Downloads'/'流星蝴蝶剑单机精简版'
files={str(f.relative_to(root)).lower():f for f in root.rglob('*') if f.is_file()}
def read(name):return files[name.lower()].read_bytes()
def txt(name):return read(name).decode('big5','replace').replace('\r','')
def gmb(name):
    stream=BytesIO(read(name+'.gmb'))
    def unpack(fmt):return struct.unpack('<'+fmt,stream.read(struct.calcsize('<'+fmt)))
    def i():return unpack('i')[0]
    def s():return stream.read(i()).decode('latin1')
    assert stream.read(10)==b'GMDL V1.00'
    tex=[s().lower() for _ in range(i())]
    mats=[(i(),s(),unpack('?'),s(),unpack('f')) for _ in range(i())]
    n,nd,nv,nf=unpack('4i')
    des=re.findall(r'Object (.*?)\n\{\s*Position:\s*(.*?)\n\s*Quaternion:\s*(.*?)\n(.*?)\n\}',txt(name+'.des'),re.S)
    out=[]
    for k in range(n):
        label=s()
        v,f=unpack('ii')
        vertices=np.array([unpack('6f4B2f') for j in range(v)])
        faces=np.array([unpack('4i3f')[:4] for j in range(f)],dtype=int)
        tag,pos,q,opt=des[k]
        out.append((label,vertices,faces,np.fromstring(pos,sep=' '),np.fromstring(q,sep=' '),opt))
    return tex,[m[0] for m in mats],out
def bones(n):
    raw=txt('pmodel/p%d.bnc'%n)
    b=re.findall(r'(?:bone|Dummey) (.*?)\n\{\s*parent (.*?)\n\s*pivot\s*(.*?)\n\s*quaternion\s*(.*?)\n',raw)
    return [[name.strip(),next((j for j,z in enumerate(b) if z[0].strip()==par.strip()),-1) if k<30 else [-1,13,33,17,35,25][k-30],list(map(float,(pos+' '+q).split()))] for k,(name,par,pos,q) in enumerate(b)]
def anim(name='Common/character.amb'):
    raw=read(name)
    b,d,n,hz=struct.unpack_from('<4i',raw,5)
    assert (b,d,hz)==(30,6,30)
    return np.ndarray((n,123),'<f',raw,29,(698,4)),np.ndarray((n,6,7),'<f',raw,526,(698,33,4))
def poses(n):
    raw=txt('pmodel/p%d.pos'%n)
    poses={}
    chunks=re.split(r'(?im)^Pose[ \t]+(\d+)',raw)
    for p,body in zip(chunks[1::2],chunks[2::2]):
        t=re.sub('#.*','',body)
        def value(k,t,d=0):
            a=re.search(r'(?im)^\s*'+k+r'\s+([\d.]+)',t)
            return float(a[1]) if a else d
        row=[int(value(k,t)) for k in ['source','Start','End','LoopStart','LoopEnd']]
        row.append([[value(k,m) for k in ['Start','End','TargetPose','TargetMove','AttackType','TargetValue','TargetPoseFront','TargetPoseBack','TargetPoseLeft','TargetPoseRight','DefenseMove','DefenseValue']] for m in re.findall(r'(?i)Attack\s*\{([^}]*)',t)])
        row.append([[value(k,m) for k in ['Start','End']] for m in re.findall(r'(?i)NextPose\s*\{([^}]*)',t)])
        poses[int(p)]=row
    return poses

def dataurl(data,mime):
    return 'data:'+mime+';base64,'+base64.b64encode(data).decode()
def skin(n):
    txtskin=txt(f'pmodel/p{n}_800.skc')
    tex=[s.lower().strip() for s in re.findall('Texture\\s+(.*)',txtskin)]
    vertices=[];idx={};weights=[]
    for line in txtskin.splitlines():
        t=line.split()
        if not t:continue
        if t[0]=='v':
            v=list(map(float,t[1:4]+t[5:7]))
            inf=sorted([(int(i),float(w)) for i,w in zip(t[9::2],t[10::2])],key=lambda x:-x[1])[:4]
            assert inf and max(i for i,w in inf)<30
            total=sum(w for i,w in inf)
            vertices.append(v+[i for i,w in inf]+[0]*(4-len(inf))+[round(w/total,6) for i,w in inf]+[0]*(4-len(inf)))
        if t[0]=='f':
            k=tex[int(t[2])]
            idx.setdefault(k,[]).extend(map(int,t[3:]))
    assert len(vertices)==int(re.search('Vertices:\\s*(\\d+)',txtskin)[1])
    assert all(min(ii)>=0 and max(ii)<len(vertices) for ii in idx.values())
    return dict(v=vertices,groups=idx,b=bones(n))
def mesh(path):
    tex,materials,objects=gmb(path)
    _,v,f,*_=objects[0]
    return dict(v=v[:,[0,1,2,10,11,6,7,8]].round(5).tolist(),groups={tex[materials[m]]:f[f[:,0]==m,1:].flatten().tolist() for m in np.unique(f[:,0])})
def pose_effect(k, names=None, *, file=None):
    """Read every component, checking the declared component and key counts."""
    # Reaction layers have Big5 names, also used by their particle emitters.
    buf=read(file or f'SFX/pos{k:03d}.ef')
    assert buf[:11]==b'PonEF V1.00'
    def num(i):return struct.unpack_from('<I',buf,i)[0]
    def string(i):
        n=num(i)
        assert n<=256
        return buf[i+4:i+4+n].decode('big5'),i+4+n
    matches=[m for m in re.finditer(rb'(AUDIO|PARTICLE|BILLBOARD|CYLINDER|SPHERE|PLANE|BOX|DONUT|MESH|CIRCLE|MODEL)\0',buf)
             if 1<=num(m.start()+16)<=44 and re.fullmatch(rb'[\x20-\xff]+|\x00+',buf[m.start()+20:m.start()+20+num(m.start()+16)])]
    assert names or len(matches)==num(11),(k,len(matches),num(11))
    layers=[];cues=[]
    for j,m in enumerate(matches):
        kind=m[1].decode()
        end=matches[j+1].start() if j+1<len(matches) else len(buf)
        label,i=string(m.start()+16)
        if not label.strip("\0"):label=f"unnamed_{j}"
        if names and label not in names: continue
        flags=struct.unpack_from('<4I',buf,i)
        parent,i=string(i+16)
        binding,i=string(i)
        texture,i=string(i)
        count=num(i+93)
        assert 1<=count<=128,(k,label,count)
        keys=[]
        for idx in range(count):
            v=struct.unpack_from('<28f',buf,i+97+112*idx)
            keys.append([round(x,5) for x in (v[0],*v[1:4],*v[4:8],*v[8:11],*v[11:14],v[24])])
        tail=i+101+112*count
        assert tail<=end and all(a[0]<=b[0] for a,b in zip(keys,keys[1:])),(k,label,tail,end)
        if kind=='AUDIO':
            wav=re.search(rb'([a-z0-9_-]+)\.wav',buf[tail:end],re.I)
            if wav: cues.append([keys[0][0],wav[1].decode().lower()])
            else: print('unnamed sound',k,label)
            continue
        layer=dict(kind=kind,name=label,parent=parent,texture=texture.lower(),keys=keys,flags=flags)
        if kind=='PARTICLE':
            # Optional spin/color fields precede the fixed 96-byte emitter block.
            refs=[]
            for offset in range(tail+80,end-11,4):
                if num(offset)>64:continue
                try:
                    source,q=string(offset)
                    target,q=string(q)
                except (UnicodeDecodeError,struct.error,AssertionError):continue
                if q<=end-4 and q+4+num(q)==end and re.fullmatch(r'[\w .-]*',source+target):refs.append((source,target,string(q)[0],offset))
            assert len(refs)==1,(k,label,refs,buf[tail+80:end])
            source,target,path,offset=refs[0]
            amount,lo,hi,_,_,rate,t0,t1,s0,s1=struct.unpack_from('<I9f',buf,offset-96)
            assert offset-tail in (96,112,124) and 0<amount<=500 and 0<=t0<=t1
            layer.update(source=source,target=target,path=path,count=amount,size=[lo,hi],rate=rate,life=[t0,t1],speed=[s0,s1])
        else:
            dims=struct.unpack_from({'SPHERE':'<f','CYLINDER':'<3f','PLANE':'<2f','BILLBOARD':'<2f','BOX':'<3f','DONUT':'<2f'}[kind],buf,tail)
            layer['dims']=dims
        layers.append(layer)
    return layers,sorted(cues)


def effect_tracks(k,names):
    components={a['name']:a for a in pose_effect(k,names)[0]}
    return {name:components[name] for name in names}

def effect_resources():
    aliases={'sfhijump':'qfhijump','sftdown':'qftdown','mmrun':'qmrun',
             'w04fir01':'w04fir02','w04hit01':'w04hit02','w02hit01':'w02hit02'}
    substitutes={'lightd00.bmp':'lightd01.bmp','ff80600.bmp':'ff80101.bmp','ff807001.bmp':'ff80101.bmp',
                 'zs07.bmp':'zs07.tga','firc6200.bmp':'firl3600.bmp','kang200.bmp':'kangj00.bmp',
                 'zss4.bmp':'zsd1.bmp','zs2.tga':'light201.bmp','smoke2051.tga':'light201.bmp',
                 'gun.tga':'fyl5200.bmp','gun02.tga':'fyl5200.bmp','gun04.tga':'fyl5200.bmp'}
    sequences={}
    with zipfile.ZipFile(files['texturepatch.zip']) as z:
        for name in z.namelist():
            key=Path(name).name.lower()
            if key in ('light.ifl','light-01.ifl','light-02.ifl','thunder1.ifl','flash03.ifl'):
                sequences[key]=z.read(name).decode('ascii').lower().split()
    return dict(aliases=aliases,substitutes=substitutes,sequences=sequences)

def combat_records():
    """Meteor Resource v1.0. Lists contain typed attributes and 40-byte modifiers."""
    raw=read('Meteor.res')
    assert raw.startswith(b'MTTM Meteor Resource file Version 1.0')
    pos=60
    def fields(n=1):
        nonlocal pos
        vals=struct.unpack_from('<%di'%n,raw,pos)
        pos+=n*4
        return vals
    def string():
        nonlocal pos
        size,=fields()
        assert 0<size<512 and raw[pos+size-1]==0,(hex(pos),size)
        label=raw[pos:pos+size-1]
        pos+=size
        return label
    table={}
    for _ in range(struct.unpack_from('<H',raw,52)[0]):
        offset=pos
        kind,idx=fields(2)
        name,model=string(),string()
        pos+=1
        unknown,count=fields(2)
        assert 0<=count<=64,(kind,idx,unknown,count)
        props={k:v for k,v,h in (fields(3) for _ in range(count))}
        count,=fields()
        assert 0<=count<=64,(kind,idx,count)
        mods=[fields(10) for _ in range(count)]
        table[kind,idx]=(model,props,mods,offset,name)
    assert pos==len(raw),(pos,len(raw))
    return table

def combat_rules():
    """Read constants for this build only. No executable code is loaded or run."""
    buf=read('Meteor.exe')
    pe=struct.unpack_from('<I',buf,60)[0]
    assert buf[pe:pe+4]==b'PE\0\0'
    base=struct.unpack_from('<I',buf,pe+52)[0]
    count=struct.unpack_from('<H',buf,pe+6)[0]
    rows=pe+24+struct.unpack_from('<H',buf,pe+20)[0]
    sections=[struct.unpack_from('<III',buf,rows+40*i+12) for i in range(count)]
    def num(addr,fmt='I'):
        for start,size,raw in sections:
            delta=addr-base-start
            if 0<=delta<size:
                return struct.unpack_from('<'+fmt,buf,raw+delta)[0]
        raise ValueError(hex(addr))
    def divisor(multiplier,shift):
        # Integer division by an invariant divisor is compiled as a multiply and shift.
        return round(2**(32+num(shift,'B'))/num(multiplier))
    def scalar(addr,fmt='d'):
        return num(num(addr+2),fmt)
    # On hit, the game uses the difference in HP before/after damage.
    # Guard uses the potential damage. Both branches compute 2 * (8*x - x).
    scale=2*((1<<num(0x4af92c,'B'))-1)
    assert num(0x4af84a,'B')>>6==num(0x4af92c,'B')==num(0x4af939,'B')>>6
    rules=dict(hpScale=divisor(0x4ba6ad,0x4ba6b5),
               rageLimit=num(0x4d4b7f),specialCost=num(0x4bbab6,'B'),ultimateCost=num(0x4bbef7,'B'),
               rageFactor=scale,hitDivisor=divisor(0x4af94f,0x4af95b),guardDivisor=divisor(0x4af856,0x4af866),
               percent=scalar(0x4d62e5,'f'),contactPeriod=scalar(0x4f351b),
               frontAngle=scalar(0x4f3654),backAngle=scalar(0x4f366c))
    # Do not silently convert an unrecognised game build with different offsets.
    if (rules['hpScale'],scale,rules['hitDivisor'],rules['guardDivisor'],rules['rageLimit'],
        rules['specialCost'],rules['ultimateCost'])!=(10,14,100,500,100,60,100):
        raise ValueError('Combat constants did not match this Meteor build')
    if not (rules['contactPeriod']==0.2 and abs(rules['percent']-.01)<1e-8 and 0<rules['frontAngle']<rules['backAngle']<math.pi):
        raise ValueError('Unknown attack scaling or angles')
    # Guard stance and block pose lists in the three weapon constructors.
    # The first four are frontal variations, then the sides and back.
    rules['guards']=[]
    for addr in [0x4dd378,0x4ddac8,0x4de228]:
        ids=[num(addr+4)]+[num(addr+0x59+0x37*i) for i in range(6)]
        rules['guards'].append(dict(weapon=num(addr+19),stance=num(addr+26),poses=ids))
    if [g['weapon'] for g in rules['guards']]!=[0,7,5]:
        raise ValueError('Unknown guard pose tables')
    # Movement commands and weapon-specific quick steps, in W, D, A, S order.
    rules['walk']=[num(addr+1) for addr in (0x4cf97c,0x4cf9ea,0x4cfa21,0x4cf9b3)]
    rules['hops']=[[num(addr+1+11*i) for i in range(4)] for addr in (0x4dd7c7,0x4ddf27,0x4de677)]
    if rules['walk']!=[140,141,142,143] or any(
            not 164+3*i<=k<=166+3*i for row in rules['hops'] for i,k in enumerate(row)):
        raise ValueError('Unknown movement pose tables')
    # Guard and evasive-step tables in the remaining six constructors.
    for weapon,stance,guardpos,second,hop in [
        (8,14,0xe0ed8,0xe0f2d,0xe1327),(1,15,0xe07c8,0xe081d,0xe0bd7),
        (4,19,0xe008d,0xe00d9,0xe04c7),(9,481,0xe1919,0xe1973,0xe28cc),
        (10,480,0xe3778,0xe37cd,0xe3c37),(11,482,0xe2ec9,0xe2f0d,0xe33f7)]:
        ids=[num(0x400004+guardpos)]+[num(0x400004+second+i*55) for i in range(6)]
        assert all(40<=v<=519 for v in ids),(weapon,ids)
        rules['guards'].append(dict(weapon=weapon,stance=stance,poses=ids))
        rules['hops'].append([num(0x400001+hop+j*(12 if weapon==9 else 11)) for j in range(4)])
    # Normal grounded forward input. Movement speed modifiers are 100% for
    # the three supported weapons. Drag is applied after acceleration.
    run=dict(pose=num(0x4cd54f),limit=scalar(0x4cd4c5,'f'),accel=scalar(0x4cd4d9,'f'),
             drag=num(0x4cd50f,'f')*scalar(0x4cdbec),lateral=scalar(0x4cd7e8,'f'))
    if (run['pose'],run['limit'],run['accel'])!=(144,180,1000) or not (
            math.isclose(run['drag'],1/60) and abs(run['lateral']-.2)<1e-6):
        raise ValueError('Unknown forward run parameters')
    # Key release/hold dispatcher, vertical launch branch, actor gravity,
    # airborne acceleration and drag, direction-specific jump selection.
    jump=dict(hold=scalar(0x4cf564),short=scalar(0x4cf626,'f'),high=scalar(0x4cf61e,'f'),
              gravity=-num(0x4cb099,'f'),fall=scalar(0x4cd657,'f'),
              accel=run['accel']*scalar(0x4cd4e9),drag=num(0x4cd649,'f')*scalar(0x4cdbec),
              steer=scalar(0x4cd63f,'f')*scalar(0x4cd8fe),
              poses=[num(x+1) for x in (0x4cf782,0x4cf796,0x4cf7a3,0x4cf7b9)])
    if (jump['hold'],jump['short'],jump['high'],jump['gravity'],jump['fall'],jump['poses'])!=(
            .11,282,375,882,-40,[151,153,155,157]) or not math.isclose(jump['drag'],1/6000,rel_tol=1e-6):
        raise ValueError('Unknown jump parameters')
    # Actor movement routine compares the velocity magnitude, normalises
    # it, and uses the same cap for all three components before integration.
    rules['velocityCap']=scalar(0x4cebe7,'f')
    assert all(scalar(pc,'f')==rules['velocityCap']==600 for pc in (0x4cec01,0x4cec10,0x4cec21))
    rules['jump']=jump
    # Wake-up dispatcher in this build checks for pose 113, then
    # selects the matching face-down or face-up get-up animation.
    assert num(0x4d0216,'B')==113
    rules['rise']={112:num(0x4d0228,'B'),113:num(0x4d0244,'B')}
    assert rules['rise']=={112:119,113:120}
    rules['run']=run
    return rules

def weapon_stats(records,model):
    (idx,mods,offset),=[(i,rec[2],rec[3]) for (kind,i),rec in records.items()
                        if kind==1 and rec[0].lower()==model.encode('ascii')]
    values={m[2]:m[6] for m in mods if m[0]&2 and m[1]==0 and m[4]==-1 and m[5]==0}
    return dict(id=idx,offset=offset,attack=values[3],defense=values[4])

def move_stats(records,pose):
    _,props,mods,offset,_=records[3,pose]
    rates=[m[6] for m in mods if m[0]&2 and m[1]==0 and m[2]==3 and m[4]==-1 and m[5]==1]
    if not rates and not any(m[2]==3 for m in mods):rates=[0]  # landing with no damage modifier
    assert len(rates)==1,('missing or ambiguous pose modifier',pose)
    item=props.get(16)
    delta=0
    if item:
        delta=sum(m[6] for m in records[2,item][2] if m[0]&2 and m[2]==6 and m[4]==0 and m[5]==0)
    status=None
    if 18 in props:
        source,mods=records[2,props[18]][1:3]
        mod,=mods
        status=dict(id=props[18],attribute=mod[2],amount=mod[6],frames=source[1])
    return dict(status=status,offset=offset,sourceName=records[3,pose][4].decode('big5','replace'),attackPercent=rates[0],onHitItem=item,rageDelta=delta)


def encode_frames(a,d,s,e):
    # Root, local bone rotations, right-hand sockets and base displacement.
    frames=np.concatenate([a[s:e+1],d[s:e+1,5],d[s:e+1,4],d[s:e+1,0,:3]],axis=1).astype('<f')
    assert frames.shape==(e-s+1,140) and np.isfinite(frames).all()
    return base64.b64encode(frames.tobytes()).decode()

def stride_rate(track,rig,axis):
    # Walk loops are in place. Estimate travel from the two feet's excursions.
    def rotate(q,v):
        cross=2*np.cross(q[:,1:],v)
        return v+q[:,:1]*cross+np.cross(q[:,1:],cross)
    def foot(i):
        p=np.zeros((len(track),3))
        while i>0:
            p=rotate(track[:,3+4*i:7+4*i],p)+rig[i][2][:3]
            i=rig[i][1]
        return rotate(track[:,3:7],p)+track[:,:3]
    assert rig[5][0]=='bad_L_Foot' and rig[9][0]=='bad_R_Foot'
    return sum(np.ptp(foot(i)[:,axis]) for i in (5,9))*30/(len(track)-1)

def movement_clips(people,moves,rules,common):
    rates=[]
    for actor,person in enumerate(people):
        table=poses(actor)
        personal=anim(f'pmodel/p{actor}.amb')
        person['walk']={}
        # The run has a short lead-in before the repeatable stride. Preserve
        # both in the same track so the runner only starts up once.
        run=rules['run']['pose']
        src,s,e,l,r,*_=table[run]
        assert src==1 and s<l<r<=e<len(personal[0])
        target=person['walk'] if actor else moves
        target[run]=dict(start=s,end=r,loopStart=l-s,hits=[],zones=[],chain=[],links=[],
                         frames=encode_frames(*personal,s,r))
        # The women's takeoff and descent poses reference personal AMB tracks.
        for k in [*range(151,159),180,95,104]:
            src,s,e,*_=table[k]
            if not actor or (not src and (s,e)==(moves[k]['start'],moves[k]['end'])):continue
            frames=encode_frames(*(personal if src else common),s,e)
            target[k]=dict(start=s,end=e,hits=[],zones=[],chain=[],links=[],frames=frames)
            if 'recovery' in moves[k]:target[k]['recovery']=moves[k]['recovery']
        rates.append([])
        for k,axis in zip(rules['walk'],[1,0,0,1]):
            src,s,e,l,r,*_=table[k]
            a,d=personal if src else common
            assert s<=l<r<=e<len(a)
            rates[-1].append(stride_rate(a[l:r+1],person['b'],axis))
            # Start directly in the repeating part, skipping the intro and outro.
            if actor and not src:
                assert (moves[k]['start'],moves[k]['end'])==(l,r)
                continue
            target[k]=dict(start=l,end=r,hits=[],zones=[],chain=[],links=[],frames=encode_frames(a,d,l,r))
    # POS 141-143 animate the feet in place. Displacement comes from 9.07
    # MRC tracks, not the distance between the two feet (see blade report).
    rules['walkSpeed']=[round(float(np.median(rates,axis=0)[0]),4),42.78,42.78,42.69]
    rules['backJumpSpeed']=58.47

def main(destination=None):
    names='孟星魂 冷燕 铁胡子 夜猫子 破空 冯浩 孙剑 萧安 子舆 王强 无名 叶翔 小何 凤凰 石群 屠城 范旋 高寄萍 孙玉伯 律香川'.split()
    people=[skin(i) for i in range(20)]
    records=combat_records()
    rules=combat_rules()
    def part(model):
        path='cmodel/w'+model
        w=mesh(path)
        _,_,objects=gmb(path)
        (_,box,*_),=[o for o in objects if len(o[1])==8 and 'at' in o[0].lower()]
        pts=box[:,:3]
        lo,hi=pts.min(0),pts.max(0)
        assert len(np.unique(pts,axis=0))==8 and np.all(np.isclose(pts,lo,atol=.003)|np.isclose(pts,hi,atol=.003)),model
        w['box']=dict(name=objects[1][0],lo=lo.tolist(),hi=hi.tolist())
        return w
    weapons=[]
    for i in (0,7,5,8,1,4,9,10,11):
        model=f'{i}_0'
        paired=i in (8,9,10)
        key=model+('r' if paired else '')
        w=part(key)
        w['stats']=weapon_stats(records,'w'+key)
        if paired:w['left']=part(model+'l')
        if i==9:w['forms']=[part(model+'a'),part(model+'b')]
        weapons.append(w)
    stage=mesh('sn13/sn13')
    P=poses(0);a,d=anim()
    act=re.sub('#.*','',txt('Common/character.act'))
    links={}
    for i,row in re.findall(r'(?m)^\s*(\d+)\s*\(([^)]*)\)',act):
        links.setdefault(int(i),[]).extend(map(int,re.findall(r'\d+',row)))
    groups=[list(range(int(i),int(j or i)+1)) for i,j in re.findall(
        r'(?i)group\s*\(\s*(\d+)(?:\s*-\s*(\d+))?\s*\)',act)]
    moves={}
    use=[6,7,8,16,17,18,35,90,91,92,93,94,95,96,97,98,99,114,115,*range(151,159),180,164,165,166,167,170,173,176,177,178,179,260,261,262,263,264,266,267,268,271,275,276,277,279,280,281,282,284,285,286,288,291,294,295,296,297,298,299,300,302,303,305,309,312,313]
    added={k for k,v in P.items() if v[1] and (
        226<=k<=259 or 315<=k<=328 or 332<=k<=336 or 343<=k<=364 or 370<=k<=373 or
        405<=k<=474 or 478<=k<=479 or 483<=k<=489 or 520<=k<=543 or
        556<=k<=559 or 566<=k<=570)}
    use.extend([4,5,9,14,15,19,121,*range(400,405),480,481,482,*added])
    blocks={p for g in rules['guards'] for p in g['poses']}
    use.extend(k for row in rules['hops'] for k in row)
    use=sorted(set(use+[*blocks,100,102,103,104,105,106,109,110,112,113,118,119,120,*range(260,278),*range(279,308),*range(309,315),331,338,339,340,341,342,368,369,374,375,560,561,562,563,565,571,572,573]))
    raw=txt('pmodel/P0.pos')
    body=re.split(r'(?im)^Pose[ \t]+(\d+)',raw)
    body={int(k):v for k,v in zip(body[1::2],body[2::2])}
    lookup={name.lower().replace('_',' '):i for i,(name,_,_) in enumerate(bones(0))}
    groups=[g for g in groups if g[0]>=226 and g[0] in use]
    assert all(n in use for group in groups for n in group),[g for g in groups if not set(g)<=set(use)]
    fx=effect_resources()
    # W07BL files choose the sound per reaction pose. The visual layers
    # are in the corresponding POS effect. Blank patch textures need proxies.
    fx['substitutes'].update({'hitp0b00.bmp':'light201.bmp','zs4.tga':'light201.bmp'})
    fx['spearImpacts']={}
    for k in sorted({int(p) for move in [*range(279,295),338,562,563,571]
                     for hit in P[move][5] for p in hit[6:10] if p}):
        visual,_=pose_effect(k)
        _,[(at,sound)]=pose_effect(k,file=f'SFX/w07bl{k:03d}.ef')
        assert at==0 and sound in ('w07hit01','w07hit02','w07hit03')
        fx['spearImpacts'][k]=dict(layers=visual,sound=sound)
    attack_ids=set(added)|{k for k in use if 260<=k<400 or k>=560}
    ef={}
    for k in sorted(attack_ids):
        code=re.search(r'(?i)EffectID\s+Pos(\d+)',re.sub('#.*','',body[k]))
        key=int(code[1]) if code else k
        if not code or f'sfx/pos{key:03d}.ef' not in files:
            assert k in added,k
            ef[k]=([],[])
        else: ef[k]=pose_effect(key)

    references={a['texture'] for layers,_ in ef.values() for a in layers}
    references.update(a['texture'] for entry in fx['spearImpacts'].values() for a in entry['layers'])
    extra=set(fx['substitutes'].values()) | (references-set(fx['substitutes']))
    extra.update(n for seq in fx['sequences'].values() for n in seq)
    audio={fx['aliases'].get(n,n) for _,cues in ef.values() for t,n in cues}
    audio.update(entry['sound'] for entry in fx['spearImpacts'].values())
    textures={};sounds={}
    needed={k for m in [*people,*weapons,stage,*(w['left'] for w in weapons if 'left' in w),*weapons[6]['forms']] for k in m['groups']}
    for archive in ['sn13','texturepatch','ptexture','waves']:
        with zipfile.ZipFile(files[archive+'.zip']) as z:
            for file in z.namelist():
                key=Path(file).name.lower()
                if key in needed:
                    data=z.read(file)
                    Image.open(BytesIO(data)).verify()
                    textures[key]=dataurl(data,'image/jpeg')
                if (key in extra and not key.endswith('.ifl')) or key in {'firl3600.bmp','ff80101.bmp','light201.bmp','zchz1000.bmp','lightd01.bmp','zchza400b.bmp','zchza400a.bmp','zs07.tga'} or re.fullmatch(r'allbin4?0[0-3]\.bmp',key):
                    png=BytesIO()
                    Image.open(BytesIO(z.read(file))).save(png,format='PNG')
                    textures[key]=dataurl(png.getvalue(),'image/png')
                if key[:-4] in audio or re.fullmatch(r'(w(0[0145789]|1[01])(fir|grd|hit)0[123]|w0[057]grd03|w0[57]fir03|w04grd03|w02hit02|sfboom01|ok|flip|qfhijump|changewp|mmwinin|sfpowup|cancel|get|qftdown)\.wav',key):
                    sounds[key[:-4]]=dataurl(z.read(file),'audio/wav')
    for name in ['s4','menu']:sounds[name]=dataurl(read('music/'+name+'.mp3'),'audio/mpeg')
    print('missing textures (fallback)',needed-set(textures))
    assert audio-set(sounds)<={'scene001','sfnoise1'}
    assert extra-set(textures)-set(fx['sequences'])<={'','ball0b00.bmp','ball0b001.bmp'}
    for k in use:
        src,s,e,l,r,hits,chain=P[k]
        assert not src and (e>s or (k in rules["rise"] and s==e==l==r)) and e<len(a)
        attacks=re.findall(r'(?i)Attack\s*\{([^}]*)',re.sub('#.*','',body[k]))
        zones=[[lookup.get(b.lower(),b.lower()) for b in re.findall(r'"([^"]+)"',attack)] for attack in attacks]
        moves[k]=dict(zones=zones,start=s,end=e,hits=hits,chain=chain,links=links.get(k,[]),frames=encode_frames(a,d,s,e))
        if 90<=k<=121:
            link=re.search(r'(?im)^\s*link\s+(\d+)',re.sub('#.*','',body[k]))
            if link:moves[k]['recovery']=int(link[1])
            speed=re.search(r'(?i)speed\s+([\d.]+)',body[k])
            moves[k]['speed']=float(speed[1]) if speed else 1
        if k in attack_ids:
            text=re.sub('#.*','',body[k])
            if k not in added:assert int(re.search(r'(?i)EffectID\s+Pos(\d+)',text)[1])==k
            follow=re.search(r'(?im)^\s*link\s+(\d+)',text)
            drags=re.findall(r'(?i)Drag\s*\{\s*start\s+(\d+)\s+end\s+(\d+)\s+time\s+([\d.]+)\s+color\s+(\d+)\s*,\s*(\d+)\s*,\s*(\d+)',text)
            if k not in added:assert len(drags)==len(re.findall(r'(?i)Drag\s*\{',text))
            layers,cues=ef[k]
            moves[k].update(combat=move_stats(records,k),follow=int(follow[1]) if follow else None,
                drags=[list(map(float,row)) for row in drags],layers=layers,cues=cues,
                audio=[[t,fx['aliases'].get(n,n)] for t,n in cues if fx['aliases'].get(n,n) in sounds])
            if drags:moves[k]['drag']=moves[k]['drags'][0][:3]
        if k in blocks:
            effect=int(re.search(r'(?i)EffectID\s+Pos(\d+)',body[k])[1])
            moves[k]['flash']=effect_tracks(effect,['Board_1'])['Board_1']
        if k in (310,312,313,314,331):
            components={
                310:['Board_6','AttackWave01','Rectangle_15','Sphere_7','AttackBall','Particle_8'],
                312:['Board_6','AttackWave'],
                313:['Board_6','AttackWave','Sphere_7'],
                314:['Sphere_7','Sphere_8'],
                331:['AttackBoxWave','AttackThunder','Rectangle_7'],
            }[k]
            moves[k]['fx']=effect_tracks(k,components)
        if k==314:
            # Preserve the fraction of the final frame leading into the adjacent
            # landing pose. Keep the original rate table and duration below.
            assert P[331][1]==e+1 and d[e+1,0,2]==0
            moves[k]['end']=e+1
            moves[k]['frames']=encode_frames(a,d,s,e+1)
        if k in (293,294):
            components=['AttackBall01','Cylinder_10'] if k==293 else ['Sphere_11','AttackBall','AttackShock','AttackWave01','Rectangle_14']
            moves[k]['fx']=effect_tracks(k,components)
        if k in attack_ids:
            # Preserve the 30 Hz default for gaps. At overlapping boundaries,
            # later definitions in the pose file override the shared frames.
            speeds=[1.]*(e-s+1)
            for x,y,z in re.findall(r'(?i)(?:Blend|Action)\s*\{\s*start\s+(\d+)\s+end\s+(\d+)\s+speed\s+([\d.]+)',re.sub('#.*','',body[k])):
                for frame in range(max(s,int(x)),min(e,int(y))+1):
                    speeds[frame-s]=float(z)
            rates=[]
            for frame,speed in enumerate(speeds,s):
                if rates and rates[-1][2]==speed:rates[-1][1]=frame
                else:rates.append([frame,frame,speed])
            assert all(rate>0 for _,_,rate in rates)
            # A speed-only timeline loses the Action/Blend boundaries even
            # at identical rates. NextPose.Time replaces the leading Blend
            # of the destination, not the input window or attack interval.
            sections=re.findall(r'(?i)(action|blend)\s*\{\s*start\s+(\d+)\s+end\s+(\d+)',text)
            phases=['']*len(speeds)
            for kind,x,y in sections:
                for frame in range(max(s,int(x)),min(e,int(y))+1):
                    phases[frame-s]=kind.lower()
            intro=phases.index('action') if 'action' in phases else 0
            exits=[i+s for i,kind in enumerate(phases) if i and kind=='blend' and phases[i-1]=='action']
            times=[float(t) for t in re.findall(r'(?i)NextPose\s*\{[^}]*?\bTime\s+([\d.]+)',text)]
            if k not in added:assert len(times)==len(chain) and (not links.get(k) or len(times)==1),k
            moves[k].update(rates=rates,exits=exits,intro=sum(1/(30*r) for r in speeds[:intro]),
                            transition=times[0] if times else 0)
    movement_clips(people,moves,rules,(a,d))
    for m in moves.values():
        s,e=m['start'],m['end']
        if e>=len(d):continue
        left=d[s:e+1,[3,2]].astype('<f')
        m['left']=base64.b64encode(left.tobytes()).decode()
    for actor,person in enumerate(people):
        personal=anim(f'pmodel/p{actor}.amb')[1]
        table=poses(actor)
        for k,m in (person['walk'] if actor else {k:moves[k] for k in [140,141,142,143,144]}).items():
            start,end=m['start'],m['end']
            source=personal if table[k][0] else d
            m['left']=base64.b64encode(source[start:end+1,[3,2]].astype('<f').tobytes()).decode()
    waypoints=[list(map(float,s.split())) for s in re.findall('Pos (.*)',txt('level/sn13.wp'))]
    output=destination or Path(__file__).resolve().parents[1]/'assets'/'data.json'
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(dict(groups=groups,fx=fx,rules=rules,people=people,names=names,weapons=weapons,stage=stage,waypoints=waypoints,moves=moves,textures=textures,sounds=sounds),separators=(',',':'),ensure_ascii=False))
    print(len(people),'characters,',len(moves)+sum(len(p['walk']) for p in people),'clips,',len(textures),'textures,',len(sounds),'sounds',output.stat().st_size,'bytes')
if __name__=='__main__':main()
