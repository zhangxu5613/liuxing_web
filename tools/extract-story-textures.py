"""Extract the scene textures referenced by each 9.07 GMB from its PAK.

The Windows client keeps the JPG/BMP files in the scene PAK.  Browsers cannot
read that archive directly, so the release contains only the referenced image
files under ``textures/``.  The script is deterministic and can be run both
when preparing the local fixture and on a server that already has the original
task packages.
"""
from pathlib import Path
import hashlib
import json
import struct
import sys
import zipfile

IDS = ['sn01', 'sn03', 'sn04', 'sn05', 'sn09', 'sn10', 'sn13', 'sn14', 'sn15']
IMAGE_EXTS = {'.jpg', '.jpeg', '.bmp', '.png'}

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/Users/sladezhang/Documents/Codex/2026-12-22/new-chat/work/meteor-installer/app')
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[1] / 'work/task-publish'
MANIFEST = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(__file__).resolve().parents[1] / 'assets/tasks.json'


def gmb_textures(path: Path):
    raw = path.read_bytes()
    at = 10

    def i32():
        nonlocal at
        value = struct.unpack_from('<i', raw, at)[0]
        at += 4
        return value

    def string():
        nonlocal at
        length = i32()
        value = raw[at:at + length].decode('latin1')
        at += length
        return value

    if raw[:10] != b'GMDL V1.00':
        raise ValueError(f'not a GMB file: {path}')
    return [string() for _ in range(i32())]


def sha256(path: Path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def choose_entries(zip_names):
    names = {}
    for name in zip_names:
        path = Path(name)
        if path.suffix.lower() in IMAGE_EXTS:
            names.setdefault(path.name.lower(), name)
    return names


catalog = json.loads(MANIFEST.read_text())
for task in catalog['tasks']:
    tid = task['id']
    if tid not in IDS:
        continue
    source_pak = ROOT / f'{tid}.pak'
    source_gmb = ROOT / tid / f'{tid}.gmb'
    # The server keeps each task in its own directory, while the local
    # installer export keeps the PAK beside the task directory.
    if not source_pak.exists() or not source_gmb.exists():
        source_pak = ROOT / tid / f'{tid}.pak'
        source_gmb = ROOT / tid / tid / f'{tid}.gmb'
    if not source_pak.exists() or not source_gmb.exists():
        raise FileNotFoundError(f'{tid} original PAK/GMB is missing')
    target = OUT / tid / 'textures'
    target.mkdir(parents=True, exist_ok=True)
    # Re-running the script must remove stale references from a previous GMB.
    for old in target.iterdir():
        if old.is_file():
            old.unlink()
    with zipfile.ZipFile(source_pak) as archive:
        all_entries = {Path(name).name.lower(): name for name in archive.namelist()}
        entries = choose_entries(archive.namelist())
        written = []
        for texture in gmb_textures(source_gmb):
            key = Path(texture).name.lower()
            if Path(key).suffix == '.ifl':
                ifl_name = all_entries.get(key)
                if ifl_name is None:
                    raise FileNotFoundError(f'{tid} sequence {texture} is absent from {source_pak}')
                frames = [line.strip() for line in archive.read(ifl_name).decode('latin1').splitlines() if line.strip()]
                if not frames:
                    raise ValueError(f'{tid} sequence {texture} is empty')
                key = Path(frames[0]).name.lower()
            source_name = entries.get(key)
            if source_name is None:
                # Some GMBs spell the extension differently from the PAK.
                stem = Path(key).stem
                source_name = next((name for name in entries.values()
                                    if Path(name).stem.lower() == stem), None)
            if source_name is None:
                raise FileNotFoundError(f'{tid} texture {texture} is absent from {source_pak}')
            # Keep the name stable and URL-safe.  The browser loader uses this
            # lower-case basename when resolving a material.
            out_name = Path(texture).name.lower()
            destination = target / out_name
            destination.write_bytes(archive.read(source_name))
            written.append(destination)
        # IFL files describe animated materials.  Keep their frame list in the
        # package as well so the browser can advance the same sequence.
        ifl_names = [name for name in archive.namelist() if Path(name).suffix.lower() == '.ifl']
        for ifl_name in ifl_names:
            destination = target / Path(ifl_name).name.lower()
            destination.write_bytes(archive.read(ifl_name))
    task['files'] = [entry for entry in task['files'] if not entry['path'].startswith('textures/')]
    for file in sorted(target.iterdir()):
        if file.is_file():
            rel = f'textures/{file.name}'
            task['files'].append({'path': rel, 'size': file.stat().st_size, 'sha256': sha256(file)})
    task['bytes'] = sum(entry['size'] for entry in task['files'])
    print(tid, 'textures', sum(1 for entry in task['files'] if entry['path'].startswith('textures/')))

MANIFEST.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
print('wrote', MANIFEST)
