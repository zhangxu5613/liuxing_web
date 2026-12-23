"""Check movement medians against the exact matches listed in field.json.
Usage: python3 tools/motion907.py ../../work/records ../../work/records45
"""
import hashlib
import itertools
import json
import math
import statistics
import struct
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
manifest = json.loads((HERE / 'field.json').read_text())['files']
speeds = defaultdict(list)
hops = defaultdict(list)
aerial = defaultdict(list)
launch = []
pulses = []
paths = {f.stem: f for arg in sys.argv[1:] for f in Path(arg).rglob('*.mrc')}

def velocity(row):
    return math.hypot(row[7], row[8])

def air_attack(prev, run):
    # Sample the first four consecutive snapshots while Z is still changing.
    # The XY velocity channels exclude the animation's own displacement.
    if prev[1] not in (*range(151, 159), 260, 261) or len(run) < 4:
        return
    a, b = run[0], run[3]
    duration = b[0] - a[0]
    if not .1 < duration < .23 or velocity(a) < 12 * 3.5:
        return
    if not all(0 < y[0] - x[0] < .12 for x, y in zip([prev, *run[:3]], run[:4])):
        return
    if any(x[5] == y[5] for x, y in zip(run[:3], run[1:4])):
        return
    retained = velocity(b) / velocity(a)
    along = ((b[3]-a[3])*a[7] + (b[4]-a[4])*a[8]) / velocity(a)
    aerial[a[1]].append(((1 - retained) / duration, along / (velocity(a) / 3.5 * duration)))

def compare(track):
    start = 0
    for (pose, _), group in itertools.groupby(track, lambda q:q[1:3]):
        run = list(group)
        i = start
        start += len(run)
        if i and pose in (260, 261, 265, 282, 298, 338):
            air_attack(track[i-1], run)
        if i < 2 or start >= len(track)-2 or pose not in (141,142,143,157,174,175):
            continue
        prev, end = track[i-1], track[start]
        if end[0]-run[0][0] > 3 or len(run)<2:
            continue
        if not all(0 <= b[0]-a[0] < .158 for a,b in zip(track[i-1:start], track[i:start+1])):
            continue
        if pose in (141,142,143):
            # Omit the acceleration packet. Stable heading and a sustained
            # speed near 150 encoded units distinguish walking from knockback.
            x,y = run[1],run[-1]
            t = round(y[0]-run[0][0],3)-round(x[0]-run[0][0],3)
            if len(run)>9 and t>.4 and abs(y[6]-x[6])<6 and all(147<velocity(p)<152 for p in run[1:]):
                speeds[pose].append(math.dist(x[3:5],y[3:5])/t)
        elif pose==157 and prev[1]==143 and end[1]==158 and len(run)>=4:
            x,y=run[0],run[-1]
            if abs(x[6]-y[6])<10 and 145<=velocity(prev)<=155 and velocity(x)<velocity(y):
                # Position samples calibrate the packet velocity scale. Estimate
                # the elapsed part of the first step using the short-jump speed.
                dz=math.remainder(x[5]-prev[5],512)
                launch.append(velocity(x)/3.5-dz/2.8)
        elif pose in (174,175) and end[1] in (0,143,144) and len(run)>=4:
            if abs(math.remainder(end[5]-prev[5],512))<=1:
                hops[pose].append((end[0]-run[0][0],math.dist(prev[3:5],end[3:5])))

for name, digest in manifest.items():
    buf = paths[name].read_bytes()
    assert hashlib.sha256(buf).hexdigest() == digest
    major,minor,n = struct.unpack_from('<3I',buf,8)
    assert (major,minor)==(9,7)
    off = 112
    actors = defaultdict(list)
    for _ in range(n-1):
        tag,t,size = struct.unpack_from('<IfI',buf,off)
        off += 12
        if tag == 2 and size%16==0:
            for j in range(off,off+size,16):
                who, = struct.unpack_from('<H',buf,j)
                w = int.from_bytes(buf[j+2:j+16],'little')
                actors[who].append((round(t,4),w>>79&1023,w>>95&4095,(w&16383)/2,
                    (w>>14&16383)/2,(w>>28&1023)/2,w>>38&255,(w>>46&2047)-1023,(w>>57&2047)-1023))
        if tag==11 and size==20 and name=='cup-006' and 137.9<t<139:
            if struct.unpack_from('<4I',buf,off)==(103,125,0,5):
                pulses.append(t)
        off += size
    for track in actors.values():
        compare(track)
for k, v in sorted(speeds.items()):
    print('Walk', k, len(v), round(statistics.median(v),3))
for k, v in sorted(hops.items()):
    print('Hop', k, len(v), [round(statistics.median(col),3) for col in zip(*v)])
for pose, samples in sorted(aerial.items()):
    decay, distance = map(statistics.median, zip(*samples))
    print('Air attack', pose, len(samples), 'decay/s', round(decay, 4), 'travel/vt', round(distance, 4))
print('Back jump', len(launch), round(statistics.median(launch),3))
print('Lightning', [round(1000*(t-pulses[0])) for t in pulses])
