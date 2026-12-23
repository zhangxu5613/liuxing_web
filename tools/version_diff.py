"""Compare the two selected extracted SFX payloads. No PE is executed."""
from pathlib import Path
import re,csv,sys,hashlib,struct,json,html
from collections import Counter,defaultdict
from tempfile import TemporaryDirectory
from subprocess import check_output,run
import convert
root=Path(sys.argv[1])
out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
def extract(src,dst):
    dst.mkdir()
    names=check_output(['bsdtar','tf',src]).decode().splitlines()
    assert not any(Path(s).is_absolute() or '..' in Path(s).parts for s in names)
    run(['bsdtar','xf',src,'-C',dst],check=True)
    return {str(f.relative_to(dst)).lower():f for f in dst.rglob('*') if f.is_file() and not f.is_symlink()}
def digest(a):return hashlib.sha256(a.read_bytes()).hexdigest()
def text(a):return a.read_bytes().decode('big5','replace').replace('\r','')
def csvfile(name,rows):
    with (out/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:csv.writer(f).writerows([["'"+v if isinstance(v,str) and v[:1] in ('=','+','@') else v for v in row]for row in rows])
def body(a):
    parts=re.split(r'(?im)^pose[ \t]+(\d+)',text(a))
    result={}
    for id,v in zip(parts[1::2],parts[2::2]):
        groups=defaultdict(list)
        for line in re.sub('#.*','',v).splitlines():
            line=' '.join(line.split()).lower()
            if not line or line in ('{','}'):continue
            key,_,val=line.partition(' ')
            if key[0]=='"':groups['bone'][-1]+=' '+line
            elif val:groups[key].append(val)
        # Keep block boundaries, e.g. a Blend replaced by an Action.
        for i,(k,t) in enumerate(re.findall(r'(\w+)\s*\{([^{}]*)\}',re.sub('#.*','',v))):
            groups['section'+str(i+1)].append(k.lower())
        result[int(id)]={k:' | '.join(re.sub(r'\s*,\s*',', ',v).removeprefix('= ').strip() for v in t) for k,t in groups.items()}
    return result
def act(a):
    s=re.sub('#.*','',text(a)); res=defaultdict(list)
    for i,contents in re.findall(r'(?m)^\s*(\d+)\s*\(([^)]*)\)',s):
        res[int(i)].extend(map(int,re.findall(r'\d+',contents)))
    return {k:','.join(map(str,v)) for k,v in res.items()},re.findall(r'(?i)group\s*\(([^)]+)\)',s)
def refs(name):
    p=vb.index(name.encode('utf-16le'))
    return [hex(m.start()) for m in re.finditer(re.escape(struct.pack('<I',p+0x400000)),vb)]
def rowset(a,b):
    for i in sorted(a.keys() | b.keys()):
        x,y=a.get(i,'—'),b.get(i,'—')
        if x!=y:yield i,x,y
def effects(d,i):
    convert.files=d
    try:layers,audio=convert.pose_effect(i)
    except (AssertionError,KeyError,UnicodeError,struct.error):return {'读取':'仅文件级比较'}
    g={'声音':str(audio)}
    for num,l in enumerate(layers):
        for key in ['kind','name','texture','parent','dims','keys','size','rate','life','speed','flags']:
            if key in l:g[f'{num+1}.{key}']=str(l[key])
    return g
with TemporaryDirectory() as tmp:
    t=Path(tmp);raw=next(root.glob('*.exe')).read_bytes()
    (t/'data.7z').write_bytes(raw[raw.index(b"7z\xbc\xaf'\x1c"):])
    s=extract(t/'data.7z',t/'sfx')
    vb=next(f for n,f in s.items() if n.endswith('.exe')).read_bytes()
    links={name:refs(name) for name in ['ZHA.MBS','ZHC.MBS','ZHD.MBS','当前版本：V1.07','当前版本：V9.07','AVIFil32.DLL','AVIFil32.DLD']}
    assert len(links['ZHD.MBS'])==2
    a,b,d=[extract(s['zh'+k+'.mbs'],t/k) for k in 'acd']
    assert a.keys()==b.keys() and not a.keys()&d.keys()
    a.update(d);b.update(d)
    files=[['相对路径（忽略大小写）','分类','1.07 字节','9.07 字节','1.07 SHA256','9.07 SHA256']]
    for n in sorted(a):
        p,q=a[n],b[n]
        files.append([n,'共同包 D' if n in d else '相同' if digest(p)==digest(q) else '有差异',p.stat().st_size,q.stat().st_size,digest(p),digest(q)])
    csvfile('文件清单',files)
    poses=defaultdict(list)
    for actor in range(20):
        n=f'pmodel/p{actor}.pos'
        for i,x,y in rowset(body(a[n]),body(b[n])):
            for k,l,r in rowset(x if isinstance(x,dict) else {},y if isinstance(y,dict) else {}):
                poses[i,k,l,r].append(actor)
    rows=[['角色编号','动作号','字段（多段按出现顺序）','1.07.16','9.07.16']]
    for (i,k,x,y),who in sorted(poses.items()):rows.append(['全部' if len(who)==20 else ','.join(map(str,who)),i,k,x,y])
    csvfile('动作字段',rows)
    n='common/character.act';u,gu=act(a[n]);v,gv=act(b[n])
    acts=[['起手动作','1.07.16 后招列表','9.07.16 后招列表','新增','移除']]
    for i,x,y in rowset(u,v):
        X,Y=(set(map(int,re.findall(r'\d+',s)))for s in (x,y))
        acts.append([i,x,y,','.join(map(str,sorted(Y-X))),','.join(map(str,sorted(X-Y)))])
    if gu!=gv:acts.append(['分组',str(gu),str(gv),'',''])
    csvfile('连招变化',acts)
    fx=[['特效','层号.字段','1.07.16','9.07.16']]
    for n,state,*_ in files[1:]:
        if state!='有差异' or not n.endswith('.ef'):continue
        i=int(n[-6:-3])
        for k,x,y in rowset(effects(a,i),effects(b,i)):fx.append([n,k,x,y])
    csvfile('特效字段',fx)
    print('counts',Counter(row[1] for row in files[1:]),len(poses),len(set(k[0] for k in poses)),len(acts)-1,len(fx)-1,gu==gv,links)
    print('diff fx',set(x[0] for x in fx[1:]))
    print('D',list(d))
    print('h',Counter(k[1] for k in poses).most_common(15))
    print('ACT',sum(map(lambda x:x.count(',')+1,u.values())),sum(map(lambda x:x.count(',')+1,v.values())))
