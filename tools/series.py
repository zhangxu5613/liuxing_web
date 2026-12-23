"""Build an offline comparison page from the supplied 9.07 files and the P07 and P08 test outputs."""
import json
import re
from pathlib import Path

from convert import anim, combat_records, combat_rules, move_stats, poses, txt, weapon_stats

BASE = Path(__file__).resolve().parents[1]
P = poses(0)
R = combat_records()
rules = combat_rules()
_, bases = anim()
sections = re.split(r'(?im)^Pose[ \t]+(\d+)', txt('pmodel/P0.pos'))
texts = {int(i): re.sub('#.*', '', body) for i, body in zip(sections[1::2], sections[2::2])}

# Model family and resource IDs. 338 is shared by the spear and blade.
families = {
    '飞镖': (1, [*range(200,206),209,210,214,329,551]),
    '飞轮': (2, [*range(218,226),552,554]),
    '火铳': (3, [206,207,208,212,213,215,216,217]),
    '双刺': (4, [*range(226,245),*range(344,348),*range(350,365),556,557]),
    '匕首': (5, [*range(245,260),*range(332,337),343,349,370,371,558,559]),
    '轻剑': (6, [*range(260,278),340,341,342,368,369,560,561]),
    '长枪': (7, [*range(279,295),338,339,562,563,571]),
    '大刀': (8, [*range(295,308),*range(309,315),331,338,339,374,375,565,572,573]),
    '重锤': (9, [*range(315,329),372,373,566,567]),
    '乾坤刀': (47, [*range(430,460),487,568,569,570]),
    '指虎': (51, [*range(405,430),488,489]),
    '忍刀': (55, [*range(461,480),*range(520,524),*range(526,534),*range(535,539),*range(540,544)]),
    '通用': (None, [367]),
}

def variants(i):
    if i is None:
        return []
    group = list(range(i,46,9)) if i<=9 else list(range(i,i+4))
    if i in (1,2):
        group.append({1:46,2:59}[i])
    return [dict(name=R[1,k][-1].decode('big5'),model=R[1,k][0].decode(),
                 **weapon_stats(R,R[1,k][0].decode().lower())) for k in group]

def vector(i):
    source,s,e=P[i][:3]
    assert source==0
    # In the attacker's frame, +Y is back. These are raw full-track
    # offsets, not capped steps, path length, or observed travel in a duel.
    x,y,z=bases[e,0,:3]-bases[s,0,:3]
    return [round(float(-x),2),round(float(-y),2)]

def target(i,scale):
    rx,ry=vector(i)
    link=re.search(r'(?im)^\s*link\s+(\d+)',texts[i])
    pose=str(i)+(' → '+link[1] if link else '')
    return [i,pose,round(rx*scale,1),round(ry*scale,1)]

def slots(k):
    _,s,e,_,_,hits,chain=P[k]
    stats=move_stats(R,k)
    effect=re.search(r'(?i)EffectID\s+(\S+)',texts[k])
    for j,(begin,end,default,push,breaking,stun,*sides) in enumerate(hits):
        yield dict(id=k,part=j+1,start=int(begin),end=int(end),range=[s,e],
                   shift=vector(k),fx=effect[1] if effect else '—',stun=stun,push=push,
                   breaking=bool(breaking),defend=sides[4:],chain=chain,
                   targets=[target(int(m or default),push) for m in sides[:4]],**stats)

tables={}
for family,(i,ids) in families.items():
    tables[family]=dict(variants=variants(i),rows=[row for k in ids if k in P and P[k][5] for row in slots(k)])
actions={r['id'] for f in tables.values() for r in f['rows']}
assert actions=={k for k in P if k>=200 and P[k][5]}
assert len({w['id'] for f in tables.values() for w in f['variants']})==59
assert sum(len(P[k][5]) for k in actions)==sum(len(t['rows']) for t in tables.values())-len(P[338][5])
def examples(weapon):
    rows=[]
    for line in (BASE/f'{weapon}视频核对.md').read_text().splitlines():
        if re.match(r'^\| \d\d:\d\d',line):
            row=[c.strip() for c in line.strip('|').split('|')]
            if len(row)==10:
                rows.append(row)
    return rows

video=examples('大刀')
spear=examples('长枪')
assert len(video)==23 and len(spear)==28
payload=json.dumps(dict(data=tables,video=video,spear=spear,percent=rules["percent"],actions=len(actions),windows=sum(len(P[k][5]) for k in actions),
                        rageFactor=rules['rageFactor'],divisor=rules['hitDivisor']),ensure_ascii=False,separators=(',',':'))
page=(BASE/'tools'/'series.html').read_text().replace('/*DATA*/',payload.replace('</','<\\/'))
(BASE/'全武器核对.html').write_text(page)
print(len(actions),'attack poses,',sum(len(P[k][5]) for k in actions),'windows, 59 weapons,',len(spear),'P07 samples,',len(video),'P08 samples')
