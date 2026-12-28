"""Retarget the user's standalone model. Only read geometry, rig and texture literals."""
import base64, json, re, sys
from pathlib import Path
import numpy as np

src = Path(sys.argv[1]).read_text()
assets = Path(__file__).resolve().parents[1] / 'assets'
actor = json.loads((assets/'data.json').read_text())['people'][0]
mesh, tex, skin = [base64.b64decode(chunk, validate=True)
                   for chunk in re.findall('[A-Za-z0-9+/=]{300000,}', src)]
rig, _ = json.JSONDecoder().raw_decode(src[src.index('[[-1, 0.0, 0.0, 0.0]'):])
n = 66528
assert len(mesh)==3188592 and len(skin)==n*8 and len(rig)==162 and tex[8:12]==b'WEBP'
def to_game(x):
    return np.asarray(x)[:,[0,2,1]] * [1,-1,1]
source = to_game(np.array(rig)[:,1:])
verts = np.frombuffer(mesh,'<f',n*8)
xyz = to_game(verts[:3*n].reshape(n,3)[:,[1,2,0]])
uv = verts[n*6:].reshape(n,2)
tri = np.frombuffer(mesh,'<u4', offset=n*32).reshape(-1,3)[:,[1,0,2]]
tri = tri[~np.any((tri>=33179)&(tri<=33893),axis=1)]
joints = np.frombuffer(skin,'u1').reshape(n,8)
# Convert the target's bind poses from local quaternions into world-space markers.
world = []
for name, parent, v in actor['b'][:30]:
    w,x,y,z=v[3:7]/np.linalg.norm(v[3:7])
    q=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
    m=np.eye(4)
    m[:3,:3]+=2*(w*q+q@q)
    m[:3,3]=v[:3]
    world.append(world[parent]@m if 0<=parent<len(world) else m)
target = np.array(world)[:,:3,3]
markers={1:1,45:2,47:11,48:12,49:13,13:7,14:8,15:9,16:10,29:3,30:4,31:5,32:6,
         51:14,52:15,53:16,62:17,109:22,110:23,117:24,126:25}
segments={13:14,14:15,29:30,30:31,52:53,53:62,110:117,117:126}
basis={}
for start, stop in segments.items():
    v=source[stop]-source[start]
    u=target[markers[stop]]-target[markers[start]]
    a=v/np.linalg.norm(v)
    b=u/np.linalg.norm(u)
    x,y,z=np.cross(a,b)
    skew=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
    turn=np.eye(3)+skew+skew@skew/(1+a@b)
    # Change length along the limb only. Retain sleeve circumference.
    basis[start]=turn@(.16*np.eye(3)+(np.linalg.norm(u)/np.linalg.norm(v)-.16)*np.outer(a,a))
# The hand has a different length and pitch from the forearm. Align
# the palm first, then drive the five fingers with the game's animated
# thumb and common finger chains. Reusing the elbow scale stretches
# the right hand past the handle even on a neutral stance.
def axes(length, width):
    x=length/np.linalg.norm(length)
    z=np.cross(x,width)
    z/=np.linalg.norm(z)
    return np.column_stack((x,np.cross(z,x),z))
digits={}
for wrist in (62,126):
    hand=markers[wrist]
    knuckles=source[wrist+5:wrist+18:4]
    src=axes(knuckles.mean(axis=0)-source[wrist],knuckles[-1]-knuckles[0])
    dst=axes(target[hand+3]-target[hand],[0,1,0])
    basis[wrist]=dst @ np.diag([.116,.127,.122]) @ src.T
    for digit in range(5):
        first=hand+(3 if digit else 1)
        for j in range(4):
            digits[wrist+digit*4+1+j]=first+int(j>0)
# Transfer fingers, cloth, hair and adornments to the nearest animated parent.
attach={0:1,46:47,161:47,**{i:47 for i in [95,113,149,150]}}
for i in range(len(rig)):
    if i in markers: attach[i]=i
    if i not in attach: attach[i]=attach[rig[i][0]]
bind = np.zeros_like(xyz)
# Keep the spring chains in the user's upgraded viewer separate from the
# thirty animated gameplay bones. Children inherit their nearest live joint.
chains = [(6,6),(95,3),(150,8),(104,4),(83,3),(20,2),(36,2)]
active = {99,101,103,161} | {i+j for i,count in chains for j in range(count)}
index = {joint:30+i for i,joint in enumerate(sorted(active))}
springs = []
owner = {}
for i in range(len(rig)):
    parent = rig[i][0]
    if i in active:
        p = attach[i]
        # Retarget base and free end with the same basis as the cloth.
        basis_i = basis.get(p,.16*np.eye(3))
        pivot = target[markers[p]] + basis_i @ (source[i]-source[p])
        axis = basis_i @ (source[i+1]-source[i]) if i < 161 else np.zeros(3)
        springs.append([i,index.get(parent,markers[p]),*pivot,*axis])
    owner[i] = index.get(i,owner.get(parent)) if i not in markers else None
weight = np.zeros((n,30+len(springs)))
for i in range(len(rig)):
    rows, slots = np.nonzero((joints[:,:4]==i)&(joints[:,4:]>0))
    if not len(rows):continue
    p=attach[i]
    dest=markers[p]
    f=joints[rows,slots+4]/255
    bind[rows]+=f[:,None]*((xyz[rows]-source[p])@basis.get(p,.16*np.eye(3)).T+target[dest])
    weight[rows,owner[i] if owner[i] is not None else digits.get(i,dest)]+=f
assert np.allclose(weight.sum(axis=1),1,atol=.01)
bind/=weight.sum(axis=1)[:,None]
bones=np.argsort(-weight,axis=1)[:,:4]
weights=np.take_along_axis(weight,bones,axis=1)
weights/=weights.sum(axis=1)[:,None]
def packed(a,dtype):
    return base64.b64encode(a.astype(dtype).tobytes()).decode()
# Cloth and hair have no rigid support. Avoid using them as the floor
# contact surface when the actor lies on the back.
loose = np.isin(joints[:,0], [*range(95,99),*range(113,117),*range(149,162)])
loose |= ((joints[:,0]==47)|(joints[:,0]==51)|(joints[:,0]==109)) & (xyz[:,1]>11)
out=dict(springs=springs,position=packed(bind,'<f'),uv=packed(uv,'<f'),index=packed(tri,'<u4'),
         loose=packed(loose, 'u1'),
         bones=packed(bones,'u1'),weights=packed(np.round(weights*255),'u1'))
(assets/'nezha.json').write_text(json.dumps(dict(mesh=out,texture='data:image/webp;base64,'+
    base64.b64encode(tex).decode()),separators=(',',':')))
print('Nezha',n,len(tri),target[[0,13,25]],bind.min(axis=0),bind.max(axis=0))
