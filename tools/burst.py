"""Decode the 367 escape from the local POS, AMB, EF and effect archives."""
from pathlib import Path
import base64, json, zipfile
from io import BytesIO
from PIL import Image
import convert as c

_, start, end, _, _, hits, chain = c.poses(0)[367]
a, d = c.anim()
layers, cues = c.pose_effect(367)
assets = Path(__file__).resolve().parent.parent / 'assets'
original = json.loads((assets/'data.json').read_text())
textures, sounds = {}, {}
needed = {layer['texture'] for layer in layers} - original['textures'].keys()
for archive in ['texturepatch', 'ptexture', 'waves']:
    with zipfile.ZipFile(c.files[archive+'.zip']) as z:
        for file in z.namelist():
            key = Path(file).name.lower()
            if key in needed:
                png = BytesIO()
                Image.open(BytesIO(z.read(file))).save(png, format='PNG')
                textures[key] = c.dataurl(png.getvalue(), 'image/png')
            if key == 'w06fir03.wav' and key[:-4] not in original['sounds']:
                sounds[key[:-4]] = c.dataurl(z.read(file), 'audio/wav')
assert not needed - textures.keys(), needed - textures.keys()
clip = dict(start=start, end=end, hits=hits, chain=chain, layers=layers, cues=cues,
            audio=[row for row in cues if row[1] in (original['sounds'] | sounds)],
            frames=c.encode_frames(a,d,start,end),
            left=base64.b64encode(d[start:end+1,[3,2]].astype('<f').tobytes()).decode(),
            rates=[[start,end,1]], exits=[end], intro=0, transition=0, links=[], drags=[], zones=[])
(assets/'burst.json').write_text(json.dumps(dict(clip=clip,textures=textures,sounds=sounds),separators=(',',':')))
print(start,end,hits,clip['audio'],textures.keys())

# The native player initially uses personal pose 0 with a separated
# sword and scabbard. The combat forms still use their own tracks.
rest = []
for actor in range(len(original['people'])):
    _, s, e, *_ = c.poses(actor)[0]
    a, d = c.anim(f'pmodel/p{actor}.amb')
    rest.append(dict(start=s, end=e, frames=c.encode_frames(a,d,s,e),
                     left=base64.b64encode(d[s:e+1,[3,2]].astype('<f').tobytes()).decode()))
(assets/'rest.json').write_text(json.dumps(rest,separators=(',',':')))
