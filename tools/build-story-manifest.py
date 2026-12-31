"""Build the browser story manifest from the local 9.07 task sources.

The original single-player files are Big5 PScript sources.  This pass keeps
the authored level, NPC and trigger information as data, so the browser can
run a deterministic task controller without executing native scripts.
"""
from pathlib import Path
import hashlib, json, re, sys

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/Users/sladezhang/Documents/Codex/2026-12-22/new-chat/work/meteor-installer/app')
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[1] / 'assets/tasks.json'
ids = ['sn01','sn03','sn04','sn05','sn09','sn10','sn13','sn14','sn15']
titles = {
    'sn01':'钟乳洞','sn03':'一线天','sn04':'炽雪城','sn05':'皇天城','sn09':'决死阵',
    'sn10':'炼铁狱','sn13':'金华城','sn14':'炎硫岛','sn15':'飞鹏堡',
}
replace = str.maketrans({'鍾':'钟','乳':'乳','洞':'洞','鐵':'铁','鬍':'胡','劍':'剑','槍':'枪','長':'长','衛':'卫','軍':'军','銃':'铳','無':'无','名':'名','殺':'杀','手':'手','野':'野','尚':'尚','甲':'甲','乙':'乙','丙':'丙','丁':'丁','金':'金','華':'华','城':'城','捕':'捕','頭':'头','官':'官','差':'差','決':'决','死':'死','煉':'炼','獄':'狱','炎':'炎','硫':'硫','島':'岛','飛':'飞','鵬':'鹏','堡':'堡','禁':'禁','侍':'侍','长':'长','范':'范','璇':'璇','冷':'冷','燕':'燕','屠':'屠','蒙':'蒙','面':'面','人':'人','護':'护','法':'法','蕭':'萧','安':'安','峨':'峨','嵋':'嵋','疾':'疾','弓':'弓','土':'土','匪':'匪','夜':'夜','猫':'猫','子':'子','火':'火','哨':'哨','兵':'兵','参':'参','金':'金','王':'王','强':'强','石':'石','群':'群','凤':'凤','凰':'凰','高':'高','寄':'寄','萍':'萍','孙':'孙','玉':'玉','伯':'伯','律':'律','香':'香','川':'川','何':'何','破':'破','空':'空','冯':'冯','浩':'浩','孟':'孟','星':'星','魂':'魂','叶':'叶','翔':'翔','小':'小','萧':'萧','子':'子','舆':'舆','王':'王','范':'范','旋':'旋','侍':'侍','官':'官','长':'长','金':'金'})
weapon_index = {0:0, 7:1, 5:2, 8:3, 1:4, 4:5, 9:6, 10:7, 11:8}

def text(path):
    return path.read_bytes().decode('big5', 'replace').replace('\r', '')

def integer(src, key, default=0):
    m = re.search(r'^\s*int\s+' + re.escape(key) + r'\s*=\s*(-?\d+)', src, re.M)
    return int(m.group(1)) if m else default

def scalar(src, key, default=0):
    m = re.search(r'^\s*(?:\w+\s+)?' + re.escape(key) + r'\s*=\s*(?:"([^"]*)"|(-?\d+))', src, re.M)
    if not m:
        return default
    return m.group(1) if m.group(1) is not None else int(m.group(2))

def weapon_records():
    """Map the script's item index to the native W* weapon class."""
    p = ROOT / 'Meteor.res'
    if not p.exists(): return {}
    raw = p.read_bytes(); pos = 60
    def ints(n=1):
        nonlocal pos
        v = __import__('struct').unpack_from('<%di' % n, raw, pos); pos += 4*n; return v
    def string():
        nonlocal pos
        n, = ints(); b = raw[pos:pos+n-1]; pos += n
        return b.decode('big5', 'replace')
    count = __import__('struct').unpack_from('<H', raw, 52)[0]
    out = {}
    for _ in range(count):
        kind, idx = ints(2); name, model = string(), string(); pos += 1; _, n = ints(2)
        props = {}
        for _ in range(n):
            k,v,_ = ints(3); props[k] = v
        mods, = ints(); pos += 40 * mods
        if kind == 1 and 11 in props:
            out[idx] = {'name':name.translate(replace), 'raw':props[11], 'model':model}
    return out

def waypoint_data(path):
    src = text(path)
    points = [list(map(float, row.split())) for row in re.findall(r'^Pos\s+([^\r\n]+)', src, re.M)]
    links = []
    for block in re.split(r'^Pos\s+', src, flags=re.M)[1:]:
        lines = block.splitlines()[1:]
        links.append([int(x.split()[0]) for x in lines if re.match(r'^\d+\s', x)])
    return points, links

def scene_objects(path):
    src = text(path)
    out = []
    for name, pos in re.findall(r'(?ms)^Object\s+([^\r\n]+).*?^\s*Position:\s*([^\r\n]+).*?(?=^Object\s+|\Z)', src):
        vals = [float(x) for x in re.findall(r'-?\d+(?:\.\d+)?', pos)]
        out.append({'name':name.strip(), 'position':vals[:3]})
    return out

def npc_record(path):
    src = text(path)
    name = str(scalar(src, 'Name', path.stem)).translate(replace)
    raw = scalar(src, 'Weapon', 0)
    raw2 = scalar(src, 'Weapon2', 0)
    return {
        'id':path.stem, 'name':name, 'model':int(scalar(src,'Model',0)),
        'weaponCode':raw, 'weapon2Code':raw2, 'weaponRaw':weapon_records_cache.get(raw,{}).get('raw',raw),
        'weapon2Raw':weapon_records_cache.get(raw2,{}).get('raw',raw2),
        'weapon':weapon_index.get(weapon_records_cache.get(raw,{}).get('raw',raw),0),
        'spare':weapon_index.get(weapon_records_cache.get(raw2,{}).get('raw',raw2),4),
        'team':int(scalar(src,'Team',0)), 'think':int(scalar(src,'Think',50)),
        'attack':[int(scalar(src,k,0)) for k in ('Attack1','Attack2','Attack3')],
        'guard':int(scalar(src,'Guard',0)), 'dodge':int(scalar(src,'Dodge',0)),
        'jump':int(scalar(src,'Jump',0)), 'aim':int(scalar(src,'Aim',50)),
        'spawn':int(scalar(src,'Spawn',0)), 'hp':int(scalar(src,'HP',1000)),
    }

weapon_records_cache = weapon_records()
catalog = json.loads((Path(__file__).resolve().parents[1] / 'assets/tasks.json').read_text())
for task in catalog['tasks']:
    if task['id'] not in ids: continue
    tid = task['id']; level = ROOT/'Level'; level_src = text(level/f'{tid}_.pst'); script = text(ROOT/tid/(tid+'.pst'))
    points, links = waypoint_data(level/f'{tid}.wp')
    npc_ids = re.findall(r'AddNPC\("([^"]+)"\)', level_src)
    all_ids = sorted({p.stem for p in level.glob(f'npc{tid[2:]}_*.pst')})
    npcs = [npc_record(level/f'{n}.pst') for n in all_ids]
    task['title'] = f"单机任务 {int(tid[2:]):02d} · {titles[tid]}"
    task['status'] = 'converted'
    task['story'] = {
        'map': titles[tid], 'rule': integer(level_src,'Rule'), 'roundTime': integer(level_src,'RoundTime'),
        'player': {'spawn':integer(level_src,'PlayerSpawn'), 'dir':integer(level_src,'PlayerSpawnDir'),
                   'weaponCode':integer(level_src,'PlayerWeapon'), 'spareCode':integer(level_src,'PlayerWeapon2'),
                   'weaponRaw':weapon_records_cache.get(integer(level_src,'PlayerWeapon'),{}).get('raw',integer(level_src,'PlayerWeapon')),
                   'spareRaw':weapon_records_cache.get(integer(level_src,'PlayerWeapon2'),{}).get('raw',integer(level_src,'PlayerWeapon2')),
                   'hp':integer(level_src,'PlayerHP')},
        'onStart': npc_ids, 'npcs': npcs,
        'objective': {'type':'defeat', 'target':len(npc_ids), 'text':f'击败 {len(npc_ids)} 名敌人，完成 {titles[tid]} 任务'},
        'script': {
            'source':'Level/'+tid+'_.pst', 'bytes':len(level_src.encode('big5','replace')),
            'triggers':len(re.findall(r'\btrg\d+', level_src)),
            'say':len(re.findall(r'Perform\([^\n]*"say"', level_src+script)),
            'pause':len(re.findall(r'Perform\([^\n]*"pause"', level_src+script)),
            'behaviors':sorted(set(re.findall(r'(?:ChangeBehavior|Perform)\([^\n]*?"(follow|patrol|attacktarget|attack|aggress|guard|run|kill|wait)"', level_src+script))),
            'conditions':sorted(set(re.findall(r'Get(?:HP|Enemy|Char|AnyChar)|Distance|GetGameTime', level_src+script))),
            'sourceScript':'/'+tid+'/'+tid+'.pst',
        },
        'level': {'waypoints':points, 'links':links, 'objects':scene_objects(ROOT/tid/(tid+'.des')),
                  'geometry':'/liuxing/tasks/'+tid+'/'+tid+'/'+tid+'.gmb',
                  'collision':'/liuxing/tasks/'+tid+'/'+tid+'/'+tid+'.cob',
                  'visibility':'/liuxing/tasks/'+tid+'/'+tid+'/'+tid+'.pvb'},
    }
OUT.write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+'\n')
print('wrote', OUT, 'tasks', len(catalog['tasks']), 'bytes', OUT.stat().st_size)
