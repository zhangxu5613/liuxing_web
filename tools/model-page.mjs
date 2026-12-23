import fs from 'node:fs'
import { build } from 'esbuild'
const { names, people, moves, weapons, rules, textures } = JSON.parse(
  fs.readFileSync('assets/data.json'),
)
const models = new Set()
function include(m) {
  Object.keys(m.groups).forEach((name) => models.add(name))
  if (m.left) include(m.left)
  m.forms?.forEach(include)
}
for (const m of [...people, ...weapons]) include(m)
const subset = (src) =>
  Object.fromEntries(
    Object.entries(src).filter(([id]) => [4, 5, 6, 7, 8, 9, 400, 401, 404].includes(+id)),
  )
const sample = {
  names,
  people: people.map(({ v, groups, b, walk }) => ({ v, groups, b, walk: subset(walk) })),
  weapons,
  rules: { guards: rules.guards },
  moves: subset(moves),
  textures: Object.fromEntries([...models].map((k) => [k, textures[k]])),
}
const { outputFiles } = await build({
  entryPoints: ['tools/model-view.mjs'],
  write: false,
  bundle: true,
  minify: true,
  legalComments: 'none',
  target: 'es2020',
})
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>四方阵 · 角色模型对照</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b1e22;color:#e9f0e7;font:15px/1.5 -apple-system,"PingFang SC",sans-serif;min-height:100vh;display:flex;flex-direction:column}
header,footer,.controls{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}header,footer{padding:20px 4vw}h1{margin:0;font:600 25px/1.3 "Songti SC",serif;letter-spacing:.09em}
small{letter-spacing:.24em;color:#d5b078;font-size:12px}
select,button{background:#173239;font:inherit;color:inherit;border-radius:6px;border:1px solid #416064;padding:7px 14px;cursor:pointer}
button:hover,select:hover{border-color:#a6dac8}button[aria-pressed=true]{background:#e3c392;color:#152325;border-color:#e3c392}
main{display:flex;flex:1;position:relative;min-height:400px;background:radial-gradient(ellipse at 50% 45%,#436060,#162f34 80%) 0 0/50% 100%;overflow:hidden}
main:after{content:"";position:absolute;top:0;bottom:0;left:50%;border-left:1px solid #71979388}
canvas{display:block;width:100%;height:100%;position:absolute;inset:0;cursor:grab;touch-action:none}canvas:active{cursor:grabbing}
.label{position:absolute;left:2%;top:19px;pointer-events:none;background:#0c2429cf;padding:9px 15px;border-radius:6px}.right{left:52%;color:#f7dba4}
label{display:flex;align-items:center;gap:8px}.label b{display:block;font-size:13px;color:#b7d4ce;font-weight:400;font-variant-numeric:tabular-nums}footer{color:#b2c6c4;font-size:13px}
#status{margin:auto;z-index:1}
@media(max-width:710px){header,footer{padding:12px 16px}h1{font-size:21px}.controls{gap:7px;font-size:13px;justify-content:start}button,select{padding:5px 9px}.label{padding:6px 9px;font-size:13px}.label b{font-size:11px}}
</style></head><body><header><div><small>四方阵　/　9.07</small><h1>角色模型对照</h1></div>
<div class="controls"><label>角色<select id="actor"></select></label><label>兵器<select id="weapon"></select></label><button id="close" aria-pressed="false">面部特写</button><button id="wire" aria-pressed="false">查看线框</button><button id="reset">复位</button></div></header>
<main><canvas id="models" aria-label="同一姿势下的两版角色模型"></canvas><div class="label">原始模型<b id="before"></b></div><div class="label right">优化模型<b id="after"></b></div><div id="status">正在载入角色…</div></main>
<footer><span>拖动旋转 · 滚轮缩放 · 两侧视角同步</span><span>相同骨架、姿势与贴图　/　右侧细分网格并调整法线与材质</span></footer>
<script type="application/json" id="data">${JSON.stringify(sample).replaceAll('<', '\\u003c')}</script>
<script>${outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>
<!--${fs.readFileSync('vendor/three-LICENSE', 'utf8')}--></body></html>`
fs.writeFileSync(process.argv[2] || '../角色模型对照.html', page)
