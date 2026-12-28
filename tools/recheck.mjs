import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { blendMs, sameEntry } from './replay-blend.mjs'
import { data, settleHit, weapons, scene } from './harness.mjs'
import { records, run, label } from './combo-lab.mjs'

const load = (name) => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)))
const { files, pairs } = load('replay_chains')
const baseline = new Set(load('blocked301').map((p) => p.join('-')))
const key = (r) => r.id + '-' + r.next.id
const selected = records.filter((r) => baseline.has(key(r)))
assert.equal(baseline.size, 301)
assert.equal(selected.length, 301)
const ms = (n) => Math.round((1000 * n) / 60)
function median(arr) {
  if (!arr.length) return '—'
  const a = [...arr].sort((x, y) => x - y)
  return Math.round((a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2)
}

// This comparison uses the same weapon, per-hit HP loss and native reaction
// parameters on both sides. No guard button state can be inferred from HP.
function replay(row) {
  const w = weapons[row.w]
  const damage = (id) => settleHit(w.stats.attack, 15, data.moves[id].combat, 2000, 0, false).lost
  const [times, blocks, guard, blockedAt, reactions, contact, hp] = pairs[key(row)] ?? [
    [],
    0,
    null,
    null,
    0,
    null,
    [],
  ]
  const both = hp.filter(
    ([weapon, first, next]) =>
      weapon === w.id && first === damage(row.id) && next === damage(row.next.id),
  )
  return {
    count: times.reduce((n, r) => n + r[1], 0),
    times,
    blocks,
    guard,
    blockedAt,
    reactions,
    contact,
    both,
  }
}

const rows = []
const isCombo = (r) => r.first > 0 && r.second > 0
const uninterrupted = (r) =>
  isCombo(r) && !r.hitGuard && r.interval != null && r.interval < r.guardAt
const scenarios = [
  [24, 0],
  [12, 0],
  [34, 0],
  [36, 0],
  [48, 0],
  [50, 0],
  [54, 0],
  [72, 0],
  [84, 0],
  [24, 0.5],
  [24, 0.8],
  [36, 0.5],
  [54, 0.8],
  [72, 0, true],
  [120, 0, true],
]
const describe = ([d, phase, approach]) => (approach ? '前跑 ' : '') + d + ' / ' + 100 * phase + '%'
const alternatives = [
  [24, false],
  [12, false],
  [36, false],
  [48, false],
  [50, false],
  [54, false],
  [24, 'rise'],
  [12, 'rise'],
  [36, 'rise'],
  [54, 'rise'],
]
let extra = 0
for (const row of selected) {
  const reference = replay(row)
  const tests = scenarios.map(([d, phase, approach]) => run(row, d, phase, true, 27, approach))
  const standard = tests[0]
  let unguarded
  let exampleHit = '—'
  for (const [d, reaction] of alternatives) {
    extra++
    const test = run(row, d, 0, reaction)
    unguarded ??= test
    if (isCombo(test)) {
      exampleHit = d + (reaction ? ' 起身' : ' 静止')
      break
    }
  }
  // Vertical air attacks depend on their takeoff height. Retain every
  // standard result and vary only the initial jump delay, at distance 24.
  if (exampleHit === '—' && row.route[0].air) {
    for (const delay of [35, 20, 10]) {
      extra++
      if (isCombo(run(row, 24, 0, false, delay))) {
        exampleHit = '24 静止，起跳后第 ' + delay + ' 帧出招'
        break
      }
    }
  }
  if (exampleHit === '—' && [267, 343, 419].includes(row.route[0].id)) {
    for (const d of [24, 12, 36, 48, 50, 54]) {
      extra++
      const test = run(row, -d, 0, false)
      if (isCombo(test)) {
        exampleHit = d + ' 背对起手再锁定'
        break
      }
    }
  }
  // Include the map's uneven practice area as a separate terrain control.
  // Never replace the standard frontal result or move either actor mid-chain.
  if (exampleHit === '—' && reference.both.length) {
    for (const d of [24, 12, 36]) {
      extra++
      const test = run(row, d, 0, false, 27, false, 'vm', {
        spawn: [395.65, 380.6, 395.65, 380.6 + d, 180],
        commands: [], recovery: [],
      })
      if (isCombo(test)) {
        exampleHit = d + ' 练习区沿正 Y 方向'
        break
      }
    }
  }
  const { sourceFrame, changeFrame, nextBlend, firstActive, sourceBlend } = standard
  const recorded = sameEntry(row, sourceBlend, reference.times)
  const starter = firstActive != null ? ms(firstActive - changeFrame) : null
  const example = reference.both[0]
  const index = tests.findIndex(uninterrupted)
  const safe = tests.some(isCombo)
  const ref = reference
  const lag = ms(changeFrame - sourceFrame)
  const actual = standard.interval == null ? '—' : ms(standard.interval)
  const status = standard.hitGuard
    ? '被挡'
    : uninterrupted(standard)
      ? '命中'
      : !standard.first
        ? '前招落空'
        : standard.interval === null
          ? '后招未接触'
          : '已转防'
  const table = [
    weapons[row.w].name,
    label(row.id) + ' → ' + label(row.next.id),
    ref.count,
    recorded ? recorded[2] : '—',
    lag,
    recorded ? recorded[3] : '—',
    Math.round(nextBlend * 1000),
    starter ?? '—',
    ref.guard ?? '—',
    standard.guardAt == null || !standard.hitGuard ? '—' : ms(standard.guardAt),
    ref.blockedAt ?? '—',
    actual,
    ref.blocks,
    ref.both.length,
    median(ref.both.map((e) => e[9] - e[6])),
    median(ref.both.map((e) => e[9] - e[7])),
    exampleHit,
    status,
    index < 0 ? '—' : describe(scenarios[index]),
    example ? example[3] + ' @ ' + example[4] + 's' : '—',
  ]
  rows.push({
    key: key(row),
    table,
    ref,
    exampleHit,
    safe,
    index,
    lag,
    recorded,
    standard,
    unguarded,
  })
  if (rows.length % 50 === 0) console.log(rows.length, 'pairs tested')
}
assert.equal(scene.children.length, 0)
const sum = (fn) => rows.reduce((n, r) => n + Number(fn(r)), 0)
const count = (fn) => rows.filter(fn).length
const totals = {
  pairs: rows.length,
  attempts: rows.length * scenarios.length + extra,
  clips: sum((r) => r.ref.count),
  links: count((r) => r.ref.count),
  both: count((r) => r.ref.both.length),
  samples: sum((r) => r.ref.both.length),
  parries: count((r) => r.ref.blocks),
  parried: sum((r) => r.ref.blocks),
  mixed: count((r) => r.ref.both.length && r.ref.blocks),
  sameIntro: count((r) => r.recorded),
  normal: count((r) => isCombo(r.unguarded)),
  reachable: count((r) => r.exampleHit !== '—'),
  held: count((r) => r.standard.hitGuard),
  anytime: count((r) => r.safe),
  beforeGuard: count((r) => r.index >= 0),
  missing: count((r) => r.ref.both.length && r.exampleHit === '—'),
}
console.log(totals)
const missed = rows.filter((r) => r.ref.both.length && r.exampleHit === '—').map((r) => r.key)
assert.deepEqual(missed, [], 'no playable route for a pair with HP evidence')
for (const row of rows) {
  if (row.recorded) {
    const [from, to] = row.key.split('-').map(Number)
    assert.equal(Math.round(data.moves[from].transition * 1000), row.recorded[3], row.key)
    assert.equal(Math.round(blendMs(from, to, row.recorded[3])),
      Math.round(row.standard.nextBlend * 1000), row.key)
  }
}
console.log('paired HP evidence but no double across unguarded tests', missed)
console.log(
  'early',
  rows.filter((r) => r.index >= 0).map((r) => r.key),
)
// Keep the previous baseline fixed, and list any other blocked first contacts separately.
const added = []
for (const row of records.filter((r) => !r.limited && !baseline.has(key(r)))) {
  const test = run(row, 24, 0, true)
  if (!test.hitGuard) continue
  const ref = replay(row)
  const other = scenarios.slice(1).map(([d, p, approach]) => run(row, d, p, true, 27, approach))
  const safe = other.findIndex(uninterrupted)
  const control = run(row, 24, 0, false)
  added.push([
    weapons[row.w].name,
    label(row.id) + ' → ' + label(row.next.id),
    ms(test.guardAt),
    ms(test.interval),
    ref.count,
    ref.blocks,
    ref.both.length,
    control.first / 10 + ' → ' + control.second / 10,
    safe >= 0 ? describe(scenarios[safe + 1]) : '—',
  ])
}
assert.equal(scene.children.length, 0)
console.log('additional blocked pairs', added.length, 'total', added.length + totals.held)
if (process.argv.includes('--report')) {
  const lines = [
    '# 9.07 后招格挡复测',
    '',
    '以 81e2458 版本中起距 24、最早输入且后招首触被挡的 301 组为固定清单。双方保持当局位置、朝向、血量、怒气与动作，不在两招之间重新摆位。',
    '',
    '从 ' +
      Object.keys(files).length +
      ' 份去重的 9.07 MRC 中检出 ' +
      totals.links +
      ' 组对应的连续出招，共 ' +
      totals.clips +
      ' 段。' +
      totals.sameIntro +
      ' 组有相同的前招过渡参数可比较。原始过渡参数和网页实测过渡时间分别列出。其余项目保留缺失标记。',
    '',
    totals.both +
      ' 组有两次受击和扣血匹配的片段，' +
      totals.parries +
      ' 组有受击后转防格挡的片段。其中 ' +
      totals.mixed +
      ' 组两者都有。多人场次可能误配，录像没有可靠记录守方何时开始按防御。两次扣血只能证明曾连续命中，无法证明中间不能防御。',
    '',
    '按原起距且对手不防御时，' +
      totals.normal +
      ' 组两招都扣血。另以首击后的下一帧开始持续防御，原起距最早输入有 ' +
      totals.held +
      ' 组仍被挡。下列 ' +
      scenarios.length +
      ' 种条件中有 ' +
      totals.beforeGuard +
      ' 组至少一次在转防前命中。共测试 ' +
      totals.attempts +
      ' 局。',
    '',
    '防御测试的起距 / 输入窗口百分比分别为 ' +
      scenarios.map(describe).join('、') +
      '。标注前跑时，对手在首击前向攻击者跑近，受到首击后持续防御。空中起手沿用短跳第 27 个模拟帧。末列标注一个扣血匹配的回放编号和前招开始秒数。',
    '',
    '不防御的对照中先测起距 24，再测 12、36、48、50、54，接着在起距 24、12、36、54 测倒地后按攻击起身。空中起手仍未双中时，在间距 24 补测起跳后第 35、20、10 帧出招。背刺另测对手在身后时解锁起手、再锁定接招。按最早时机输入，记录第一种两段扣血的条件。共 ' +
      totals.reachable +
      ' 组有两段扣血，其中原版有双中样本的 ' +
      totals.both +
      ' 组中有 ' +
      (totals.both - totals.missing) +
      ' 组可复现两段伤害。起距和朝向未必与具体录像相同。',
    '',
    '## 本轮新增的后招首触被挡',
    '',
    '修正转招过渡后，另有 ' +
      added.length +
      ' 组在同一条件下被挡，本轮共 ' +
      (added.length + totals.held) +
      ' 组。下列各组单独测试，不计入原 301 组。无防御伤害列按起距 24 最早输入，单位为血量。',
    '',
    '| 兵器 | 前招 → 后招 | 网转防 | 网首触 | 回放数 | 格挡样本 | 双中样本 | 无防御伤害 | 可抢在转防前的起距 / 时机 |',
    '|---|---|---:|---:|---:|---:|---:|---|---|',
    ...added.map((row) => '| ' + row.join(' | ') + ' |'),
    '',
    '## 如何读表',
    '',
    '下表的网页时间对应最早输入。另见[连招时机复测](连招时机复测.md)，按实战转招中位数在允许区间内重新输入。',
    '',
    '回放来源包括[蝶众杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/154.html)、[展望杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/906.html)、[星梦杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/999.html)及[水区杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/1164.html)。MRC 只读 9.07 事件，按 SHA-256 去重。排除连续命令间已进入自动段及过渡时长与前招不符的样本。',
    '',
    '各时间单位为毫秒。转招从前招开始计时，按前招使用的起手过渡时长分组。过渡读取 MRC 连招事件及网页实际使用的 NextPose.Time。判定为后招开始至第一帧有效攻击。转防和首触从前招最后一次受击算起。原版转防、格挡间隔来自同一附近对手连续转入格挡姿势的片段，采样约 50 毫秒。',
    '',
    '双中样本要求同一名角色、武器、受击动作、击退倍率、硬直参数及两次独立扣血符合游戏文件。原出手从后招开始到扣血对应的受击事件，原双中间隔从前招匹配的受击事件到后招受击事件。原版各项时间为各自样本的中位数。网页判定开始与实战命中受站位影响，不能直接用两者之差调整动作速度。',
    '',
    '| 武器 | 前招 → 后招 | 回放数 | 原转招 | 网转招 | 原过渡 | 网过渡 | 网判定 | 原转防 | 网转防 | 原格挡间隔 | 网首触 | 格挡样本 | 双中样本 | 原出手 | 原双中间隔 | 无防御 | 原条件复测 | 可抢在转防前的起距 / 时机 | 回放定位 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|',
    ...rows.map((r) => '| ' + r.table.join(' | ') + ' |'),
    '',
  ]
  writeFileSync('后招格挡复测.md', lines.join('\n'))
}
