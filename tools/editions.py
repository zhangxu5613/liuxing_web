"""Build both rule sets from the local converter without executing the installer."""
import base64
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import convert

project = Path(__file__).resolve().parents[1]
patch = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.home()/'Downloads'/'流星版本转换补丁'


def extract(archive, dest):
    names = subprocess.check_output(['bsdtar', 'tf', archive]).decode().splitlines()
    if any(Path(name).is_absolute() or '..' in Path(name).parts for name in names):
        raise ValueError('Invalid archive path')
    dest.mkdir()
    subprocess.run(['bsdtar', 'xf', archive, '-C', dest], check=True)
    return {str(f.relative_to(dest)).lower(): f for f in dest.rglob('*')
            if f.is_file() and not f.is_symlink()}


def blend_ends(moves):
    # After equal-speed ranges are merged, the end of an intermediate
    # Blend cannot be reconstructed from the rates alone.
    parts = re.split(r'(?im)^Pose[ \t]+(\d+)', convert.txt('pmodel/P0.pos'))
    bodies = dict(zip(parts[1::2], parts[2::2]))
    result = {}
    for key, move in moves.items():
        if not move['links'] or len(move.get('exits', [])) < 2:
            continue
        first = move['exits'][0]
        blends = set()
        for kind, start, end in re.findall(
            r'(?i)(action|blend)\s*\{\s*start\s+(\d+)\s+end\s+(\d+)',
            re.sub('#.*', '', bodies[key])
        ):
            frames = range(int(start), int(end) + 1)
            (blends.update if kind.lower() == 'blend' else blends.difference_update)(frames)
        end = next(n for n in range(first + 1, move['end'] + 2) if n not in blends) - 1
        lo, hi = move['chain'][0]
        if lo <= first and hi > end:
            result[key] = end
    return result


def difference(base, pack):
    moves = {}
    assert base.keys() == pack.keys()
    for key, move in pack.items():
        old = base[key]
        assert old.keys() <= move.keys()
        changes = {k: v for k, v in move.items() if k not in old or old[k] != v}
        for name, width in [('frames', 560), ('left', 56)]:
            if name not in changes:
                continue
            track = base64.b64decode(changes.pop(name))
            middle = base64.b64decode(old[name])
            begin = (old['start'] - move['start']) * width
            end = begin + len(middle)
            assert begin >= 0 and track[begin:end] == middle, (key, name)
            assert len(track) == (move['end'] - move['start'] + 1) * width
            changes.setdefault('extend', {})[name] = [
                base64.b64encode(s).decode() for s in (track[:begin], track[end:])]
        if changes:
            moves[key] = changes
    return dict(moves=moves, blendEnds=blend_ends(pack))


def build(tmp):
    raw = next(patch.glob('*.exe')).read_bytes()
    archive = tmp/'data.7z'
    archive.write_bytes(raw[raw.index(b"7z\xbc\xaf'\x1c"):])
    installer = extract(archive, tmp/'installer')
    a, c, common = [extract(installer['zh'+k+'.mbs'], tmp/k) for k in 'acd']
    base = json.loads((project/'assets/data.json').read_bytes())
    source = convert.files
    result = {}
    for edition, files in [('9.07', c), ('1.07', a)]:
        # The EXE constant offsets in convert are specific to 9.07. Both
        # profiles use that engine and the shared combat table from ZHD.
        convert.files = {**source, **common, **files, 'meteor.exe': c['meteor.exe']}
        output = tmp/'converted.json'
        convert.main(output)
        pack = json.loads(output.read_bytes())
        for name in base.keys() - {'moves', 'fx'}:
            assert pack[name] == base[name], name
        for name in base['fx'].keys() - {'spearImpacts'}:
            assert pack['fx'][name] == base['fx'][name], name
        assert result.setdefault('impacts', pack['fx']['spearImpacts']) == pack['fx']['spearImpacts']
        # Ground and airborne weapon changes both use shared AMB tracks.
        bones, sockets = convert.anim()
        for pose in (24, 36):
            src, lo, hi, swap, end, *_ = convert.poses(0)[pose]
            assert not src and swap == end and lo < swap <= hi
            assert all(convert.poses(i)[pose][:5] == [src, lo, hi, swap, end]
                       for i in range(len(pack['people'])))
            switch = dict(start=lo, end=hi, swap=swap, hits=[], zones=[], links=[], chain=[],
                          frames=convert.encode_frames(bones, sockets, lo, hi),
                          left=base64.b64encode(sockets[lo:hi+1, [3, 2]].astype('<f').tobytes()).decode())
            assert result.setdefault('switches', {}).setdefault(pose, switch) == switch
        # Alt uses either the common track or the actor's own AMB.
        feign = {}
        rises = [convert.poses(i)[35][:3] for i in range(len(pack['people']))]
        for src, lo, hi in rises:
            parent = pack['moves']['35' if lo == pack['moves']['35']['start'] else '119']
            assert not src and parent['start'] <= lo <= hi == parent['end']
        assert result.setdefault('feignRise', rises) == rises
        for i in range(len(pack['people'])):
            src, lo, hi, *_ = convert.poses(i)[117]
            if not src and i:
                assert [src, lo, hi] == convert.poses(0)[117][:3]
                continue
            bones, sockets = convert.anim(f'pmodel/p{i}.amb') if src else convert.anim()
            left = sockets[lo:hi+1, [3, 2]].astype('<f').tobytes()
            feign[i] = dict(start=lo, end=hi, hits=[], zones=[], links=[], chain=[],
                            frames=convert.encode_frames(bones, sockets, lo, hi),
                            left=base64.b64encode(left).decode())
        if 'feign' in result and result['feign'] != feign:
            raise ValueError('Unexpected change to fake death across editions')
        result['feign'] = feign
        result[edition] = difference(base['moves'], pack['moves'])
        print(edition, len(result[edition]['moves']), 'changed clips', result[edition]['blendEnds'])
    return result


if __name__ == '__main__':
    with TemporaryDirectory() as tmp:
        data = json.dumps(build(Path(tmp)), sort_keys=True, ensure_ascii=False,
                          separators=(',', ':')).encode()
    (project/'assets/editions.json').write_bytes(data)
    print(len(data), 'bytes, SHA256', hashlib.sha256(data).hexdigest())
