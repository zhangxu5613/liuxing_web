"""Pair the recorder's impact positions with network snapshots at the same times.

python3 tools/exchanges907.py ../../work/records{,45,301,9}
Only anonymous positions relative to the attack, never player names or inputs.
"""

from collections import defaultdict
from hashlib import sha256
from math import atan2, degrees, dist, remainder
from pathlib import Path
from struct import unpack_from, iter_unpack
import sys
import json
import replay_chains as rc

here = Path(__file__).resolve().parent
wanted = {(a, b) for a, b, _ in json.loads((here / "pending907.json").read_text())}
games = json.loads((here / "replay_chains.json").read_text())["files"]
samples = defaultdict(list)
files = {}


def extract(f):
    raw = f.read_bytes()
    if len(raw) < 36:
        return
    if unpack_from("<I", raw)[0] != 7693 or unpack_from("<II", raw, 8) != (9, 7):
        return
    digest = sha256(raw).hexdigest()
    if digest in files:
        return
    key = files[digest] = games.get(digest, f.stem)
    _, _, count, turns = unpack_from("<4I", raw, 20)
    offset = len(raw) - 16 * count - 12 * turns
    if offset < 36:
        return
    local = [
        (t, None, None, x, y, z)
        for x, y, z, t in iter_unpack("<4f", raw[offset : offset + 16 * count])
    ]

    def observe(a, b, s, t, intro, actor, opponent, h1, h2, p1, p2, guard, hp):
        if (a, b) not in wanted or (opponent is None and not local):
            return
        target = local if opponent is None else opponent
        c, d = [rc.nearest(actor, h) for h in (h1, h2)]
        x, y = [rc.nearest(target, h) for h in (h1, h2)]
        # The trailing local track contains a sample at impact, often no samples
        # during flight. Never interpolate it to infer a route or key press.
        if max(abs(c[0] - h1), abs(d[0] - h2)) > 0.1:
            return
        if max(abs(x[0] - h1), abs(y[0] - h2)) > (0.015 if hp else 0.06):
            return
        if c[1] not in (a, b) or d[1] != b or h1 >= h2:
            return

        def gap(r, q):
            return round(dist(r[3:5], q[3:5]), 1)

        def yaw(r, q):
            return round(
                remainder(degrees(atan2(q[4] - r[4], q[3] - r[3])) - r[6] * 360 / 256, 360)
            )

        if max(gap(c, x), gap(d, y)) > 175:
            return
        # Each row is [record, seconds, entry ms, switch ms, hit1 ms, reaction1,
        # hit2 ms, reaction2, guard ms since hit1, evidence, gap1, gap2, attacker
        # travel, target travel, bearing1, bearing2, height gap1, height gap2].
        samples[f"{a}-{b}"].append(
            [
                key,
                round(s, 3),
                intro * 10,
                round((t - s) * 1000),
                round((h1 - s) * 1000),
                p1,
                round((h2 - s) * 1000),
                p2,
                round((guard - h1) * 1000) if guard is not None else None,
                hp or ("guard" if p2 in rc.blocks else "reaction"),
                gap(c, x),
                gap(d, y),
                gap(c, d),
                gap(x, y),
                yaw(c, x),
                yaw(d, y),
                round(remainder(c[5] - x[5], 512), 1),
                round(remainder(d[5] - y[5], 512), 1),
            ]
        )

    rc.collect(key, *rc.snapshots(raw), observe=observe)


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        for f in sorted(Path(arg).rglob("*.mrc")):
            extract(f)
    assert games.keys() <= files.keys()
    print("files", len(files), "pairs", len(samples), "exchanges", sum(map(len, samples.values())))
    (here / "exchanges907.json").write_text(
        json.dumps(dict(files=files, samples=samples), separators=(",", ":"), sort_keys=True)
        + "\n"
    )
