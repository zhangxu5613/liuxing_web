"""Retarget the user's standalone model. Only read geometry, rig and texture literals."""
import argparse, base64, json, re
from pathlib import Path
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('viewer', type=Path)
parser.add_argument('--white', action='store_true', help='read the separate mermaid costume and retained head')
args = parser.parse_args()
src = args.viewer.read_text()
assets = Path(__file__).resolve().parents[1] / 'assets'
actor = json.loads((assets/'data.json').read_text())['people'][0]
chunks = [base64.b64decode(chunk, validate=True)
                   for chunk in re.findall('[A-Za-z0-9+/=]{300000,}', src)]
if args.white:
    mesh, tex, skin, retained, dress, cloth_skin, satin, trim = chunks
else:
    mesh, tex, skin = chunks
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
    palm=axes(knuckles.mean(axis=0)-source[wrist],knuckles[-1]-knuckles[0])
    dst=axes(target[hand+3]-target[hand],[0,1,0])
    basis[wrist]=dst @ np.diag([.116,.127,.122]) @ palm.T
    for digit in range(5):
        first=hand+(3 if digit else 1)
        for j in range(4):
            digits[wrist+digit*4+1+j]=first+int(j>0)
# Transfer fingers, cloth, hair and adornments to the nearest animated parent.
attach={0:1,46:47,161:47,**{i:47 for i in [95,113,149,150]}}
for i in range(len(rig)):
    if i in markers: attach[i]=i
    if i not in attach: attach[i]=attach[rig[i][0]]
def neck_bridge():
    # Bind-space rings extend inside the torso and skull. Keep the ends
    # rigid with their parent meshes and bend across the two joints.
    # Height relative to neck, forward offset, radius, chest/head weights.
    profile = [
        (-1.60, 0.00, 1.15, 1.00, 0.00),
        (-1.00, 0.04, 1.10, 0.75, 0.00),
        (-0.45, 0.08, 1.01, 0.32, 0.00),
        ( 0.00, 0.12, 0.90, 0.08, 0.02),
        ( 0.45, 0.16, 0.84, 0.00, 0.20),
        ( 0.85, 0.20, 0.81, 0.00, 0.50),
        ( 1.25, 0.24, 0.79, 0.00, 0.82),
        ( 1.65, 0.27, 0.75, 0.00, 1.00),
        ( 2.15, 0.30, 0.65, 0.00, 1.00),
        ( 2.65, 0.32, 0.47, 0.00, 1.00),
    ]
    size = 32
    angle = np.arange(size) * (2*np.pi/size)
    ring = np.column_stack((np.cos(angle), np.sin(angle), np.zeros(size)))
    vertices, weights, faces = [], [], []
    for i, (z, forward, radius, chest, head) in enumerate(profile):
        vertices.append(target[12] + radius * ring + [0, -forward, z])
        weights.extend([[chest, 1-chest-head, head]] * size)
        if not i: continue
        for j in range(size):
            a = (i-1)*size + j
            b = (i-1)*size + (j+1)%size
            faces.extend([[a, b, a+size], [b, b+size, a+size]])
    top = (len(profile)-1)*size
    for j in range(1, size-1):
        faces.extend([[0, j+1, j], [top, top+j, top+j+1]])
    return np.vstack(vertices), np.asarray(faces, dtype=np.uint32), weights, size


if args.white:
    # Unlike the original mesh, the white outfit is already Y-up and
    # the retained head and ribbon triangles have their winding corrected.
    face = np.frombuffer(retained, '<u4').reshape(-1,3)
    assert len(face) == 47870 and face.max() < n
    # The floating flower in the viewer sits behind the head. Anchor its
    # pivot to the bun so it tracks head turns rather than torso twists.
    attach[161] = 49
    flower = np.array([0., -20., 1.])
    source[161] += flower
    xyz[joints[:,0] == 161] += flower
    keep, head = np.unique(face.reshape(-1), return_inverse=True)
    head = head.reshape(-1,3)
    count = 49254
    assert len(dress) == 2554272 and len(cloth_skin) == count * 8
    assert all(t[8:12] == b'WEBP' for t in (satin, trim))
    clothes = np.frombuffer(dress, '<f', count * 8)
    body = clothes[:3*count].reshape(count,3)
    cloth_uv = clothes[6*count:].reshape(count,2)
    faces = np.frombuffer(dress, '<u4', offset=count*32).reshape(-1,3)[:,[1,0,2]]
    assert faces.max() < count
    collar, collar_faces, collar_weights, ring_size = neck_bridge()
    # Group the dress, skin and details by material to avoid nineteen draws.
    groups = json.JSONDecoder().raw_decode(src[src.index('[[0,5310,1,"Body"]'):])[0]
    assert sum(x[1] for x in groups) == faces.size
    faces = faces + np.uint32(len(keep))
    parts = [head]
    for mat in (0,1,2):
        sections = [faces[a//3:(a+b)//3] for a,b,m,_ in groups if mat == m]
        if mat == 0:
            sections.append(collar_faces + np.uint32(len(keep)+count))
        parts.append(np.vstack(sections))
    tri = np.vstack(parts)
    # Keep the same scale and attachment as the existing character's head.
    xyz = np.vstack((xyz[keep], to_game(body)))
    uv = np.vstack((uv[keep], cloth_uv, np.zeros((len(collar),2))))
    skin2 = np.frombuffer(cloth_skin, 'u1').reshape(count,8)
    joints = np.vstack((joints[keep], skin2))
    n = len(xyz)
    assert tri.max() < n + len(collar)
    # Preserve the viewer's graded panel displacement in bind space.
    panel = slice(len(keep)+4130, len(keep)+5302)
    factor = np.clip((128-body[4130:5302,1])/112, 0, 1)
    delta = np.zeros_like(xyz)
    delta[panel,0] = factor
    delta[panel,1] = -2 * factor**2
    sway = np.zeros_like(xyz)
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
    # A dress vertex can have several contributions from the same joint.
    transform = basis.get(p,.16*np.eye(3)).T
    np.add.at(bind, rows, f[:,None] * ((xyz[rows]-source[p]) @ transform+target[dest]))
    if args.white:
        np.add.at(sway, rows, f[:,None] * (delta[rows] @ transform))
    joint = owner[i] if owner[i] is not None else digits.get(i,dest)
    np.add.at(weight[:,joint],rows,f)
assert np.allclose(weight.sum(axis=1),1,atol=.01)
if args.white:
    sway /= weight.sum(axis=1)[:,None]
bind/=weight.sum(axis=1)[:,None]
if args.white:
    # The viewer assigns the entire neck to the chest and all fingers
    # to the wrists. Blend into the neck and head as the head turns.
    y = body[:,1]
    neckline = (skin2[:,0] == 47) & (y > 191) & (np.abs(body[:,0]) < 9)
    # The original dress rim runs up behind the jaw. Narrow just the
    # open rim towards the new neck, leaving the shoulders untouched.
    upper = bind[len(keep):n]
    taper = np.clip((upper[:,2]-31.55)/1.3, 0, 1)
    taper *= np.clip((2.35-np.abs(upper[:,0]))/1.1, 0, 1)
    taper *= skin2[:,0] == 47
    upper[:,0] *= 1-0.18*taper
    upper[:,1] -= (upper[:,1] * 0.23 + 0.19) * taper
    ids = len(keep) + np.where(neckline)[0]
    neck = np.clip((y[neckline]-191)/7,0,1)
    head_weight = np.clip((y[neckline]-198)/9,0,1)
    weight[ids] = 0
    weight[ids,11], weight[ids,12], weight[ids,13] = 1-neck, neck-head_weight, head_weight
    bind = np.vstack((bind, collar))
    weight = np.pad(weight, ((0, len(collar)), (0, 0)))
    weight[n:,11:14] = collar_weights
    # Use the reference knuckles in the same bind pose to map the
    # glove vertices to the game's two-segment finger chains.
    for wrist in (62,126):
        hand = markers[wrist]
        ids = len(keep) + np.where(skin2[:,0] == wrist)[0]
        points = xyz[ids]
        knuckles = source[wrist+1:wrist+18:4]
        finger = np.argmin(np.linalg.norm(points[:,None,:]-knuckles,axis=2),axis=1)
        pivot = knuckles[finger]
        tip = source[wrist+3+4*finger]
        axis = tip-pivot
        progress = ((points-pivot)*axis).sum(axis=1)/(axis*axis).sum(axis=1)
        first = np.clip(progress*3+0.7,0,1)
        second = np.clip((progress-0.4)*2.5,0,1)
        bone = hand + np.where(finger == 0,1,3)
        w = weight[ids,hand]
        weight[ids,hand] = (1-first)*w
        weight[ids,bone] = (first-second)*w
        weight[ids,bone+1] = second*w
bones=np.argsort(-weight,axis=1)[:,:4]
weights=np.take_along_axis(weight,bones,axis=1)
weights/=weights.sum(axis=1)[:,None]
def packed(a,dtype):
    return base64.b64encode(a.astype(dtype).tobytes()).decode()
# Cloth and hair have no rigid support. Avoid using them as the floor
# contact surface when the actor lies on the back.
loose = np.isin(joints[:,0], [*range(95,99),*range(113,117),*range(149,162)])
loose |= ((joints[:,0]==47)|(joints[:,0]==51)|(joints[:,0]==109)) & (xyz[:,1]>11)
if args.white:
    loose[panel] = True
    loose = np.pad(loose, (0, len(collar)))
    # Keep quantized weights normalized even away from the world origin.
    quantized = np.rint(weights*255).astype(int)
    quantized[:,0] += 255 - quantized.sum(axis=1)
else:
    quantized = np.round(weights*255)
out=dict(springs=springs,position=packed(bind,'<f'),uv=packed(uv,'<f'),index=packed(tri,'<u4'),
         loose=packed(loose, 'u1'),
         bones=packed(bones,'u1'),weights=packed(quantized,'u1'))
def webp(blob):
    return 'data:image/webp;base64,'+base64.b64encode(blob).decode()
if args.white:
    name = 'nezha-white'
    out.update(neck=[n, ring_size, len(collar)//ring_size],
               groups=[int(a.size) for a in parts], panel=[panel.start,packed(sway[panel],'<f')])
    resource = dict(mesh=out, textures={'nezha-satin.webp':webp(satin), 'nezha-trim.webp':webp(trim)})
else:
    name = 'nezha'
    resource = dict(mesh=out, texture=webp(tex))
(assets/(name+'.json')).write_text(json.dumps(resource,separators=(',',':')))
print(name,len(bind),len(tri),target[[0,13,25]],bind.min(axis=0),bind.max(axis=0))
