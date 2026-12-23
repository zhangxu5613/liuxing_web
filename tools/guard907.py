"""Measure 9.07 hit-to-guard and prone-to-rise times in MRC snapshots.

Usage: python3 tools/guard907.py ../../work/records ../../work/records45
Only aggregates are saved. Pose IDs share the layout used in field_replays.py.
"""
from bisect import bisect_left
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from statistics import median
from struct import unpack_from
import json
import sys

here = Path(__file__).resolve().parent
data = json.loads((here.parent / 'assets/data.json').read_text())
moves = {int(k): m for k, m in data['moves'].items()}
guards = {g['stance'] for g in data['rules']['guards']}
parries = defaultdict(list)
guard_hits = {p for g in data['rules']['guards'] for p in g['poses']}
samples = defaultdict(list)
seen = set()


def extract(path):
    raw = path.read_bytes()
    magic, _, major, minor, count = unpack_from('<5I', raw)
    if (magic, major, minor) != (7693, 9, 7):
        return
    digest = sha256(raw).digest()
    if digest in seen:
        return
    seen.add(digest)
    tracks = defaultdict(list)
    offset = 112
    for _ in range(count - 1):
        tag, t, n = unpack_from('<IfI', raw, offset)
        offset += 12
        if tag == 2 and n % 16 == 0:
            for i in range(offset, offset+n, 16):
                who, = unpack_from('<H', raw, i)
                v = int.from_bytes(raw[i+2:i+16], 'little')
                tracks[who].append((t, (v >> 79) & 1023, (v >> 95) & 4095,
                                    (v & 16383)/2, ((v >> 14) & 16383)/2))
        offset += n
    for who, rows in tracks.items():
        for i, (t, pose, seq, x, y) in enumerate(rows):
            if (not 90 <= pose <= 121 or not i or rows[i-1][1:3] == (pose, seq)
                    or t - rows[i-1][0] > .115):
                continue
            j = i+1
            while j < len(rows) and rows[j][1:3] == (pose, seq) and rows[j][0]-rows[j-1][0] < .115:
                j += 1
            if j == len(rows) or rows[j][0]-rows[j-1][0] > .115:
                continue
            end, nxt = rows[j][:2]
            mode = 'guard'
            if nxt in (112, 113, 118):
                mode = 'rise' if nxt != 118 else 'land'
                t0 = end
                k = j+1
                while k < len(rows) and rows[k][1] == nxt and rows[k][0]-rows[k-1][0] < .115:
                    k += 1
                if k == len(rows) or rows[k][0]-rows[k-1][0] > .115:
                    continue
                end, nxt = rows[k][:2]
            else:
                t0 = t
            if nxt not in (set((119, 120, 176, 177, 178, 179)) if mode == 'rise' else guards):
                continue
            # Only count a unique compatible nearby attack and TargetValue.
            # Temporal proximity is not proof of damage attribution.
            options = set()
            for actor, other in tracks.items():
                if who == actor:
                    continue
                left = bisect_left(other, (t-.23,))
                for s, attack, _, xx, yy in other[left:left+10]:
                    if s > t+.035:
                        break
                    if (x-xx)**2 + (y-yy)**2 > 120**2:
                        continue
                    for hit in moves.get(attack, {}).get('hits', []):
                        if pose in hit[6:10]:
                            options.add((attack, hit[5]))
            if len(options) != 1:
                continue
            attack, stun = options.pop()
            # Look for a subsequent block while that same attacker is
            # playing an ACT successor. Keep the original relative times.
            if mode == 'guard' and nxt in guards and 90 <= pose <= 94:
                k = j
                while k < len(rows) and rows[k][1] == nxt and rows[k][0]-end <= .75:
                    k += 1
                if k < len(rows) and rows[k][1] in guard_hits and rows[k][0]-rows[k-1][0] < .115:
                    block_t, _, _, bx, by = rows[k]
                    nearby = set()
                    for actor, other in tracks.items():
                        if actor == who:
                            continue
                        start = bisect_left(other, (t-.13,))
                        origins = {r[2] for r in other[start:start+6] if r[0] < t+.05 and r[1] == attack}
                        idx = bisect_left(other, (block_t-.13,))
                        for time, follow, serial, xx, yy in other[idx:idx+6]:
                            if (time < block_t+.05 and (serial-1) % 4096 in origins
                                    and follow in moves[attack]['links'] and (xx-bx)**2 + (yy-by)**2 < 100**2):
                                nearby.add((actor, follow))
                    if len(nearby) == 1:
                        _, follow = nearby.pop()
                        parries[attack, follow].append((round((end-t)*1000),round((block_t-t)*1000)))
            group = 90 if pose <= 94 else 112 if mode == 'rise' else pose
            samples[mode, group, stun].append(round((end-t0)*1000))


if len(sys.argv) < 2:
    raise SystemExit(__doc__)
for directory in sys.argv[1:]:
    for file in Path(directory).rglob('*.mrc'):
        extract(file)
rows = [[*key, len(values), round(median(values))] for key, values in sorted(samples.items())]
blocked = [[*pair,len(v),round(median(a for a,b in v)),round(median(b for a,b in v))]
           for pair,v in sorted(parries.items())]
summary = dict(files=len(seen), rows=rows, blocked=blocked)
print('guard to block',len(blocked), sorted(blocked,key=lambda r:-r[2])[:8])
print(len(seen), 'unique files,', sum(map(len, samples.values())), 'intervals')
(here / 'guard907.json').write_text(json.dumps(summary, ensure_ascii=False)+'\n')
