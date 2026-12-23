"""Summarise public 1.07 / 9.07 MRC replays. Reads event data only.
Usage: python3 tools/replays.py path/to/extracted/mrc [another_directory ...]
The generated JSON contains aggregates only, never the replays or their chat.
"""
from collections import Counter, defaultdict
from itertools import groupby
from math import hypot, isfinite
from pathlib import Path
from statistics import median
import json
import struct
import sys

HERE = Path(__file__).resolve().parent


def read_game(path):
    raw = path.read_bytes()
    magic, _, major, minor, count = struct.unpack_from('<5I', raw)
    if magic != 7693 or (major, minor) not in ((9, 7), (1, 7)):
        raise ValueError('Unknown replay header')
    players, actions, links = defaultdict(list), [], []
    offset, previous = 112, {}
    for _ in range(count - 1):
        tag, t, size = struct.unpack_from('<IfI', raw, offset)
        offset += 12
        if not isfinite(t) or offset + size > len(raw):
            raise ValueError('Truncated MRC')
        if tag == 2 and size % 16 == 0:
            for i in range(offset, offset + size, 16):
                actor, = struct.unpack_from('<H', raw, i)
                bits = int.from_bytes(raw[i+2:i+16], 'little')
                # Packed scene snapshots. Pose and action serial agree with
                # the separate start/link events. XY has half-unit resolution.
                players[actor].append((t, (bits >> 79) & 1023, (bits >> 95) & 4095,
                                       (bits & 16383) / 2, ((bits >> 14) & 16383) / 2))
        if tag in (50, 51) and size == 10:
            actor, move, _, serial, blend = struct.unpack_from('<5H', raw, offset)
            actions.append((actor, move, t))
            if tag == 51 and actor in previous:
                src, begin, seq, before = previous[actor]
                if seq + 1 == serial and 0 < t - begin < 6:
                    links.append((actor, src, move, begin, t, before, blend, seq))
            previous[actor] = move, t, serial, blend
        offset += size
    runs = []
    for actor, frames in players.items():
        for (pose, seq), group in groupby(frames, lambda r: r[1:3]):
            run = list(group)
            s, e = run[0], run[-1]
            runs.append((actor, pose, s[0], e[0], hypot(e[3]-s[3], e[4]-s[4]), seq))
    return major, actions, links, runs


def mid(values):
    return round(median(values), 3) if values else None


def main(paths):
    cases = json.loads((HERE/'misses.json').read_text()) + json.loads((HERE/'additional.json').read_text()) + [[299, 309]]
    stats = {tuple(pair): defaultdict(list) for pair in cases}
    moves = json.loads((HERE.parent/'assets/data.json').read_text())['moves']
    targets = {int(k): {int(n) for hit in v['hits'] for n in hit[6:10]} for k,v in moves.items()}
    adjacent = Counter()
    sources = defaultdict(Counter)
    cadence = defaultdict(list)
    versions, reactions, transitions = Counter(), defaultdict(Counter), defaultdict(list)
    matched = checked = 0
    for directory in paths:
        for path in sorted(Path(directory).rglob('*')):
            if path.suffix.lower() != '.mrc':
                continue
            version, actions, links, runs = read_game(path)
            versions[version] += 1
            # These are temporally adjacent responses, not damage logs.
            for actor, move, t in actions:
                if move == 299:
                    for w, pose, start, end, dist, serial in runs:
                        if w != actor and 0.20 < start-t < 0.66 and 90 <= pose <= 106:
                            reactions[version][pose] += 1
            if version != 9:
                continue
            for (w, pose, s, e, _, _), (other, nxt, t, *_) in zip(runs, runs[1:]):
                if w == other and 0 < t-e < .115 and (pose, nxt) in [(103,112),(104,113),(105,112),(106,113)]:
                    transitions[pose].append(t-s)
            prior = {(a,t):k for a,k,_,_,t,*_ in links}
            for actor, src, move, begin, t, intro, blend, seq in links:
                if (src, move) not in stats:
                    continue
                sample = stats[src, move]
                parent = prior.get((actor,begin),0)
                sources[src,move][parent] += 1
                cadence[src,move,parent].append(t-begin)
                victims = defaultdict(list)
                sample['duration'].append(t-begin)
                sample['blend'].append(blend/100)
                sample['incoming'].append(intro/100)
                for who, k, s, e, distance, serial in runs:
                    if who == actor and abs(s-begin) < .2 and k == src:
                        checked += 1
                        matched += (seq & 4095) == serial
                        if (seq & 4095) == serial and abs(e-t) < .15:
                            sample['travel'].append(distance)
                    if who == actor and k == move and abs(s-t) < .2 and serial == ((seq+1) & 4095) and e-s >= 1:
                        sample['follow'].append(distance)
                    if who != actor and begin+.05 < s < t+1.5 and k in targets[src] | targets[move]:
                        victims[who].append((k,s))
                        if s < t+.12 and k in targets[src] and e-s >= .4:
                            sample['push'].append(distance)
                # Require two distinct, direction-compatible reactions on
                # one actor. Timing correlation does not prove HP attribution.
                if any(len(v)>=2 and v[0][0] in targets[src] and v[-1][0] in targets[move]
                       and v[0][1] < t+.12 < v[-1][1] for v in victims.values()):
                    adjacent[src,move] += 1
    print('Headers', versions, 'pose and serial check', matched, '/', checked)
    result = dict(versions=dict(versions), directions={k: dict(c) for k,c in reactions.items()},
                  land={k:[len(v),mid(v)] for k,v in transitions.items()}, pairs={})
    for pair, sample in stats.items():
        parent = sources[pair].most_common(1)[0][0] if sources[pair] else 0
        result['pairs']['-'.join(map(str,pair))] = dict(
            count=len(sample['duration']), parent=parent, matched=adjacent[pair],
            commonTime=mid(cadence[pair[0],pair[1],parent]), **{key:mid(values) for key,values in sample.items()})
    (HERE/'replays.json').write_text(json.dumps(result, indent=2)+'\n')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    main(sys.argv[1:])
