"""Build local, self-contained audit pages from the extracted tables."""
import csv,html,json,re,sys
from pathlib import Path
dest=Path(sys.argv[1])
root=Path(__file__).resolve().parents[1]
def page(path,title,sub,tiles,tables):
    raw=json.dumps(tables,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
    source='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TTT</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1600px;background:#f2f3ee;color:#172e32;font:15px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;padding:clamp(14px,3vw,50px)}
header{background:#11393b;border-radius:14px;padding:24px 28px;color:#f5f0e6}h1{font-size:clamp(24px,3vw,38px);line-height:1.3;margin:7px 0}header small{letter-spacing:3px;color:#dfbb7c}header p{margin:8px 0;color:#c4d5cf}
.stats{display:flex;gap:24px;flex-wrap:wrap;margin:16px 0 0}.stats strong{display:block;font-size:26px;color:#f7d6a1}.stats div{font-size:13px}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 12px}button,input{font:inherit;border:1px solid #c8d6d0;background:white;border-radius:8px;padding:7px 13px}button{cursor:pointer;color:#173e3d}button[aria-pressed=true]{background:#12655a;color:white;border-color:transparent}input{width:min(100%,340px)}#count{margin:0 15px;color:#456667}.box{max-height:66vh;overflow:auto;border:1px solid #d4dfdb;border-radius:10px;margin-top:12px;background:white}
table{width:100%;text-align:left;border-spacing:0;font-size:14px;font-variant-numeric:tabular-nums}th,td{white-space:pre-wrap;overflow-wrap:anywhere;min-width:90px;vertical-align:top;padding:10px 13px;border-bottom:1px solid #e2e9e6}th{z-index:1;position:sticky;top:0;background:#d9e9e4;color:#174c48;white-space:nowrap}td:first-child{font-weight:600;color:#11534f;min-width:105px}tr:nth-child(even){background:#fafbf9}tr:hover{background:#f9f1df}td div{max-height:110px;overflow:auto;min-width:95px;max-width:520px}summary{cursor:pointer}#desc{max-width:1180px}footer{margin-top:15px;color:#506966;font-size:13px}
</style><header><small>四方阵　/　资料核对</small><h1>TTT</h1><p>SSS</p><div class="stats">KKK</div></header><nav></nav><p id="desc"></p><input aria-label="筛选" placeholder="按编号、名称或字段搜索"><span id="count"></span><div class="box"><table><thead></thead><tbody></tbody></table></div><footer>本页只读取内嵌表格。可离线打开，按 ⌘ F 或使用上方筛选框查找。</footer>
<script>const db=DDD, $=s=>document.querySelector(s)
let key=Object.keys(db)[0]
function show(){
  let [note,head,...data]=db[key]
  $('#desc').textContent=note
  const s=$('input').value.trim().toLowerCase()
  for(const el of document.querySelectorAll('nav button'))el.setAttribute('aria-pressed',String(el.textContent===key))
  const match=data.filter(row=>row.join(' ').toLowerCase().includes(s))
  $('#count').textContent=match.length+' / '+data.length+' 行'
  for(const [target,rows,tag]of [['thead',[head],'th'],['tbody',match,'td']]){
    const batch=document.createDocumentFragment()
    for(const row of rows){
      const tr=document.createElement('tr')
      for(const value of row){
        const cell=document.createElement(tag)
        const div=document.createElement('div')
        div.textContent=value
        cell.append(div)
        tr.append(cell)
      }
      batch.append(tr)
    }
    $(target).replaceChildren(batch)
  }
  $('.box').scrollTop=0
}
for(const item of Object.keys(db)){const node=document.createElement('button');node.textContent=item;node.onclick=()=>{key=item;$('input').value='';show()};$('nav').append(node)}
$('input').oninput=show;show()</script></html>'''
    path.write_text(source.replace('TTT',title).replace('SSS',sub).replace('KKK',''.join('<div><strong>'+str(value)+'</strong>'+key+'</div>' for key,value in tiles)).replace('DDD',raw))
def readcsv(k):return list(csv.reader((dest/'版本对照'/(k+'.csv')).open(encoding='utf-8-sig')))
pos=readcsv('动作字段')
groups=[
['切换时写入','1.07.16','9.07.16','实际影响'],
['版本包','ZHA.MBS + ZHD.MBS','ZHC.MBS + ZHD.MBS','各 154 个专用包文件和 19 个共用包文件。路径比较忽略大小写。'],
['Meteor.exe','1,945,600 字节','1,945,600 字节','整份替换，内容不同。仅凭文件差异无法断言每个程序分支的作用。'],
['Common/character.act','985 条后招记录','1699 条后招记录','逐项计数，含重复引用。156 个起手列表变化。分组 203、218 分别扩为 203–204、218–219。'],
['pmodel/P0–P19.POS','20 份角色动作表','20 份角色动作表均有变化','动作区间、速度、受击姿势、受击及防御位移、命中部位、衔接时间等发生变化。26 个动作的 TargetPose 或方向变体变化。'],
['大刀前 A · 299','正/背/左/右 100/100/100/100','正/背/左/右 103/106/105/104','正面从挑空变为击飞。TargetMove 1.2 → 1.5。DefenseMove 8 → 12。数值为动作参数，不是米。'],
['大刀后前 A · 305','TargetMove 5，DefenseMove 6','TargetMove 8，DefenseMove 8','连招列表从 4 项到 12 项，加入 297。可在后前 A 后输入平攻，实际能否碰到还看双方位置。'],
['SFX 目录','132 份版本包文件','124 份相同，8 份改变','变化的 EF 为 287、291、297、298、316、317、318、321。可查层、音效、贴图、关键帧。另有 13 份 EF 属于共用包。'],
['Meteor.res','共用 ZHD.MBS','共用 ZHD.MBS','两版本覆盖同一份属性文件。与本机精简包比较，类型 1、2、3 的武器、道具、招式属性和修正项一致，地图记录并不完全相同。'],
['其他共用文件','同一份载荷','同一份载荷','mc/MUA004.MCB、PScriptLib/Def.h、sn22 的 DES/GMB/COB，另有 13 份 SFX。会被覆盖，不构成两个版本之间的差异。'],
['没有直接覆盖','角色 SKC、BNC、AMB','角色 SKC、BNC、AMB','版本包没有替换这些网格、骨架和动画采样。相同 AMB 在两个版本的 POS 中可用不同速度、起止帧播放。'],
['证据与边界','转换器引用位置 0x6A95、0x6AD1','转换器引用位置 0x6F35、0x6F71','静态解析安装包与转换器字符串引用，未执行 EXE。两个分支也都引用 AVIFil32.DLL 和 .DLD，未计入归档覆盖清单。可选改血量、时间等按钮不算版本差异。']]
db={'结论':['仅比较用户提供的两个目标版本。对比的是补丁包里可核实的写入内容，未在 Windows 实机跟踪文件系统。',*groups]}
for k,desc in [('动作字段','每种不同取值按涉及角色合并。字段 section 为动作定义中的区块类型，时间类字段按出现顺序排列，分隔符为竖线。连击可查 299 或 305。'),('连招变化','方向为 1.07 → 9.07。末行列出分组差异。原始后招列表有顺序，新增、移除列以集合比较。'),('特效字段','同一文件的组件按位置比对。键值为时间、位置、旋转、缩放、颜色和透明度等可读轨道。'),('文件清单','含共同覆盖的文件和 SHA-256。搜索“有差异”可查看 30 个不同文件。')]:
    db[k]=[desc,*readcsv(k)]
page(dest/'版本对照'/'版本对照.html','1.07 与 9.07 版本补丁对照','流星版本转换器 V3.01　·　按归档文件与游戏数据逐项比较',[('每版覆盖文件',len(db['文件清单'])-2),('内容不同',30),('动作编号有差异',len(set(r[1] for r in pos[1:]))),('后招列表有差异',len(db['连招变化'])-3)],db)
def tables(name):
    part='';out=[]
    for line in (root/name).read_text().splitlines():
        if line.startswith('## '):part=line[3:].split('　')[0]
        if not line.startswith('|')or line.startswith('|---'):continue
        fields=[x.strip()for x in line.split('|')[1:-1]]
        if line.startswith('| 时刻')or line.startswith('| 输入'):
            if not out:out.append(['兵器',*fields])
            continue
        out.append([part,*fields])
    return out
hud=tables('七段视频核对.md')
combat=tables('九武器实测.md')
excerpt=(root/'录像选段对比.md').read_text().splitlines()
pairs=[[s.strip()for s in x.split('|')[1:-1]] for x in excerpt if x.startswith('| ') ]
notes=[['录像','画面观察与数据边界']]
for block in (root/'七段视频核对.md').read_text().split('## ')[1:]:
    t=block.strip().splitlines()
    notes.append([t[0],t[2]+' '+t[-1]])
page(dest/'武器核对.html','9.07 武器与教学录像核对','血量采用内部单位。10 单位对应网页气血 1 点。录像读数、结算核算和独立对战分别列示。',[('网页武器',9),('新增录像',7),('可读扣血区间',len(hud)-1),('正面对战测试',(len(combat)-1)*4)],{
'录像概览':['本地 BV1MJ411D7Ut 第 4、5、6、9、10、11、12 集。P06 轻剑对应游戏内长剑。已核对过的 P07 和 P08 未重复计入。',*notes],
'同距离对比':[excerpt[2]+' 扣血差为网页减录像。'+str(len(pairs)-1)+' 个选段中，'+str(sum(r[7]=='0' for r in pairs[1:]))+' 个扣血总量相同。起手距离、角度与出招时机可能和教学不同。',*pairs],
'逐次扣血':['按画面血条分段，动作编号为参考归类。核算从上一条读数开始，计入录像中段间耗气和增益。合计区间只能核对总量，不能证明碰撞次数。合太极连续段的 244 按同倍率代表值核算，350 的原始扣怒与此不同。',*hud],
'网页对战':['每个距离列按接触次数 / 扣血 / 最终怒气 / 对手水平位移排列。开始后不重摆位。轻行和跃虎脚在跳跃第 20 帧后落空，第 27 帧后均能命中。初始 10000 HP，0 怒，正面站立。视频机位变化，无法直接量出绝对世界距离。',*combat]})
