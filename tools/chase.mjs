import assert from 'node:assert/strict'
import fs from 'node:fs'
import { data, duel, idle, V, scene, entry, costs, names } from './harness.mjs'
import { airInputTick, owner, keysFor, press } from './inputs.mjs'

const old = JSON.parse(fs.readFileSync(new URL('misses.json', import.meta.url)))
const additional = JSON.parse(fs.readFileSync(new URL('additional.json', import.meta.url)))
const replay = JSON.parse(fs.readFileSync(new URL('replays.json', import.meta.url)))
const distances = [19, 24, 30, 36, 42, 46, 48, 54, 60, 66, 72, 78, 84, 90, 98, 106, 112, 120]
const phases = [0, 0.5, 0.9]
const range = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const round = (x) => (Number.isFinite(x) ? +x.toFixed(1) : '—')
let trials = 0
function route(from, to, d, phase = 0, actor = 0, defense = 'idle', prefix = null) {
  const wi = owner(from),
    open = entry(from)
  const path = prefix ? [...prefix, from] : [open]
  while (path.at(-1) !== from) {
    const k = path.at(-1)
    path.push(data.moves[k].follow === from ? from : k + 1)
    assert.ok(path.at(-1) <= from)
  }
  path.push(to)
  const label = [path.join('→'), d, phase, actor, defense].join('/')
  const { a, b, step, end } = duel(actor, wi, d)
  const followIds = new Set([to])
  for (let id = data.moves[to].follow; id; id = data.moves[id].follow) followIds.add(id)
  const hit = [],
    states = []
  const jump = [260, 282, 298].includes(path[0])
  let index = 0,
    sent = false,
    n = 0,
    begin = 0,
    linked = 0,
    origin,
    follow,
    minGap = Infinity,
    hitAt,
    push = 0,
    forward = 0
  a.rage = 100
  a.emit = (kind, e) => {
    if (kind !== 'hit') return
    hit.push({
      id: a.id,
      damage: e.amount,
      pose: e.previousPose,
      react: b.id,
      tick: n,
      frame: e.frame,
    })
    if (a.id === from && !hitAt) hitAt = b.p.clone()
  }
  let lying = 0
  function tick(cmd) {
    lying = b.prone ? lying + 1 : 0
    const target =
      b.prone && defense === 'roll'
        ? { move: new V(1, 0, 0), aim: Math.PI }
        : b.prone && (defense === 'rise' || (defense === 'recover' && lying >= 30))
          ? { ...idle, command: 'light' }
          : idle
    step(cmd, target, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    if (states.at(-1) !== b.id) states.push(b.id)
    if (hitAt && !hit.some((h) => followIds.has(h.id) && linked && h.tick >= linked))
      push = Math.max(push, range(b.p, hitAt))
    if (
      linked &&
      followIds.has(a.id) &&
      a.clip.hits.some(
        ([l, h]) => a.clip.start + a.f + 1e-6 >= l && a.clip.start + a.f < h + 1 - 1e-6,
      )
    ) {
      minGap = Math.min(minGap, range(a.p, b.p))
      if (follow) forward = Math.max(forward, range(a.p, follow))
    }
  }
  if (jump) {
    tick('jump')
    const delay = airInputTick(path[0], true)
    for (let i = 1; i < delay; i++) tick('')
  }
  tick(press(wi, keysFor(wi, path[0]), 0, jump))
  assert.equal(a.id, path[0], label)
  if (a.id === from) origin = a.p.clone()
  for (n = 1; n < 1200 && a.state === 'attack'; n++) {
    let cmd = ''
    const next = path[index + 1]
    if (next && !sent && a.clip.follow !== next && a.linkWindow) {
      const [l, h] = a.linkWindow
      if (a.clip.start + a.f + 1e-6 >= l + (h - l) * (a.id === from ? phase : 0)) {
        cmd = press(wi, keysFor(wi, next), a.id, a.jumps > 0 && a.jump > 0)
        sent = true
      }
    }
    tick(cmd)
    if (a.time === 0 && a.state === 'attack' && next) {
      assert.equal(a.id, next, label)
      index++
      sent = false
      if (a.id === from && index !== path.length - 1) {
        begin = n
        origin = a.p.clone()
      }
      if (index === path.length - 1) {
        linked = n
        follow = a.p.clone()
      }
    }
  }
  const budget =
    100 -
    path.reduce(
      (v, k, i) => v + (i && data.moves[path[i - 1]].follow === k ? 0 : costs[entry(k)] || 0),
      0,
    )
  assert.equal(!!linked, budget >= 0, label)
  assert.ok(a.state === 'idle' && n < 1200, label)
  assert.equal(a.damageUnits, 2000 - b.hpUnits, label)
  if (linked) assert.equal(a.rage, budget, label)
  const first = hit.filter((h) => h.id === from && h.tick < (linked || Infinity) && h.damage)
  const second = hit.filter((h) => followIds.has(h.id) && h.tick >= linked && linked && h.damage)
  const both = !!(first.length && second.length)
  const answer = {
    d,
    phase,
    path: path.join('→'),
    first,
    second,
    both,
    states,
    linked,
    seconds: (linked - begin) / 60,
    travel: follow ? range(origin, follow) : 0,
    forward,
    minGap,
    push,
    hit,
  }
  end()
  trials++
  return answer
}
const sum = (arr) => round(arr.reduce((n, h) => n + h.damage, 0))
const show = (r) => [
  r.d,
  r.phase,
  sum(r.first),
  sum(r.second),
  r.second[0]?.pose,
  round(r.push),
  round(r.travel),
  round(r.forward),
  round(r.minGap),
]
const proof = route(299, 309, 36)
console.log('blade', JSON.stringify(proof))
const spear = route(292, 284, 36, 0, 0, 'idle', [282])
console.log('spear', JSON.stringify(spear))
for (let actor = 0; actor < 20; actor++)
  for (const phase of phases) {
    const r = route(299, 309, 36, phase, actor)
    assert.ok(r.both && r.second[0].pose === 112, 'ground ' + actor + ' ' + JSON.stringify(show(r)))
  }
assert.deepEqual(
  [proof.first[0].react, proof.second[0].pose, proof.second[0].react],
  [103, 112, 95],
)
assert.ok(Math.abs(proof.seconds - replay.pairs['299-309'].duration) < 1 / 60)
assert.ok(Math.abs(proof.push - 102.71) < 0.1)
assert.ok(spear.both && spear.second[0].pose === 112)
const recovering = route(299, 309, 36, 0, 0, 'recover')
assert.ok(recovering.both && recovering.second[0].pose === 119)
// The native 299-309-0 trial entered 178 at 1566 ms, then took 76 units
// at 1709 ms. Test the early contact and the late escape separately.
const rolling = route(299, 309, 36, 0, 0, 'roll')
assert.ok(rolling.both)
assert.deepEqual(
  rolling.second.map((h) => [h.pose, h.damage]),
  [[178, 7.6]],
)
// After accounting for HP -> 112, the roll starts later. Check both
// sides of the new escape boundary, including the original midpoint.
for (const phase of [0.5, 0.6]) {
  const catchRoll = route(299, 309, 36, phase, 0, 'roll')
  assert.deepEqual(catchRoll.second.map((h) => [h.pose, h.damage]), [[178, 7.6]])
}
const escape = route(299, 309, 36, 0.65, 0, 'roll')
assert.ok(!escape.second.length && escape.states.includes(178))
assert.equal(route(299, 309, 240).hit.length, 0)
assert.equal(old.length, 53)
const records = []
const baseline = trials
for (const [from, to] of [...old, ...additional]) {
  const beforeTrials = trials
  const samples = []
  const mrc = replay.pairs[from + '-' + to]
  const pre = mrc.parent === 296 ? [295, 296] : mrc.parent ? [mrc.parent] : null
  const common = mrc.count ? route(from, to, 36, 0, 0, 'idle', pre) : null
  const wakes = []
  for (const d of distances) {
    // After a knockdown, a later link can catch the rise where an
    // immediate swing passes overhead. Retain the early control as well.
    for (const phase of phases) {
      wakes.push(route(from, to, d, phase, 0, 'rise'))
      if (pre) wakes.push(route(from, to, d, phase, 0, 'rise', pre))
    }
  }
  for (const d of distances) for (const phase of phases) samples.push(route(from, to, d, phase))
  const base = samples.find((r) => r.d === 36 && r.phase === 0)
  const success = samples.filter((r) => r.both)
  const standby = samples.filter((r) => r.first.length)
  const record = {
    from,
    to,
    base,
    common,
    mrc,
    wake: wakes.find((v) => v.both),
    tested: trials - beforeTrials,
    success: success.length,
    first: standby.length,
    second: samples.filter((r) => r.second.length).length,
    example: success[0],
    best: Math.min(...standby.map((r) => r.minGap)),
  }
  records.push(record)
}
assert.equal(scene.children.length, 0)
console.log(
  'total',
  trials,
  'both',
  records.filter((r) => r.success).length,
  'second',
  records.filter((r) => r.second).length,
)
const main = records.slice(0, old.length)
const extra = records.slice(old.length)
const captured = main.filter((r) => r.mrc.count)
const plausible = main.filter((r) => r.mrc.matched)
const connected = (r) => !!(r.success || r.wake || r.common?.both)
const primary = main.filter(connected)
// Both 561-273-0 and 561-273-1 at 24 units had four HP drops
// on 561, followed by a whiff. The earlier 36-unit rise example
// landed only two blows on 561 and never reached the launch.
assert.ok(main.some((r) => r.from === 561 && r.to === 273))
for (const sample of [route(561, 273, 24), route(561, 273, 36, 0.9, 0, 'rise')]) {
  assert.ok(sample.linked && sample.states.includes(100))
  assert.deepEqual(sample.first.map((hit) => hit.damage), [5.1, 5.1, 5.1, 5.1])
  assert.ok([103, 104, 105, 106].includes(sample.first.at(-1).react))
  assert.equal(sample.second.length, 0)
}
// The old 565->297 proof relied on only one lightning hit. P08 at
// 69.13-69.77 and cup-006 at 137.944s show four distinct 76-unit hits.
const lightning = main.find((r) => r.from === 565 && r.to === 297).base
assert.deepEqual(
  lightning.first.map((h) => [h.damage, h.react]),
  Array.from({ length: 4 }, () => [7.6, 103]),
)
assert.ok(lightning.linked && lightning.states.includes(112) && lightning.push > proof.push)
assert.ok(lightning.minGap > lightning.forward && !lightning.second.length)
const count = main.reduce((sum, r) => sum + r.tested, 0)
const missing = main.filter((r) => !connected(r))
const blade = replay.pairs['299-309']
const gun = replay.pairs['292-284']
const num = (n) => (n == null ? '—' : round(n))
const seconds = (r) => r.seconds.toFixed(3)
const row = (values) => '| ' + values.join(' | ') + ' |'
const url = (n) => 'https://www.lxres.com/YingYinLuXiang/MRCLuXiang/' + n + '.html'
assert.ok(blade.matched && gun.matched)
for (const r of records) {
  if (r.mrc.matched) assert.ok(connected(r), 'unreproduced reaction pair ' + r.from + '→' + r.to)
}
const report = [
  '# 9.07 连招追击复核',
  '',
  '本表沿用首轮的回放汇总和正面对战条件，网页结果已重新测试。新增回放、去重统计、录像方的受击数据及侧向与跳跃实测见[实战复现](实战复现.md)。',
  '',
  '## 刀的浪滔天接疾风',
  '',
  '用大刀按 W、左键。进入衔接窗口后按 A、D、W、左键。J 与左键等效。按 F3 可查看当前帧和受击动作。对方输入方向能翻滚脱离。',
  '',
  '星梦杯「萧子芹 vs 蜀山」回放约 803.38 秒，进攻方 299 接 309。对方先出现 103，落到 112，起身动作 119 开始后出现 95。约 1016.71 秒的另一次追击中，对方在 112 后进入 179。回放是网络采样，不能据此判定某一毫秒的本地碰撞。网页另测了保持倒地及翻滚躲开。',
  '',
  '场景间距 36，孟星魂对持枪冷燕。第 ' +
    proof.first[0].tick +
    ' 步第一次扣血，前招使对手后移 ' +
    round(proof.push) +
    '。第 ' +
    proof.linked +
    ' 步转招，第 ' +
    proof.second[0].tick +
    ' 步在动作帧 ' +
    proof.second[0].frame +
    ' 命中倒地的 112，转为 95。两刀分别扣 ' +
    sum(proof.first) +
    ' 和 ' +
    sum(proof.second) +
    '，结束剩余 ' +
    round(200 - sum(proof.first) - sum(proof.second)) +
    '。20 个角色轮换攻守，三个输入时机共 60 组，全部在 112 上命中。另测倒地约半秒后输入起身，命中时对手处于 119。横滚时，最早衔接仍能命中 178，在窗口中点才衔接则落空。间距 240 时两刀均未命中。',
  '',
  '雷斩接殒星斩曾在只计算一次雷斩时命中。第 8 集和 9.07 回放均有连续四击的记录。按四击重测，起距 36 时击退 ' +
    round(lightning.push) +
    '，殒星斩攻击期间最近相距 ' +
    round(lightning.minGap) +
    '。能够转招，后刀未命中。这一段视频没有演示接殒星斩，其他距离和地形仍需对应录像确认。',
  '',
  '## 对照回放',
  '',
  '9.07 实战数据来自[展望杯](' +
    url(906) +
    ')、[星梦杯](' +
    url(999) +
    ')、[水区杯](' +
    url(1164) +
    ')、[蝶众杯](' +
    url(154) +
    ')和[单场回放目录](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/)。另取[1.07 实战合集](' +
    url(1323) +
    ')等对照版本。以 MRC 文件头区分版本。共读到 ' +
    replay.versions[9] +
    ' 份 9.07、' +
    replay.versions[1] +
    ' 份 1.07。只解析回放的动作事件与位置采样，未运行客户端。',
  '',
  '刀前攻后 0.20 至 0.66 秒内，9.07 其他人物出现 103 至 106 的记录共 ' +
    [103, 104, 105, 106].reduce((s, k) => s + replay.directions[9][k], 0) +
    ' 条，1.07 出现 100 共 ' +
    replay.directions[1][100] +
    ' 条。多人混战还可能发生其他攻击，时间相邻不能证明因果。本地 9.07 POS 的 299 按正、背、左、右写明 103、106、105、104，103 接 112。100 接 118 是上挑。本地没有 1.07 的 POS，未把其效果写入本版。',
  '',
  '刀 299 → 309 有 ' +
    blade.count +
    ' 次转招，间隔中位数 ' +
    blade.duration +
    ' 秒，网页最早 ' +
    seconds(proof) +
    ' 秒。回放中后招连续运动至少 1 秒的水平净位移中位数约 ' +
    num(blade.follow) +
    '，网页在攻击帧内最大净位移 ' +
    num(proof.forward) +
    '。网页不开跑、原地出刀。实战里带移动的前招不能直接等同于原地出招。',
  '',
  '枪 282 → 292 → 284 在水区杯出现，例见半决赛「古城小巷他已离回首杀神屠戮处 vs 风月皇朝」约 721.06 秒。网页从跳跃起手，空中 S 攻、ADW 攻、S 攻，飞踢至追击之间 ' +
    seconds(spear) +
    ' 秒。同前置的回放中位数 ' +
    gun.commonTime +
    ' 秒。网页飞踢位移 ' +
    num(spear.travel) +
    '，对方被击飞 ' +
    num(spear.push) +
    '，随后追击命中 ' +
    spear.second[0].pose +
    '。两段分别扣 ' +
    sum(spear.first) +
    ' 和 ' +
    sum(spear.second) +
    '。',
  '',
  '依据[流星笔记](https://www.lxres.com/e/action/ListInfo/?classid=99)的 [POS 参数](https://www.lxres.com/LiuXingBiJi/2207.html)、[出招与连招](https://www.lxres.com/LiuXingBiJi/2206.html)与[动作编号](https://www.lxres.com/LiuXingBiJi/1758.html)。伤害使用本地 Meteor.res 的装备和招式参数，未将未注明版本的[攻击力分析表](https://www.lxres.com/LiuXingBiJi/1560.html)直接套入。',
  '',
  '## 原先的 53 组',
  '',
  '在首轮 9.07 样本中找到 ' +
    captured.length +
    ' 组转招，合计 ' +
    captured.reduce((s, r) => s + r.mrc.count, 0) +
    ' 次。另 ' +
    (53 - captured.length) +
    ' 组没有相同转招记录。只有 ' +
    plausible.map((r) => r.from + '→' + r.to).join('、') +
    ' 在远端动作采样中观察到同一对手先后出现两招相符的受击动作。网页共 ' +
    count +
    ' 次测试，' +
    primary.length +
    ' 组在同一场两招都扣血。其中 ' +
    main.filter((r) => r.success).length +
    ' 组在对手没有输入的情况下连中，另外 ' +
    primary.filter((r) => !r.success).length +
    ' 组仅在对方起身后再次扣血。余下 ' +
    missing.length +
    ' 组未复现两招扣血。样本不足的组合保留为待核实。',
  '',
  '从站立或跳跃用方向与攻击键解析出招。全程同一个对手，开局 100 怒，途中不重置位置、姿势、气血、怒气，也不让对手跑回。起距为 ' +
    distances.join('、') +
    '。在窗口起点、中间、90% 位置分别按攻击。每组 ' +
    phases.length * distances.length +
    ' 场静止对手测试，另在同样起距测试倒地后按攻击起身，及录像常见前置。有起身动作的样本单独标出。',
  '',
  '下表的前段命中与两段命中只计静止对手。首个连中样本写出动作路径、起距、输入位置、两段扣血及后招接触前的对手动作。对手已起身也可能再度受伤，不能据此认定无法逃脱。',
  '',
]
function list(rows) {
  report.push('| 招式 | 前段命中 | 两段命中 | 连中样本 |', '|---|---:|---:|---|')
  for (const r of rows) {
    const example = r.example || (r.common?.both ? r.common : null) || r.wake
    const name = r.from + ' ' + names[r.from] + ' → ' + r.to + ' ' + names[r.to]
    report.push(
      row([
        name,
        r.first,
        r.success,
        example
          ? [
              example === r.wake ? '起身输入' : '静止',
              example.path,
              '起距 ' + example.d,
              example.phase * 100 + '%',
              sum(example.first) + ' → ' + sum(example.second),
              '受击前 ' + example.second[0].pose,
            ].join('，')
          : '未复现',
      ]),
    )
  }
  report.push(
    '',
    '### 位移和时间',
    '',
    '回放列给出相同前后招的转招次数与同一其他角色两次匹配受击动作的候选次数。时差为最常见前置的中位数。网页按该前置最早衔接，起距 36。无回放按普通起手。位移为两点水平直线距离。网页击退从前招首次扣血后算到追击前，可能包含多次命中。回放击退仅取同一时间段附近、受击姿势相符且连续至少 0.4 秒的采样。短横线表示无可用数据。最后一列是前招扣血场次中，后招攻击帧的最小间距。',
    '',
    '| 前招 → 后招 | 回放转招 / 两次反应 | 网页路径 | 间隔秒 回放 / 网页 | 前招位移 回放 / 网页 | 受击位移 回放 / 网页 | 网页后招位移 | 最小间距 |',
    '|---|---|---|---|---|---|---|---|',
  )
  for (const r of rows) {
    const m = r.mrc,
      v = r.common ?? r.base
    report.push(
      row([
        r.from + ' → ' + r.to,
        m.count + ' / ' + m.matched,
        v.path,
        (m.commonTime ?? '—') + ' / ' + seconds(v),
        num(m.travel) + ' / ' + num(v.travel),
        num(m.push) + ' / ' + (v.first.length ? num(v.push) : '—'),
        num(v.forward),
        num(r.best),
      ]),
    )
  }
}
list(main)
report.push(
  '',
  '## 另外核对的 ' + extra.length + ' 组',
  '',
  '本轮更改了起手、倒地和衔接逻辑。三个基础距离和木桩测试中还有以下组合未见后招伤害，使用同一套方法扩展复测，单列避免与原来的 53 组混合。',
  '',
)
list(extra)
report.push(
  '',
  '## 复查方法',
  '',
  '运行 npm run report 可重跑网页测试。tools/replays.py 从已解包的公开 MRC 生成 tools/replays.json，只保留汇总。事件 50 和 51 按同一角色和连续动作序号配对，位置包 2 读取姿势与 XY。坐标换算按每场景单位两个刻度估计。相邻反应以转招后 0.12 秒为分界，查前招开始 0.05 秒至转招后 1.5 秒内同一其他角色的两个方向相符动作。此方法无法排除第三人干扰或网络采样遗漏。',
  '',
  '输入帧和转招时长来自 POS。网页在窗口对应的 Action 转 Blend 时切换，收招期内的有效输入直接切换。动作速度上限从本地程序读取。受击转场额外约 0.10 秒由回放估计，103 到 112 的 ' +
    replay.land[103][0] +
    ' 段采样中位数为 ' +
    replay.land[103][1] +
    ' 秒。测试没有逐帧模拟比赛中的跑速、网络延迟和全部场景。',
  '',
)
console.log({
  count,
  covered: captured.length,
  matched: plausible.length,
  both: primary.length,
  miss: missing.length,
  all: trials,
  controls: baseline,
})
if (process.argv.includes('--report')) fs.writeFileSync('追地复核.md', report.join('\n'))
