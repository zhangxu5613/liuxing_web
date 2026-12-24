import fs from 'node:fs'
import { replay as simulate } from './compare.mjs'
import { cases } from './spec.mjs'
import { waitForObservedRise } from './defense.mjs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const [folder, dest, previous] = process.argv.slice(2)
const load = (file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'))
const save = (file, text) => fs.writeFileSync(path.join(dest, file), text)
const plan = load('plan.json')
const trials = load('new.json')
const index = new Map(load('replay2.json').map((x) => [x.key, x]))
const prior = new Map(load('../evidence.json').map((x) => [x.key, x]))
const dual = (t) => t.first > 0 && t.second > 0
const count = (rows, f) => rows.filter(f).length
const hits = (t) => [0, 1].map((i) => count(t.events, (e) => e[1] === i && e[4] > 0))
const strict = (t, v) =>
  t.first === v.first &&
  t.second === v.second &&
  t.blocked === v.blocked &&
  String(hits(t)) === String(hits(v))
const error = (t, v) => t.delta.reduce((s, x, i) => s + Math.abs(x - v.delta[i]), 0)
const label = (t) =>
  dual(t)
    ? '双中'
    : !t.first
      ? t.second
        ? '仅后招扣血'
        : '两段均未扣血'
      : t.blocked
        ? '后招首触被挡'
        : '仅前招扣血'
const units = (x) => Number((x / 10).toFixed(1))
function observation(t, v) {
  const note = []
  if (t.input < v.window[0] || t.input > v.window[1])
    note.push('原版点击在网页窗口外，已投到最近合法帧')
  if (Boolean(t.first) !== Boolean(v.first))
    note.push(t.first ? '网页前招未扣血' : '原版前招未扣血')
  if (t.blocked !== v.blocked) note.push((t.blocked ? '原版' : '网页') + '后招首触被挡')
  if (Boolean(t.second) !== Boolean(v.second) && !t.blocked && !v.blocked) {
    const miss = t.second ? v : t
    note.push(
      (t.second ? '网页' : '原版') +
        (miss.events.some((e) => e[1] === 1) ? '后招有接触但未扣血' : '未记录到后招扣血或格挡'),
    )
  }
  if (String(hits(t)) !== String(hits(v))) note.push('两段扣血次数有差异')
  if (!note.length) note.push(strict(t, v) ? '伤害、次数和首触格挡一致' : '扣血量不同')
  const signed = (x) => (x > 0 ? '+' : '') + Number(x.toFixed(1))
  note.push(
    '网页较原版切招时刻差 ' +
      signed(v.change - t.change) +
      ' ms，间距差 ' +
      signed(v.gap[1] - t.gap[1]),
  )
  return note.join('。')
}
assert.equal(Object.keys(plan).length, 503)
assert.equal(new Set(trials.map((t) => t.k)).size, 503)
assert.equal(trials.length, 503)
assert.equal(index.size, 2822)
fs.mkdirSync(dest, { recursive: true })
async function replay(root, reference) {
  // harness.mjs resolves the game source and the asset bundle from cwd.
  // Importing a different directory alone would build today's game twice.
  const cwd = process.cwd()
  try {
    process.chdir(root)
    const location = (name) => pathToFileURL(path.resolve('tools/vm907/' + name + '.mjs'))
    const { cases } = await import(location('spec'))
    const { replay } = await import(location('compare'))
    for (const key of ['309-300-0', '373-325-0', '255-371-0']) {
      const sample = reference.get(key)
      const check = replay(cases.get(key), sample.take)
      assert.deepEqual(check.events, sample.match.events, key + ' reference check')
      assert.deepEqual(check.delta, sample.match.delta)
    }
    return Object.fromEntries(trials.map((t) => [t.k, replay(cases.get(t.k), t)]))
  } finally {
    process.chdir(cwd)
  }
}
// Only change one input at a time. Do not feed observed states, hits or
// coordinates into an ongoing exchange. Record the controls separately.
function controls(t, v) {
  if (dual(t) === dual(v)) return {}
  const c = cases.get(t.k)
  const test = (input, take = t) => {
    const x = simulate(c, take, input, v.window)
    return x.error ? '未转招' : label(x)
  }
  const [lo, hi] = v.window
  const ctrl = { early: test(lo), mid: test((lo + hi) / 2), late: test(hi) }
  const stance = t.states.find(([time, id]) => id === 17 && time > 0)
  if (c.guard && stance && t.guard != null)
    ctrl.observedGuard = test(t.input, {
      ...t,
      observeGuard: true,
      guardTick: Math.round(stance[0] * 0.06),
    })
  if (c.guard && dual(t) && !dual(v)) {
    const rise = waitForObservedRise({ key: t.k, guard: c.guard, take: t, match: v })
    if (rise) ctrl.rise = label(rise.result)
  }
  return ctrl
}
const before = await replay(previous, prior)
const after = await replay(process.cwd(), index)
const rows = trials.map((t) => {
  const r = index.get(t.k),
    o = prior.get(t.k),
    group = plan[t.k].group
  assert.equal(group === 98, dual(o.take) && !dual(o.match))
  assert.equal(group === 405, !dual(o.take) && dual(o.match))
  assert.equal(t.d, 24)
  assert.deepEqual(t.path, o.take.path)
  const b = before[t.k],
    v = after[t.k]
  assert.ok(!v.error && !b.error, t.k)
  return {
    key: t.k,
    group,
    weapon: r.w,
    command: r.commands,
    name: r.name,
    guard: r.guard,
    primary: o.take,
    original: o.match,
    updated: r.match,
    repeat: t,
    before: b,
    after: v,
    controls: controls(t, v),
    observation: observation(t, v),
  }
})
save('复测双方轨迹.json', JSON.stringify(rows))
const details = [
  '判定',
  '前招掉血',
  '后招掉血',
  '前招次数',
  '后招次数',
  '后招首触格挡',
  '后招按键ms',
  '切招ms',
  '起手间距',
  '切招间距',
  '攻击方位移',
  '受击方位移',
  '攻击方末位移',
  '受击方末位移',
  '攻击方切招角度',
  '受击方切招角度',
  '硬直至恢复ms',
  '转防ms',
  '后招接触间隔ms',
  '目标怒气起/转/终',
  '受击时间与动作',
  '接触时间/段/动作/受击/内部扣血/格挡',
]
const columns = [
  '组别',
  '条件',
  '武器',
  '指令',
  '招式',
  '转防',
  '虚拟机',
  '尝试文件',
  '两次原版双中结论',
  '新样本对照',
  '网页窗口起ms',
  '网页窗口止ms',
  '复测观察',
  '另试窗口起点',
  '另试窗口中点',
  '另试窗口终点',
  '另试原版转防时机',
  '另试原版起身时机',
]
const streams = {
  primary: '首轮原版',
  original: '首轮网页修改前',
  updated: '首轮网页修改后',
  repeat: '复测原版',
  before: '复测网页修改前',
  after: '复测网页修改后',
}
const fields = (t) => [
  label(t),
  units(t.first),
  units(t.second),
  ...hits(t),
  Number(t.blocked),
  t.input,
  t.change,
  ...t.gap.slice(0, 2),
  ...t.delta,
  ...t.toEnd,
  t.facing[1],
  t.targetFacing[1],
  t.stun,
  t.guard,
  t.contact,
  (t.rageAt || t.rage).join('/'),
  (t.reactions || t.states).map((e) => e.join('/')).join(' '),
  t.events.map((e) => e.join('/')).join(' '),
]
const header = [...columns, ...Object.values(streams).flatMap((s) => details.map((f) => s + f))]
const csv = (table) =>
  '\ufeff' +
  table
    .map((line) => line.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(','))
    .join('\r\n') +
  '\r\n'
const table = rows.map((r) => {
  const row = [
    r.group,
    r.key,
    r.weapon,
    r.command,
    r.name,
    r.guard,
    r.repeat.lab,
    fs.readFileSync(path.join(folder, 'done', r.key), 'utf8').trim(),
    dual(r.primary) === dual(r.repeat) ? '一致' : '变化',
    dual(r.repeat) === dual(r.after) ? '双中结论一致' : '仍不一致',
    ...r.after.window,
    r.observation,
    ...['early', 'mid', 'late', 'observedGuard', 'rise'].map((k) => r.controls[k]),
    ...Object.keys(streams).flatMap((k) => fields(r[k])),
  ]
  assert.equal(row.length, header.length)
  return row
})
save('503组逐项复测.csv', csv([header, ...table]))
save(
  '复测双中仍不一致.csv',
  csv([header, ...table.filter((_, i) => dual(rows[i].repeat) !== dual(rows[i].after))]),
)
const report = [
  '# 9.07.16 四台虚拟机复测',
  '',
  '固定清单取自 54adf24 的首轮报告。98 组原版双中但网页改时机和起身后仍未复现，405 组只有网页双中。两批都保留，未用有利的试验替换首轮样本。每个条件在独立练习局中从头操作，出生间距 24，前后招之间不重新摆位。',
  '',
  '## 在新一轮原版记录上比较两版网页',
  '',
  '| 清单 | 条件数 | 原版双中 | 原版结论变化 | 修改前双中结论不符 | 修改后不符 | 修改前严格一致 | 修改后严格一致 | 双方位移误差前 → 后 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
]
for (const g of [98, 405, '合计', ...new Set(rows.map((x) => x.weapon))]) {
  const s = rows.filter((x) => g === '合计' || x.group === g || x.weapon === g)
  if (typeof g === 'number') assert.equal(s.length, g)
  const keys = ['before', 'after']
  const mean = (k) => (s.reduce((n, x) => n + error(x.repeat, x[k]), 0) / s.length).toFixed(2)
  report.push(
    '| ' +
      [
        g,
        s.length,
        count(s, (x) => dual(x.repeat)),
        count(s, (x) => dual(x.primary) !== dual(x.repeat)),
        ...keys.map((k) => count(s, (x) => dual(x.repeat) !== dual(x[k]))),
        ...keys.map((k) => count(s, (x) => strict(x.repeat, x[k]))),
        mean('before') + ' → ' + mean('after'),
      ].join(' | ') +
      ' |',
  )
}
report.push('', '## 仍需核对', '')
for (const g of [98, 405]) {
  const s = rows.filter((r) => r.group === g)
  const stable = s.filter((r) => dual(r.primary) === dual(r.repeat))
  const pending = stable.filter(
    (r) => dual(r.updated) !== dual(r.primary) && dual(r.after) !== dual(r.repeat),
  )
  report.push(
    '- ' +
      g +
      ' 组中，两次原版双中结论一致的有 ' +
      stable.length +
      ' 组。其中两次网页都仍与对应原版不符的有 ' +
      pending.length +
      ' 组。',
  )
}
const pending = rows.filter((r) => dual(r.after) !== dual(r.repeat))
report.push(
  '- 仅看新样本，原版双中而网页未双中 ' +
    count(pending, (x) => dual(x.repeat)) +
    ' 组，网页双中而原版未双中 ' +
    count(pending, (x) => dual(x.after)) +
    ' 组。',
)
report.push(
  '- 在新样本的差异里，前招是否扣血不同的有 ' +
    count(pending, (x) => !!x.repeat.first !== !!x.after.first) +
    ' 组，后招首触格挡不同的有 ' +
    count(pending, (x) => x.repeat.blocked !== x.after.blocked) +
    ' 组。两类可能重叠。',
)
report.push(
  '',
  '## 读数方法',
  '',
  '双中要求前后两招分别扣血。严格一致要求两段各自的扣血数值、次数和后招首次接触格挡状态均一致。双方位移误差取切招时两方各自平面位移绝对误差之和的均值。动作与位置差异仅作为逐项排查依据。两次原版初始按键节奏、实际采样帧和起手位置可能不同，不能把一次落空解释成绝对无法衔接。',
  '',
  'CSV 中的掉血按界面点数列出，接触事件列和原始 JSON 使用内部单位，每 10 单位为 1 点。角度以度为单位，转防和后招接触间隔从前招最后一次扣血计算。受击中再次命中或未观察到恢复的硬直留空。防御条件为受击后 NPC 尝试防御，网页持续防御，二者输入时序可能不同。窗口为网页合法帧的起止，超窗时使用最近合法帧。',
  '',
  '复测双方轨迹.json 保留首轮及复测各自的原版、修改前网页、修改后网页。其余全量报告按首轮样本计算。两套统计不可相加。',
)
report.push(
  '',
  '## 单独改变一个输入的复查',
  '',
  '仅对新样本双中结论不符的条件另试网页衔接窗口的起点、中点和终点。仅在原版观测到防御动作时另试从该时刻按住防御。起身复查在倒地期间等到原版起身操作再输入。每次均从开局重新运行，空白表示没有适用的观测。以下结果不并入主测试。',
  '',
  '- 改后招时机后至少一次改变双中结论的有 ' +
    count(pending, (r) =>
      ['early', 'mid', 'late'].some(
        (k) => r.controls[k] !== '未转招' && (r.controls[k] === '双中') === dual(r.repeat),
      ),
    ) +
    ' 组。',
  '- 另试转防时机后由未双中变成双中的有 ' +
    count(pending, (r) => dual(r.repeat) && r.controls.observedGuard === '双中') +
    ' 组。另试起身时机后由未双中变成双中的有 ' +
    count(pending, (r) => dual(r.repeat) && r.controls.rise === '双中') +
    ' 组。两者可能重叠。',
)
save('两轮差异复测.md', report.join('\n') + '\n')
console.log(
  report.slice(7, 10),
  report.filter((x) => x.startsWith('- ')),
)
