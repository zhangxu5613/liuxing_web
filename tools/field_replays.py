"""Extract nearby 9.07 motion samples, link events and recorder HP from MRC.
Usage: python3 tools/field_replays.py ../../work/records ../../work/records45
The fixture retains motion, action events and movement/combat buttons only.
"""
from bisect import bisect_left
from collections import Counter, defaultdict
from hashlib import sha256
from math import dist, isfinite
from pathlib import Path
from struct import iter_unpack, unpack_from
import json
import sys

HERE = Path(__file__).resolve().parent
PAIRS = set(map(tuple, json.loads((HERE/'pairs45.json').read_text()))) | {(305, 297)}
MOVES = json.loads((HERE.parent/'assets/data.json').read_text())['moves']


def active(k, blend):
    clip = MOVES[str(k)]
    def offset(frame):
        t = sum(max(0, min(b + 1, frame) - a) / (30 * speed) for a, b, speed in clip['rates'])
        front = clip['intro']
        if not front or not blend:
            return t
        return t * blend / front if t < front else t + blend - front
    return [round(1000 * offset(f)) for f in (clip['hits'][0][0], clip['hits'][-1][1] + 1)]


def segment(track, s, end):
    i = bisect_left(track, (s,))
    j = bisect_left(track, (end,))
    return [[round((t-s)*1000), *rest] for t, *rest in track[max(0, i-1):j+1]]


def extract(raw, file):
    magic, _, major, minor, count, keys, clicks, coords, turns = unpack_from('<9I', raw)
    assert (magic, major, minor) == (7693, 9, 7)
    actors, commands, hp = defaultdict(list), defaultdict(list), []
    reactions = []
    offset = 112
    for _ in range(count-1):
        tag, t, size = unpack_from('<IfI', raw, offset)
        offset += 12
        assert isfinite(t) and offset+size <= len(raw)
        if tag == 2 and size % 16 == 0:
            for i in range(offset, offset+size, 16):
                w, = unpack_from('<H', raw, i)
                v = int.from_bytes(raw[i+2:i+16], 'little')
                actors[w].append((t, (v & 16383)/2-4096, ((v>>14) & 16383)/2-4096,
                                  ((v>>28) & 1023)/2, (v>>38) & 255, (v>>79) & 1023, (v>>95) & 4095))
        if tag in (50, 51) and size == 10:
            w, k, _, seq, blend = unpack_from('<5H', raw, offset)
            commands[w].append((t, k, seq, blend if tag == 51 else 0, tag))
        if tag == 11 and size == 20:
            reactions.append((t, *unpack_from('<5I',raw,offset)))
        if tag == 25 and size == 6:
            hp.append((t, *unpack_from('<3H', raw, offset)))
        offset += size
    controls = [(t,k,v) for k,v,t in iter_unpack('<IIf',raw[offset:offset+keys*12]) if k in (65,68,83,87,81,32,4096,4608)]
    offset += 12*keys + 8*clicks
    local, view = [], []
    if offset+16*coords+12*turns == len(raw):
        local = [(t, round(x, 2), round(y, 2), round(z, 2)) for x,y,z,t in
                 iter_unpack('<4f', raw[offset:offset+16*coords])]
        # The recorder's camera is independent of the character's orientation.
        view = [(t, round(x, 3), round(y, 3)) for x,y,t in iter_unpack('<3f', raw[offset+16*coords:])]
    for w, acts in commands.items():
        for i, (first, second) in enumerate(zip(acts, acts[1:])):
            s, a, seq, intro, _ = first
            t, b, seq2, blend, tag = second
            if tag != 51 or (a, b) not in PAIRS or seq+1 != seq2 or not 0 < t-s < 6:
                continue
            lag = round((t-s)*1000)
            hit = active(a, intro/100)
            follow = [lag+dt for dt in active(b, blend/100)]
            end = s+follow[1]/1000+.4
            history = segment(actors[w], s, end)
            idx = next((n for n,r in enumerate(history) if r[5:] == [a, seq & 4095]), None)
            origin = history[idx] if idx is not None else None
            others = []
            if origin:
                for enemy, track in actors.items():
                    if enemy == w:
                        continue
                    rows = segment(track, s, end)
                    if not rows or min(abs(r[0]) for r in rows) > 180:
                        continue
                    # Keep all plausible nearby players, including ambiguous team fights.
                    start = min(rows, key=lambda r: abs(r[0]-origin[0]))
                    if dist(origin[1:3],start[1:3]) <= 350:
                        others.append([enemy, rows])
            yield dict(file=file, at=round(s,3), actor=w, pair=[a,b], parent=acts[i-1][1] if intro and i else 0,
                       intro=intro, blend=blend, lag=lag, hit=hit, follow=follow, serial=seq & 4095,
                       motion=history, others=others, local=segment(local,s,end), camera=segment(view,s,end),
                       reactions=[r for r in segment(reactions,s,end) if -450 <= r[0] <= (end-s)*1000],
                       controls=[[t-600,k,v] for t,k,v in segment(controls,s-.6,end) if 0<=t<=(end+.6-s)*1000],
                       hp=segment(hp,s,end))


if __name__ == '__main__':
    files, stats, cases = {}, Counter(), []
    for folder in sys.argv[1:]:
        for f in sorted(Path(folder).rglob('*.mrc')):
            raw = f.read_bytes()
            if unpack_from('<II', raw, 8) != (9, 7):
                continue
            digest = sha256(raw).hexdigest()
            if digest in files.values():
                continue
            files[f.stem] = digest
            cases.extend(extract(raw,f.stem))
    stats.update(tuple(c['pair']) for c in cases)
    print(len(files), 'distinct recordings', len(cases), 'links',stats)
    (HERE/'field.json').write_text(json.dumps(dict(files=files,cases=cases),separators=(',',':'),allow_nan=False))
