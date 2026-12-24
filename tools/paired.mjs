import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { records, run, label } from './combo-lab.mjs'
import { data, settleHit, weapons, scene } from './harness.mjs'
const read = (file) => JSON.parse(readFileSync(new URL(file + '.json', import.meta.url)))
const pending = read('pending907'),
  { files, samples } = read('exchanges907'),
  { pairs } = read('replay_chains')
const key = (r) => r.id + '-' + r.next.id
const index = new Map(records.filter((r) => !r.limited).map((r) => [key(r), r]))
const median = (v) => (v.length ? v.slice().sort((a, b) => a - b)[Math.floor(v.length / 2)] : null)
const round = (x) => Math.round(x * 10) / 10
const ms = (x) => Math.round((x * 1000) / 60)
const dist = (a, b, i) => round(Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]))
const gap = (p) => (p ? round(Math.hypot(p[0] - p[2], p[1] - p[3])) : null)
const dual = (t) => t.first > 0 && t.second > 0
function measure(r, d, p, defend) {
  const t = run(r, d, p, defend, 27, false, true)
  const contacts = t.samples
  const a = contacts.findLast((h) => h[0] === 0)?.slice(2)
  const b = contacts.find((h) => h[0] === 1)?.slice(2)
  const end = b ?? t.atActive ?? t.atChange
  return {
    d,
    input: t.atInput,
    entry: Math.round(t.sourceBlend * 1000),
    lag: ms(t.changeFrame - t.sourceFrame),
    first: t.first,
    second: t.second,
    blocked: t.hitGuard,
    interval: t.interval == null ? null : ms(t.interval),
    guard: t.guardAt == null ? null : ms(t.guardAt),
    gap1: gap(a),
    gap2: gap(end),
    attacker: a && dist(a, end, 0),
    defender: a && dist(a, end, 2),
    contact: !!b,
  }
}
function observe(r) {
  const w = weapons[r.w]
  const damage = (id) => settleHit(w.stats.attack, 15, data.moves[id].combat, 2000, 0, false).lost
  const all = samples[key(r)] ?? []
  const hp = all.filter(
    (x) =>
      Array.isArray(x[9]) &&
      x[9][0] === w.id &&
      x[9][1] === damage(r.id) &&
      x[9][2] === damage(r.next.id),
  )
  const guard = all.filter((x) => x[9] === 'guard')
  const hurt = all.filter((x) => x[9] === 'reaction')
  const set = hp.length ? hp : hurt.length ? hurt : guard
  return {
    hp: hp.length,
    hurt: hurt.length,
    guard: guard.length,
    sets: set,
    defense: median(guard.map((x) => x[8])),
  }
}
function trial(r, mask) {
  const { sets, ...e } = observe(r)
  const open = measure(r, 24, 0, false)
  const defend = measure(r, 24, 0, true)
  const { first, last } = run(r, 24, 'scan', false)
  const timing = pairs[key(r)]?.[0] ?? []
  const matching = timing.find((x) => x[0] === open.entry)
  const same = sets.filter((x) => x[2] === open.entry)
  const target = median(same.map((x) => x[3])) ?? matching?.[2]
  const tick = Math.min(last, Math.max(first, Math.round((target ?? open.lag) * 0.06) - 1))
  const aligned = tick === first ? open : measure(r, 24, { tick }, false)
  const late = measure(r, 24, { tick: last }, false)
  const alt = []
  for (const d of [12, 18, 30, 42, 48, 60, 72, 84, 96, 108]) {
    const idle = measure(r, d, { tick }, false)
    const guard = measure(r, d, { tick }, true)
    alt.push([d, dual(idle), dual(guard) && !guard.blocked, guard.blocked])
  }
  const measures = same.length ? same : sets
  return {
    key: key(r),
    mask,
    weapon: weapons[r.w].name,
    move: label(r.id) + ' → ' + label(r.next.id),
    ...e,
    first,
    last,
    open,
    defend,
    aligned,
    late,
    alt,
    matched: same.length,
    time: target,
    n: timing.reduce((n, x) => n + x[1], 0),
    same: matching?.[1] ?? 0,
    median: measures.length
      ? [3, 10, 11, 12, 13].map((k) => median(measures.map((x) => x[k])))
      : null,
    ref: measures.length ? measures[0][0] + '@' + measures[0][1] : '—',
  }
}
assert.equal(pending.length, 946)
assert.equal(pending.filter(([, , m]) => m & 1).length, 676)
assert.equal(pending.filter(([, , m]) => m & 2).length, 308)
assert.equal(new Set(pending.map(([a, b]) => a + '-' + b)).size, pending.length)
const out = []
for (const [a, b, mask] of pending) {
  const r = index.get(a + '-' + b)
  assert.ok(r)
  out.push(trial(r, mask))
  if (out.length % 100 === 0) console.log('reviewed', out.length)
}
assert.equal(scene.children.length, 0)
console.log(
  'HP, reaction or guard, guard, timing, matching',
  ['hp', 'median', 'guard', 'n', 'same'].map((k) => out.filter((v) => v[k]).length),
)
if (process.env.PAIR_LOG) writeFileSync(process.env.PAIR_LOG, JSON.stringify(out) + '\n')
if (process.argv.includes('--report')) {
  const count = (predicate) => out.filter(predicate).length
  const eligible = (r) => r.hp > 0
  const alternate = (r) => r.alt.some((t) => t[1])
  const early = (r) => r.alt.some((t) => t[2])
  const verdict = (r) =>
    !r.first ? '前招无伤' : r.blocked ? '被挡' : r.second ? '两段扣血' : '后招无伤'
  const evidence = (r) => (r.hp ? '扣血' : r.hurt ? '受击' : '格挡')
  const line = (items) => '| ' + items.map((x) => x ?? '—').join(' | ') + ' |'
  const nums = (items) => items.map((x) => x ?? '—').join(' / ')
  const result = out.map((r) => {
    const row = r.aligned
    const pts = r.median
    return line([
      r.weapon,
      r.move,
      ['', '漏', '挡', '两项'][r.mask],
      r.first + '–' + r.last,
      nums([r.open.lag, r.late.lag]),
      r.n ? nums([r.n, r.same]) : null,
      r.time ? nums([r.time, row.lag]) : null,
      pts ? nums([r.hp, r.hurt, r.guard]) : null,
      pts ? evidence(r) + (r.matched ? '同过渡' : '异过渡') + ' ' + r.ref : null,
      pts ? nums(pts.slice(1)) : null,
      nums([row.gap1, row.gap2, row.attacker, row.defender]) + (row.contact ? '' : ' *'),
      nums([r.defense, r.defend.guard, r.defend.interval]),
      nums([verdict(r.open), verdict(r.defend)]),
      r.alt
        .filter((x) => x[1])
        .map((x) => x[0])
        .join('、') || '—',
      r.alt
        .filter((x) => x[2])
        .map((x) => x[0])
        .join('、') || '—',
    ])
  })
  const lines = [
    '# 9.07 未双中与格挡逐组复测',
    '',
    '按版本 1372a5b 的清单固定分母。676 组未双中、308 组被挡，其中 38 组重叠，合并后逐组复测 946 组。两组里都可能包含位移、变式和无伤动作。所有测试保留前招引起的移动、倒地、硬直和朝向变化。',
    '',
    '## 证据范围',
    '',
    '读取 ' +
      Object.keys(files).length +
      ' 份不同的 9.07 MRC，包括 157 份原回放和另 8 份教学录像。原回放中 ' +
      count((r) => r.n) +
      ' 组有同名转招，' +
      count((r) => r.same) +
      ' 组与默认测试路径进入前招的过渡时长相同。全部回放中 ' +
      count((r) => r.median) +
      ' 组能同时定位双方，' +
      count(eligible) +
      ' 组还满足兵器及两次扣血量相符，' +
      count((r) => r.guard) +
      ' 组有防御后格挡记录。其余留空。网络采样有延迟，多人混战可能混入第三方攻击。',
    '',
    '附加起距中原未双中组有 ' +
      count((r) => r.mask & 1 && alternate(r)) +
      ' 组可以双中，原被挡组有 ' +
      count((r) => r.mask & 2 && early(r)) +
      ' 组可以在持续尝试防御时打出两段。起距改变属于条件测试。固定 24、36、54 单位和三个按键时机的前后对比请见[九武器连招验证](九武器连招验证.md)。',
    '',
    '## 读表',
    '',
    '- 漏指原测试未双中，挡指原 24 单位最早输入时后招首次接触被挡。每组保留完整起手路径，用实际指令和角色碰撞测试。输入范围按 60 Hz 模拟帧记录，前招起手为 0。其他时间单位为毫秒。回放提供动作切换时刻，缺少攻击方的实际按键时刻。',
    '- 转招范围取最早和最晚合法输入。回放数列按所有同招、相同前置过渡排列。有相同过渡时，以该组双方定位样本的转招中位数为目标，样本缺失时取转招记录的中位数。网页取最接近的合法按键帧。中间存在多个出招分支，目标时刻未必可达。',
    '- 定位数依次为兵器与两次扣血匹配、仅受击动作相符、先防御后格挡。原版位置优先采用扣血样本，其次受击，最后格挡。样例给出文件编号及秒数，位置取该类同过渡的中位数，缺失时标明异过渡。坐标为录制方受击时间点和邻近网络帧，未用中间空白推断轨迹。',
    '- 两侧位置均按前招命中间距、后招间距、攻击方位移、防守方位移排列，以脚下平面距离计。网页为 24 单位、不防御、对照时机，用前招最后一次接触到后招首次接触测量。星号表示后招未接触，改用首次有效攻击帧或切招帧作观察点。单凭这些数字无法认定原版必连。',
    '- 防御列为录像前招受击到防御中位数、网页首次防御、网页后招首触。网页固定 24 单位最早输入，受击后下一帧开始按防御。如果后招先命中，之后的首次防御会包含新硬直。不得当作前招单独硬直，单招见[受击时间](受击时间.md)。',
    '- 固定结果按不防御、持续尝试防御排列。补测起距为 12、18、30、42、48、60、72、84、96、108，仅开局设置一次。按对照时机出招，无样本时最早输入。末列排除后招首次接触被挡，仍可能包含破防。破防和无缝连击分别判断。',
    '',
    line([
      '兵器',
      '招式',
      '原组',
      '输入帧',
      '转招范围',
      '回放数',
      '原转招 / 网转招',
      '定位数',
      '样例',
      '原版位置',
      '网页位置',
      '防御与首触',
      '固定结果',
      '双中起距',
      '持续按防双中起距',
    ]),
    line(Array(15).fill('---')),
    ...result,
    '',
  ]
  writeFileSync('连招位移复测.md', lines.join('\n'))
}
