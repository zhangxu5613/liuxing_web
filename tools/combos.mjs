import fs from 'node:fs'
import assert from 'node:assert/strict'
import { data, Directions, duel, books, weapons, names, costs, entry, idle, scene } from './harness.mjs'

import { airInputTick, owner, poses, keysFor, press } from './inputs.mjs'
export { owner, poses, keysFor, press }
const out = [
  '# 刀、枪、剑的连招表',
  '',
  '方向依次按，表内每组字母后按一次左键或 J。「平攻」只按攻击键。每行给出当前动作在原包允许的直连指令和对应动作编号。短横线范围为可衔接的原始帧。怒气不足时不能发动耗气招式。',
  '',
  '大刀「伯乐难寻」按 S W 攻击，再按一次平攻接「殒星斩」。原包把 295 至 297 归为同一组，305 的连招表指定 297。若再次平攻，297 接回 295。木桩验证两刀分别扣 8.3、7.6。实战对手可能被击退或倒地，能出招不保证能打中。',
  '',
  '以攻击键按下时的动作帧为准，每个窗口只认第一次有效攻击。按动作段结束时的 Blend 边界转招，已进入收招时可直接切换，起手过渡使用前招的 NextPose.Time。过早、过晚、重复、怒气不足或不在表内的按键全部丢弃，收招后需要重新按。自动接段不重复付费。测试连入 294、369、312 或 313 时仍需 100 怒。',
  '',
  '## 依据',
  '',
  '按[9.07 连招文件格式](https://www.lxres.com/LiuXingBiJi/2206.html)解析本机 Common/character.act，根据[动作文件说明](https://www.lxres.com/LiuXingBiJi/2207.html)读取 Pmodel/P0.pos 的 NextPose 区间，参考[星梦杯实战录像](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/999.html)核对衔接时间。动作编号查对[动作资料表](https://www.lxres.com/LiuXingBiJi/1758.html)，按键参照[9.07 出招表](https://www.962.net/gl/31187_all.html)。资料中左右方向重复的地方，沿用出招表和本项目按键。',
  '',
  '另核对了[9.07 剑法实战资料](https://www.fxxz.com/gonglue/11740.html)的下上攻接平攻、左攻及上上攻，以及[刀法资料中 9.07 的部分](https://game.zol.com.cn/78/785516.html)的两次平攻接必杀。其他版本的连招未计入。',
  '',
]
let total = 0,
  verified = 0,
  charged = 0,
  tests = 0,
  hits = 0,
  late = 0,
  early = 0
const summary = []
const details = [
  '# 连招伤害实测',
  '',
  '孟星魂对持枪冷燕，双方气血 200。每行是一个可输入的直接衔接。每格按「前招扣血 → 后招扣血（后招接触数 / 对方净增怒）」排列。接触包括格挡。后招含自动接段。对战允许受击位移，木桩也会被击飞。格挡测试允许破防。单位为场景坐标。',
  '',
  '从站立或跳跃起手，按方向和攻击键进入前招及后招，自动段自然播放。只在开局给 100 怒，全程保留对手姿势、位置和气血。表中两项伤害不含进入前招之前的铺垫动作。怒气不足的组合单独标明，不算落空。未主动起身的对手会保持倒地。',
  '',
  '实测结果适用于这个网页版本和指定站位。后招扣血为零的情况保留在表里，可能是被击退、腾空、倒地、位置偏离或格挡。另有单招核对和距离复查。没有运行 Windows 版逐项比对。',
  '',
]
const absolute = (a) => a.clip.start + a.f + 1e-6
const scenarios = [
  [36, '对战'],
  [24, '对战'],
  [54, '对战'],
  [36, '木桩'],
  [36, '格挡'],
]
// Exercise complete paths through the keyboard parser. A path to each source
// uses its ordinary combo group or the preceding automatic phase.
let playable = 0
const limited = []
function enterSource(wi, from, target, a, tick) {
  const opening = from === 573 ? 572 : entry(from)
  const path = [opening]
  while (path.at(-1) !== from) {
    const prev = path.at(-1)
    const next = data.moves[prev].follow === from ? from : prev + 1
    assert.ok(
      next <= from && (data.moves[prev].links.includes(next) || data.moves[prev].follow === next),
    )
    path.push(next)
  }
  const label = path.join('→') + '→' + target
  const aerial = [260, 282, 298].includes(opening)
  if (aerial) {
    tick('jump')
    // Match combo-lab's rising sword route. Starting during descent
    // would test touchdown instead of the NextPose window.
    const delay = airInputTick(opening, true)
    for (let n = 1; n < delay; n++) tick('')
  }
  tick(press(wi, keysFor(wi, opening), 0, aerial))
  assert.equal(a.id, opening, label)
  for (const next of path.slice(1)) {
    const prev = a.id
    const auto = data.moves[prev].follow === next
    let tapped = false
    for (let n = 0; n < 600 && a.id === prev; n++) {
      const input = !auto && !tapped && a.linkWindow
      tick(input ? press(wi, keysFor(wi, next), prev, a.jumps > 0 && a.jump > 0) : '')
      if (input) tapped = true
    }
    assert.equal(a.id, next, label)
  }
  assert.equal(a.id, from, label)
}
function playFromNeutral(wi, from, seq, target) {
  const { a, b, step, end } = duel(0, wi, 36)
  const tick = (command) => step(command, idle, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
  a.rage = 100
  enterSource(wi, from, target, a, tick)
  const label = from + '→' + target
  const available = 100 - (costs[from === 573 ? 572 : entry(from)] || 0)
  assert.equal(a.rage, available, label)
  for (let n = 0; n < 600 && !a.linkWindow && a.id === from; n++) tick('')
  assert.ok(a.linkWindow && a.id === from, label)
  const requested = costs[entry(target)] || 0
  tick(press(wi, seq, from, a.jumps > 0 && a.jump > 0))
  const allowed = available >= requested
  if (allowed) {
    playable++
    for (let n = 0; n < 600 && a.time > 0 && a.id === from; n++) tick('')
    assert.equal(a.id, target, label)
    assert.equal(a.time, 0, label)
  } else {
    limited.push(from + '→' + target)
    assert.ok(!a.link && a.id === from && a.time > 0, label)
  }
  for (let n = 0; n < 1000 && a.state === 'attack'; n++) {
    tick('')
    assert.equal(a.rage, available - (allowed ? requested : 0), label)
  }
  assert.equal(a.state, 'idle', label)
  assert.equal(a.damageUnits, 2000 - b.hpUnits, label)
  end()
}

function trial(wi, from, seq, target, d, mode, actor = 0, phase = 0.5, fullStart = true) {
  const { a, b, step, end } = duel(actor, wi, d)
  const label = [wi, from, seq || '平攻', target, d, mode, actor, phase].join('/')
  const input = mode === '格挡' ? { ...idle, guard: true, aim: Math.PI } : idle
  const fixed = mode === '木桩'
  const tick = (cmd) => step(cmd, input, fixed, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
  a.rage = fullStart ? 100 : 0
  enterSource(wi, from, target, a, tick)
  const initialDamage = a.damageUnits
  const available = a.rage
  const air = a.jumps > 0 && a.jump > 0
  const paid = costs[entry(target)] || 0
  if (available < paid) {
    while (!a.linkWindow && a.state === 'attack') tick('')
    assert.ok(a.linkWindow, label)
    tick(press(wi, seq, from, air))
    assert.ok(!a.link && a.id === from, label)
    end()
    return { unavailable: true, first: 0, second: 0, text: '怒气不足' }
  }
  let gap = Infinity,
    hp = b.hpUnits,
    rage = b.rage,
    count = 0,
    first = 0,
    second = 0,
    before = 0
  let linked = false,
    frame = 0,
    prev = -1
  a.emit = (kind, e) => {
    if (kind !== 'hit') return
    const h = a.clip.hits[e.window]
    assert.ok(
      e.frame >= h[0] - 1e-5 && e.frame < h[1] + 1 && frame > prev,
      label + ' hit outside Attack or twice in one tick',
    )
    prev = frame
    const { attackPercent, rageDelta } = a.clip.combat
    const base = data.weapons[wi].stats.attack
    const value = Math.max(
      0,
      base +
        Math.trunc(
          Math.fround(base * Math.fround(Math.fround(attackPercent * data.rules.percent) - 1)),
        ) -
        data.weapons[b.wi].stats.defense,
    )
    const lost = e.blocked ? 0 : Math.min(hp, value)
    if (e.blocked) assert.ok(!h[4])
    hp -= lost
    const gain = Math.floor(((e.blocked ? value : lost) * 14) / (e.blocked ? 500 : 100))
    rage = Math.max(0, Math.min(100, Math.min(100, rage + gain) + (e.blocked || !hp ? 0 : rageDelta)))
    assert.deepEqual([b.hpUnits, b.rage, e.amount], [hp, rage, lost / 10], label + ' damage or rage')
    if (linked) {
      second += lost
      count++
    } else first += lost
    hits++
  }
  const [lo, hi] = a.clip.chain[0]
  const cmd = press(wi, seq, from, air, 'W')
  assert.ok(!a.linkWindow, label + ' early boundary')
  let sent = false
  const want = lo + (hi - lo) * phase
  for (; frame < 600 && !linked; ) {
    let button = ''
    if (!sent && a.clip.start + a.branchKey + 1e-6 >= want) {
      assert.ok(a.linkWindow, label + ' window')
      button = cmd
      sent = true
    } else if (!frame && mode === '对战' && d === 36) {
      button = cmd
      early++
    } else if (sent && phase === 0) button = 'light'
    frame++
    tick(button)
    assert.equal(a.state, 'attack', label + ' dropped to neutral')
    if (!sent) assert.ok(!a.link && a.time > 0 && a.id === from, label + ' buffered early press')
    if (a.time === 0) {
      assert.ok(sent, label + ' switched without fresh press')
      assert.equal(a.id, target, label)
      linked = true
      before = b.rage
    } else if (sent) assert.equal(a.link?.target, target, label + ' confirmed link changed')
  }
  assert.ok(linked, label + ' not reached')
  assert.equal(a.rage, available - paid, label)
  if (paid === 100) assert.ok(a.castingUltimate, label)
  while (a.state === 'attack' && frame++ < 1200) {
    tick('')
    if (a.state === 'attack' && a.clip.hits.some(([l, r]) => absolute(a) >= l && absolute(a) < r + 1)) {
      gap = Math.min(gap, Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y))
    }
    assert.equal(a.rage, available - paid, label + ' attacker gained rage')
  }
  assert.equal(a.state, 'idle', label + ' stuck')
  assert.deepEqual(
    [b.hpUnits, a.damageUnits, b.rage],
    [2000 - initialDamage - first - second, initialDamage + first + second, rage],
    label,
  )
  const result = {
    first,
    second,
    count,
    gap,
    net: b.rage - before,
    text: first / 10 + ' → ' + second / 10 + '（' + count + ' / ' + (b.rage - before) + '）',
  }
  tests++
  end()
  return result
}
function reject(wi, from, seq, target) {
  const { a, step, end } = duel(0, wi)
  a.rage = 100
  if (from === 260 || from === 261) {
    step('jump')
    for (let t = 1; t < airInputTick(260, true); t++) step('')
  }
  step('@' + from)
  const [lo, hi] = a.clip.chain[0]
  a.rage = 100
  const cmd = press(wi, seq, from, [260, 261, 282, 298].includes(from))
  let tooLate = false
  // Early, late and repeated invalid presses, including the last recovery tick.
  for (let t = 0; t < 600 && a.id === from; t++) {
    const f = absolute(a)
    // The last key can remain visible while waiting for the floor.
    // A strike after landing cannot use an airborne branch either.
    const landed = (from === 260 || from === 261) && !a.jumps
    const outside = f < lo || f >= hi + 1 || landed || a.time + 1e-8 >= a.span
    if (f >= hi + 1) tooLate = true
    assert.equal(Boolean(a.linkWindow), !outside, 'window ' + from)
    step(outside ? cmd : '')
    assert.ok(!a.link && (a.id !== from || a.time > 0), 'deferred ' + from + ' -> ' + target)
  }
  if (tooLate) late++
  assert.equal(a.rage, 100)
  assert.equal(a.id, a.state === 'attack' ? data.moves[from].follow : 6 + wi)
  for (let t = 0; t < 650 && a.state === 'attack'; t++) step('')
  for (let t = 0; t < 5; t++) step('')
  assert.equal(a.state, 'idle')
  end()
}
for (const wi of [2, 1, 0]) {
  const weapon = weapons[wi].name
  out.push('## ' + weapon, '', '| 当前动作 | 衔接帧 | 输入与落到的动作 |', '|---|---|---|')
  details.push(
    '## ' + weapon,
    '',
    '| 前招 → 后招 | 输入 | ' + scenarios.map(([n, s]) => s + ' ' + n).join(' | ') + ' |',
    '|---|---|---|---|---|---|---|',
  )
  let n = 0,
    both = 0,
    second = 0,
    mid = 0
  const miss = []
  for (const from of poses.filter((id) => owner(id) === wi)) {
    const clip = data.moves[from]
    if (!clip.links.length) continue
    const visited = new Set(),
      options = []
    const [start, end] = clip.chain[0]
    const probe = duel(0, wi)
    probe.a.start('attack', from)
    if (probe.a.groundedAirAttack) {
      probe.a.f = start - clip.start
      assert.ok(!probe.a.linkWindow, 'grounded ' + from)
      probe.a.jumps = 1
      probe.a.jump = 1
    }
    for (const [frame, valid] of [
      [start - 1, false],
      [start, true],
      [end, true],
      [end + 1, false],
    ]) {
      probe.a.f = frame - clip.start
      assert.equal(
        Boolean(probe.a.linkWindow),
        valid,
        'exact NextPose boundary ' + from + ' at ' + frame,
      )
    }
    probe.end()
    for (const target of clip.links) {
      total++
      const seq = keysFor(wi, target)
      assert.notEqual(seq, undefined)
      if (visited.has(seq)) {
        assert.ok(from === 264 && target === 276)
        options.push('WW 另列 276＊')
        continue
      }
      visited.add(seq)
      const cost = costs[entry(target)] || 0
      if (cost) charged++
      const values = scenarios.map(([d, s], i) =>
        trial(wi, from, seq, target, d, s, 0, [0.5, 0, 0.9, 0.75, 0.5][i]),
      )
      reject(wi, from, seq, target)
      playFromNeutral(wi, from, seq, target)
      n++
      const live = values.slice(0, 3)
      if (live.some((v) => v.first && v.second)) both++
      if (live.some((v) => v.second)) second++
      if (values[0].second) mid++
      if (!values[0].unavailable && !values.slice(0, 4).some((v) => v.second)) {
        const pair = from + '→' + target
        miss.push(pair)
        assert.ok(Number.isFinite(values[0].gap), pair)
      }
      details.push(
        '| ' + [from + ' → ' + target, seq || '平攻', ...values.map((v) => v.text)].join(' | ') + ' |',
      )
      options.push((seq || '平攻') + ' ' + target + (cost ? '（' + cost + '怒）' : ''))
      verified++
    }
    out.push(
      '| ' +
        from +
        ' ' +
        names[from] +
        ' | ' +
        clip.chain.map((row) => row.join('–')).join('、') +
        ' | ' +
        options.join('、') +
        ' |',
    )
  }
  out.push('')
  details.push('')
  summary.push('| ' + [weapon, n, mid, second, both, miss.length].join(' | ') + ' |')
  if (miss.length)
    details.push('以上三个对战距离及木桩均未打出后招伤害的组合有 ' + miss.join('、') + '。', '')
  console.log({ weapon, n, mid, second, both, miss: miss.length }, miss.join(' '))
}
assert.equal(total, 474)
assert.equal(verified, 473)
assert.equal(playable + limited.length, verified)
for (let actor = 0; actor < 20; actor++)
  for (const mode of ['对战', '木桩'])
    for (const phase of [0, 0.25, 0.5, 0.92]) {
      const pair = trial(2, 303, 'WW', 304, 36, mode, actor, phase, false)
      assert.deepEqual([pair.first, pair.second], [89, 109])
      const cut = trial(2, 305, '', 297, 36, mode, actor, phase, false)
      if (mode === '木桩' && actor === 0) assert.deepEqual([cut.first, cut.second], [83, 76])
    }
for (const [wi, source, seq, next, amount] of [
  [2, 305, 'ADS', 312, 100],
  [2, 299, 'ADS', 313, 100],
  [1, 281, 'SWW', 294, 100],
  [0, 264, 'ADW', 369, 100],
  [0, 272, '', 264, 0],
  [0, 272, 'A', 269, 0],
  [1, 284, '', 280, 0],
  [2, 301, '', 296, 0],
]) {
  for (const rage of amount ? [amount - 1, amount] : [0]) {
    const { a, step, end } = duel(0, wi)
    a.rage = rage
    step('@' + source)
    while (a.id === source && !a.linkWindow) step('')
    step(press(wi, seq, a.id))
    for (let i = 0; i < 300 && a.id === source; i++) step('')
    if (rage >= amount) {
      assert.equal(a.id, next)
      assert.equal(a.rage, rage - amount)
      for (let i = 0; i < 600 && a.state === 'attack'; i++) {
        step('')
        assert.equal(a.rage, rage - amount)
      }
    } else {
      assert.equal(a.state, 'idle')
      assert.equal(a.rage, rage)
    }
    end()
  }
}
assert.equal(scene.children.length, 0)
details.push('旧版落空的 53 种输入另见[追地复核](追地复核.md)。全程保留对手状态，不额外补怒。', '')
details.splice(
  6,
  0,
  '| 兵器 | 按键组合 | 对战 36 后招扣血 | 三个对战距离至少一次后招扣血 | 三个对战距离至少一次两招都扣血 | 加测木桩后仍未见后招扣血 |',
  '|---|---|---|---|---|---|',
  ...summary,
  '',
)
out.push(
  '## 实际按键与耗怒复测',
  '',
  '另从站立或跳跃起手，按方向和攻击键打到指定前招，自动段自然播放。只在开局给 100 怒，途中不补怒。' +
    playable +
    ' 种能转入目标动作。以下 ' +
    limited.length +
    ' 种还需额外怒气，本轮均按预期拒绝。',
  '',
  limited.join('、') + '。',
  '',
  '＊剑的 264 对 WW 同时列有 275 与 276。网页按文件顺序选择 275，276 可通过 275 之后的 WW 进入。没有原版运行记录可以确认 264 的分支优先级。',
  '',
  '共 ' +
    total +
    ' 条动作关系，对应 ' +
    verified +
    ' 种不同的前招和输入组合，含 ' +
    charged +
    ' 种耗怒衔接。逐条测试提前按键、窗口内按键、重复按键和收招。' +
    late +
    ' 种有窗口结束后的收招帧，另测了晚按，其余直接进入下一段或结束。大刀 303 接 304 与 305 接 297 各用 20 个人物、两种模式、四种输入时机做额外检查。',
  '',
  '共 ' +
    tests +
    ' 场有效衔接测试，逐次核对 ' +
    hits +
    ' 次接触的伤害和怒气。详见[连招伤害实测](连招伤害实测.md)。',
  '',
)
if (process.argv.includes('--report')) {
  fs.writeFileSync('连招表.md', out.join('\n'))
  fs.writeFileSync('连招伤害实测.md', details.join('\n'))
}
console.log({
  total,
  verified,
  charged,
  tests,
  hits,
  late,
  early,
  playable,
  limited: limited.length,
})
