"""9.07 MRC → compact timing and height samples. No player IDs or chat stored.

python3 tools/replay_chains.py ../../work/records ../../work/records45 ../../work/records301
"""
from bisect import bisect_left
from collections import defaultdict
from hashlib import sha256
from math import dist, remainder
from pathlib import Path
from statistics import median
from struct import unpack_from
import json
import sys

here = Path(__file__).resolve().parent
data = json.loads((here.parent / 'assets/data.json').read_text())
moves = {int(k): v for k, v in data['moves'].items()}
guards = {g['stance'] for g in data['rules']['guards']}
blocks = {p for g in data['rules']['guards'] for p in g['poses']}
pairs = defaultdict(lambda: defaultdict(list))
heights = defaultdict(list)
swing = defaultdict(list)
manifest = {}
confirmed = defaultdict(list)


def snapshots(raw):
    tracks, commands = defaultdict(list), defaultdict(list)
    hp, damage = [], []
    off = 112
    count, = unpack_from('<I', raw, 16)
    for _ in range(count - 1):
        tag, t, n = unpack_from('<IfI', raw, off)
        off += 12
        if tag == 2 and n % 16 == 0:
            for i in range(off, off+n, 16):
                w, = unpack_from('<H', raw, i)
                v = int.from_bytes(raw[i+2:i+16], 'little')
                tracks[w].append((t, (v >> 79) & 1023, (v >> 95) & 4095,
                                  (v & 16383)/2-4096, ((v >> 14) & 16383)/2-4096,
                                  ((v >> 28) & 1023)/2, (v >> 38) & 255))
        if tag in (50, 51) and n == 10:
            w, k, _, seq, blend = unpack_from('<5H', raw, off)
            commands[w].append((t, k, seq & 4095, blend if tag == 51 else 0, tag))
        if tag == 11 and n == 20:
            damage.append((t, *unpack_from('<5I', raw, off)))
        if tag == 25 and n == 6:
            hp.append((t, *unpack_from('<3H', raw, off)))
        off += n
    return tracks, commands, damage, hp


def between(rows, a, b):
    return rows[bisect_left(rows, (a,)):bisect_left(rows, (b,))]


def nearest(rows, t):
    i = bisect_left(rows, (t,))
    return min(rows[max(0, i-1):i+1], key=lambda r: abs(r[0]-t))


def timing(k, initial):
    m = moves[k]
    def clock(n):
        t = sum(max(0, min(n, b+1)-a)/30/speed for a, b, speed in m['rates'])
        if initial:
            t = t * initial / m['intro'] if t < m['intro'] else t + initial - m['intro']
        return t
    return [(clock(h[0]), clock(h[1]+1), h) for h in m['hits']]


def launch(tracks):
    # Require one plausible launcher and exclude interrupted or airborne starts.
    launchers = {k for k, m in moves.items() if any(100 in h[6:10] for h in m['hits'])}
    for w, rows in tracks.items():
        for j, x in enumerate(rows):
            if x[1] != 100 or not j or rows[j-1][1] in (100, 151, 152, 153, 154, 155, 156, 157, 158, 245, 252, 260, 338, 478, 405):
                continue
            run = []
            for y in rows[j:j+24]:
                if y[1:3] != x[1:3] and y[1] != 118:
                    break
                run.append((round((y[0]-x[0])*1000), remainder(y[5]-rows[j-1][5], 512)))
            if len(run) < 6 or any(abs(z) > 100 for t, z in run):
                continue
            options = {y[1] for v, other in tracks.items() if w != v
                       for y in between(other, x[0]-.21, x[0]+.08)
                       if y[1] in launchers and dist(x[3:5], y[3:5]) < 100}
            if len(options) == 1:
                heights[options.pop()].append(run)


def collect(key, tracks, commands, damage, hp, observe=None):
    if not observe:
        launch(tracks)
    for w, actions in commands.items():
        for (s, a, seq, intro, _), (t, b, serial, blend, tag) in zip(actions, actions[1:]):
            if (tag != 51 or a not in moves or b not in moves[a]['links']
                    or (seq+1) % 4096 != serial or not 0 < t-s < 6):
                continue
            actor = tracks[w]
            # Link 258 after 257 (and other automatic segments) may share
            # the same action serial. Reject those as direct 257 links.
            if moves[a].get('follow') and any(
                    x[1] == moves[a]['follow'] for x in between(actor,s,t)):
                continue
            if moves[a].get('follow'):
                clip = moves[a]
                span = sum((hi-lo+1)/(30*rate) for lo,hi,rate in clip['rates'])
                if intro:
                    span += intro*.01 - clip['intro']
                if t-s > span+.115:
                    continue
            if abs(blend - moves[a]['transition']*100) > .51:
                continue
            rec = pairs[a, b]
            lag = round((t-s)*1000)
            # Compare only the same entry blend. An opener and an attack
            # reached through a previous link have different start lengths.
            rec['lag'].append((intro*10, lag, blend*10))
            if (a,b) in ((253,245),(471,479),(471,465),(253,256),(253,252)):
                run = [(round((r[0]-t)*1000), r[5]) for r in between(actor, s-.05, t+.6)
                       if r[1:3] in ((a,seq), (b,serial))]
                if len(run) >= 7:
                    swing[a, b].append([(dt, remainder(z-run[0][1],512)) for dt,z in run])
            first = timing(a, intro*.01)
            next_hits = timing(b, blend*.01)
            if not first or not next_hits:
                continue
            # A local HP change is stronger evidence than a visible reaction.
            # Save only relative times and expected weapon. Verify the hit
            # parameters and HP loss against the web data in the JS reader.
            def local(origin, windows):
                for lo, hi, h in windows:
                    for stamp, pose, push, stun, arm, who in between(damage, origin+lo-.085, origin+hi+.1):
                        if pose not in h[6:10] or round(h[3]*100) != push or round(h[5]*100) != stun:
                            continue
                        j = bisect_left(hp, (stamp,))
                        for n in range(max(1,j), len(hp)):
                            if hp[n][0] > stamp+.33:
                                break
                            loss = hp[n-1][1]-hp[n][1]
                            if loss > 0:
                                yield who, arm, round((stamp-s)*1000), pose, loss, n
                                break
            if damage:
                for x in local(s, first):
                    y = next((r for r in local(t, next_hits) if r[:2] == x[:2]
                              and x[2] < r[2] and x[5] < r[5]), None)
                    if y and not any(
                        r[5] == x[0] and x[2] < round((r[0]-s)*1000) < y[2] and
                        (r[4] != x[1] or r[1] not in {p for _,_,h in first for p in h[6:10]})
                        for r in between(damage, s, t+next_hits[-1][1]+.1)
                    ):
                        confirmed[a,b].append([x[1],x[4],y[4],key,round(s,3),intro*10,lag,
                                               x[2],x[3],y[2],y[3]])
                        if observe and actor:
                            observe(a,b,s,t,intro,actor,None,s+x[2]/1000,s+y[2]/1000,
                                    x[3],y[3],None,(x[1],x[4],y[4]))
                        break
            if not actor:
                continue
            # Target in a two-person exchange. Exclude simultaneous plausible
            # attackers and uncertain gaps. A pose alone never proves HP loss.
            lo, hi = s+first[0][0]-.085, min(t+.1, s+first[-1][1]+.15)
            end = min(t+next_hits[-1][1]+.15, t+2)
            start = nearest(actor, max(lo, s))
            if abs(start[0]-max(lo,s)) > .15:
                continue
            nearby = [(v, rows) for v,rows in tracks.items() if v != w and rows
                      and abs((r:=nearest(rows, start[0]))[0]-start[0]) < .115
                      and dist(r[3:5], start[3:5]) < 120]
            if len(nearby) != 1:
                continue
            _, rows = nearby[0]
            j = max(1, bisect_left(rows, (lo,)))
            hits = []
            guard = None
            for n in range(j, len(rows)):
                r = rows[n]
                u, pose = r[:2]
                if u >= end or u-rows[n-1][0] > .115:
                    break
                if r[1:3] == rows[n-1][1:3]:
                    continue
                att = nearest(actor, u)
                if abs(att[0]-u) > .1 or dist(r[3:5],att[3:5]) > 120:
                    break
                if u <= hi and any(pose in h[6:10] and l-.085 <= u-s <= z+.15 for l,z,h in first):
                    hits.append((u, pose))
                    guard = None
                    continue
                if not hits:
                    continue
                last = hits[-1][0]
                if pose in guards and not guard:
                    guard = u
                if (u < t+next_hits[0][0]-.085 or u > end or att[1:3] != (b,serial)):
                    continue
                if pose in blocks and guard is not None:
                    if observe:
                        observe(a,b,s,t,intro,actor,rows,last,u,hits[-1][1],pose,guard,None)
                    rec['block'].append((round((guard-last)*1000),round((u-last)*1000)))
                    break
                if any(pose in h[6:10] and l-.085 <= u-t <= z+.15 for l,z,h in next_hits):
                    if observe:
                        observe(a,b,s,t,intro,actor,rows,last,u,hits[-1][1],pose,guard,None)
                    rec['hurt'].append(round((u-last)*1000))
                    break


def profile(runs):
    result = []
    for ms in range(0, 801, 50):
        column = [z for run in runs for t,z in run if abs(t-ms)<26]
        result.append(median(column) if len(column)>1 else None)
    return [len(runs),result]


def summary():
    edges = {}
    for pair, rows in sorted(pairs.items()):
        lag = rows['lag']
        timing = [[x,len(times),round(median(times)),round(median([b for i,t,b in lag if i==x]))]
                  for x in sorted(set(i for i,t,b in lag)) if (times:=[t for i,t,b in lag if i==x])]
        guard = rows['block']
        edges['-'.join(map(str,pair))] = [
            timing, len(guard), round(median(x for x,y in guard)) if guard else None,
            round(median(y for x,y in guard)) if guard else None,
            len(rows['hurt']), round(median(rows['hurt'])) if rows['hurt'] else None,
            confirmed[pair]]
    report = dict(files=manifest, pairs=edges,
                  lift={k:profile(v) for k,v in heights.items()},
                  swings={str(a)+'-'+str(b):profile(v) for (a,b),v in swing.items()})
    print('recordings',len(manifest),'pairs',len(edges),'observations',sum(len(r['lag']) for r in pairs.values()))
    (here/'replay_chains.json').write_text(json.dumps(report,separators=(',',':'),sort_keys=True)+'\n')


if __name__=='__main__':
    if len(sys.argv)<2:
        raise SystemExit(__doc__)
    for arg in sys.argv[1:]:
        for f in sorted(Path(arg).rglob('*.mrc')):
            raw=f.read_bytes()
            if unpack_from('<I',raw)[0]!=7693 or unpack_from('<II',raw,8)!=(9,7):
                continue
            digest=sha256(raw).hexdigest()
            if digest in manifest:
                continue
            manifest[digest]=f.stem
            collect(f.stem,*snapshots(raw))
    summary()
