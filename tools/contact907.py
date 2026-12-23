"""Measure 9.07 MRC contacts, with no dependency on the web combat engine.
python3 tools/contact907.py ../../work/records ../../work/records45 [--spear]
"""
import hashlib
import json
import struct
import sys
from bisect import bisect_left
from collections import defaultdict, namedtuple
from itertools import groupby
from math import hypot
from pathlib import Path
from statistics import median

manifest = json.loads(Path(__file__).with_name("field.json").read_text())["files"]
paths = {f.stem: f for arg in sys.argv[1:] for f in Path(arg).glob("*.mrc")}
Sample = namedtuple("Sample", "t pose seq x y z")
front = {90: [295], 91: [296], 96: [297], 95: [305]}
spear = "--spear" in sys.argv
if spear:
    front = {90: [279, 338], 91: [280, 281, 284, 286], 100: [285, 289, 562],
             103: [286, 289, 291, 292, 293, 294, 563, 571], 97: [283, 287],
             98: [287, 288], 96: [290], 110: [288], 114: [282]}
results = defaultdict(list)
pressure = []


def distance(a, b):
    return hypot(a.x - b.x, a.y - b.y)


def read_tracks(buf):
    major, minor, count = struct.unpack_from("<3I", buf, 8)
    assert (major, minor) == (9, 7)
    actors = defaultdict(list)
    offset = 112
    for _ in range(count - 1):
        tag, t, size = struct.unpack_from("<IfI", buf, offset)
        offset += 12
        if tag == 2 and size % 16 == 0:
            for i in range(offset, offset + size, 16):
                actor, = struct.unpack_from("<H", buf, i)
                v = int.from_bytes(buf[i+2:i+16], "little")
                actors[actor].append(Sample(round(t, 4), v >> 79 & 1023, v >> 95 & 4095,
                                           (v & 16383) / 2, (v >> 14 & 16383) / 2, (v >> 28 & 1023) / 2))
        offset += size
    return actors


def run_against_guard(file, guard, other):
    # Compare nearly simultaneous packet pairs and reject runs passing
    # across the defender. The sample of sustained contacts is small.
    if not any(a.pose == 144 for a in other):
        return
    pairs = []
    for a in other:
        b = min(guard, key=lambda p: abs(p.t - a.t))
        if abs(b.t - a.t) <= .031 and abs(b.z - a.z) < 3:
            pairs.append((a, b))
    for running, group in groupby(pairs, lambda p: p[0].pose == 144 and 5 < distance(*p) < 30):
        group = list(group)
        if not running or len(group) < 4:
            continue
        gaps = [distance(a, b) for a, b in group]
        duration = group[-1][0].t - group[0][0].t
        if max(gaps) >= 10 or not .09 <= duration <= len(group) * .084:
            continue
        speed = distance(group[0][1], group[-1][1]) / duration
        pressure.append((file, group[0][0].t, gaps, speed))


def measure(file, actors):
    for actor, track in actors.items():
        end = 0
        for (pose, _), group in groupby(track, lambda p: (p.pose, p.seq)):
            action = list(group)
            start, end = end, end + len(action)
            if pose not in front and (spear or pose not in (16, 17, 18)):
                continue
            if len(action) < 2 or start < 2 or end >= len(track) - 2:
                continue
            prev, first, after = track[start-1], action[0], track[end]
            if after.t - first.t > 4 or any(not 0 <= b.t-a.t < .158 for a, b in
                                          zip(track[start-1:end], track[start:end+1])):
                continue
            for who, others in actors.items():
                if who == actor:
                    continue
                nearby = others[bisect_left(others, (first.t-.12,)):bisect_left(others, (after.t+.04,))]
                if pose not in front:
                    run_against_guard(file, action, nearby)
                    continue
                # Nearby concurrent attack and victim pose are evidence of a
                # possible pairing. MRC positions alone do not prove causality.
                if spear:
                    candidates = [a for a in nearby if a.pose in front[pose] and abs(a.t-first.t) < .15
                                  and abs(a.z-prev.z) < 12 and distance(a, prev) < 110]
                    if candidates:
                        a = min(candidates, key=lambda p: abs(p.t-first.t))
                        target = after.pose if 90 <= after.pose <= 118 else 0
                        tag = f"{a.pose}>{pose}>{target}"
                        results[tag].append((after.t-first.t, distance(prev, after)))
                    continue
                if not any(a.pose in front[pose] and abs(a.t-first.t) < .15 and
                           abs(a.z-prev.z) < 8 and distance(a, prev) < 58 for a in nearby):
                    continue
                tag = str(pose)
                if 90 <= after.pose <= 110:
                    if (pose, after.pose) != (90, 91):
                        continue
                    tag = "90→91"
                results[tag].append((after.t-first.t, distance(prev, after)))


for name, digest in manifest.items():
    buf = paths[name].read_bytes()
    assert hashlib.sha256(buf).hexdigest() == digest
    measure(name, read_tracks(buf))

print("files", len(manifest))
for pose, values in sorted(results.items()):
    duration, travel = zip(*values)
    print(pose, len(values), round(1000 * median(duration)), "ms", round(median(travel), 2))
if spear:
    sys.exit(0)
for name, t, gaps, speed in pressure:
    print(name, t, len(gaps), round(median(gaps), 2), round(speed, 2))
print("contact", round(median(g for _, _, gaps, _ in pressure for g in gaps), 2),
      "speed", round(median(p[3] for p in pressure), 2))
