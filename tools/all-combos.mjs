import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import {
  data,
  weapons,
  names,
  formLight,
  listFor,
  skies,
  Directions,
  duel,
  idle,
  scene,
} from './harness.mjs'
import { owner, poses } from './inputs.mjs'

// Independently invert the original ACT groups instead of calling the game's
// chainTarget. Each row represents an attack button, not an injected pose.
const move = data.moves
const roots = new Map(data.groups.flatMap((g) => g.map((id) => [id, g[0]])))
const root = (id) => roots.get(id) ?? id
const label = (id) => (names[id] ?? move[id].combat.sourceName ?? '') + ' ' + id
const style = (w, f) => (w === 6 ? ['持刀', '持枪', '拔刀'][f] : '')
const light = (w, f) => (w === 6 ? formLight[f] : weapons[w].light[0])
const records = [],
  exceptions = [],
  openers = []
const keyOf = (w, id, f) => [w, id, f].join('/')
const stance = (id, f) => ({ 430: 1, 448: 1, 431: 2, 441: 2, 451: 2, 440: 0, 447: 0 })[id] ?? f
for (const [w, weapon] of weapons.entries()) {
  const byState = new Map(),
    todo = []
  function offer(f, route) {
    const id = route.at(-1).id,
      key = keyOf(w, id, f)
    const cost = route.reduce((n, s) => n + s.cost, 0)
    const best = byState.get(key)
    if (best && (best.cost < cost || (best.cost === cost && best.route.length <= route.length))) return
    const row = { w, f, id, route, cost }
    byState.set(key, row)
    todo.push(row)
  }
  function table(f) {
    return new Map(
      [['', light(w, f)], ...listFor(w, f), ...skies[w]].map(([seq, id, , cost = 0]) => [
        id,
        { id, seq, cost, air: skies[w].some((r) => r[1] === id) },
      ]),
    )
  }
  for (const f of w === 6 ? [0, 1, 2] : [0]) {
    for (const key of table(f).values()) {
      const opener = { ...key, start: f }
      openers.push({ w, f, ...opener })
      offer(stance(key.id, f), [opener])
    }
  }
  while (todo.length) {
    const { f, id, route } = todo.shift(),
      clip = move[id],
      keys = table(f)
    if (clip.follow) offer(f, [...route, { id: clip.follow, cost: 0, auto: true }])
    const seen = new Set()
    for (const link of clip.links) {
      const g = root(link),
        key = keys.get(g)
      if (!key || seen.has(g)) continue
      seen.add(g)
      offer(stance(link, f), [...route, { ...key, id: link }])
    }
  }
  for (const id of poses.filter((i) => owner(i) === w && move[i].links.length)) {
    const states = [...byState.values()].filter((s) => s.id === id)
    assert.ok(states.length, 'no route ' + id)
    const seen = new Set()
    for (const target of move[id].links) {
      const g = root(target)
      if (seen.has(g)) {
        exceptions.push({
          w,
          id,
          target,
          why:
            move[id].links.find((n) => root(n) === g) === target ? '重复记录' : '同一输入优先选用 ' + g,
        })
        continue
      }
      seen.add(g)
      const state = states.find((s) => table(s.f).has(g))
      if (!state) {
        assert.ok([412, 413].includes(id), 'missing key ' + id + '->' + target)
        exceptions.push({ w, id, target, why: '指虎跨武器表项' })
        continue
      }
      const next = { ...table(state.f).get(g), id: target }
      records.push({ ...state, next, limited: state.cost + next.cost > data.rules.rageLimit })
    }
  }
}
assert.equal(
  records.length + exceptions.length,
  Object.values(move).reduce((n, m) => n + m.links.length, 0),
)
function command(w, f, prior, air, seq) {
  const input = new Directions()
  let t = 0
  for (const c of seq) {
    input.push(c, t)
    input.release(c)
    t += 70
  }
  return input.take(t, '', w, air, prior, f)
}
const fmtSeq = (s) =>
  s.auto ? '自动' : (s.air ? '空中' : '') + (s.seq || '') + (s.seq ? '+' : '') + '攻'
const resolveLabel = (caseRow) => [caseRow.w, caseRow.f, caseRow.id, caseRow.next?.id].join('/')
const failed = []
function run(row, d, phase, defend, delay = 27) {
  const { w, id, next, limited } = row
  const { a, b, step, end } = duel(0, w, d)
  const description = resolveLabel(row) + ' d=' + d + ' phase=' + phase
  const block = { ...idle, guard: true, aim: Math.PI }
  let frame = 0,
    stage = -1,
    active = false,
    guardAt = null,
    lastHit = null,
    interval = null,
    hitGuard = false
  let rage = 0,
    hp = b.hpUnits,
    first = 0,
    second = 0
  const log = [],
    hits = [],
    responses = []
  const initial = b.p.clone()
  a.rage = 100
  a.guardVariant = 0
  function check(ok, why) {
    if (!ok) throw new Error(description + ' ' + why + ' at ' + frame + ' ' + log.join('→'))
  }
  a.emit = (kind, e) => {
    if (kind !== 'hit') return
    const attack = move[e.attackPose]
    const [lo, hi] = attack.hits[e.window]
    check(e.frame >= lo - 1e-5 && e.frame < hi + 1, 'inactive hit')
    const base = a.weapon.stats.attack + a.bonus(3)
    const damage = Math.max(
      0,
      base +
        Math.trunc(
          Math.fround(
            base * Math.fround(Math.fround(attack.combat.attackPercent * data.rules.percent) - 1),
          ),
        ) -
        b.weapon.stats.defense,
    )
    const amount = e.blocked ? 0 : Math.min(hp, damage)
    hp -= amount
    rage = Math.min(
      100,
      rage + Math.floor(((e.blocked ? damage : amount) * 14) / (e.blocked ? 500 : 100)),
    )
    if (!e.blocked && hp) rage = Math.max(0, Math.min(100, rage + attack.combat.rageDelta))
    check(hp === b.hpUnits && rage === b.rage && amount === e.amount * 10, 'damage/rage')
    if (stage < 0) return
    hits.push([frame, e.attackPose, b.id, amount, e.blocked])
    if (stage === 0) first += amount
    else {
      second += amount
      if (interval === null && lastHit !== null) {
        interval = frame - lastHit
        hitGuard = e.blocked
      }
    }
    if (!e.blocked && stage === 0) {
      active = true
      lastHit = frame
      guardAt = null
    }
  }
  const tick = (cmd = '') => {
    frame++
    const before = a.id
    step(cmd, defend && active ? block : idle, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    if (before !== a.id || (a.time === 0 && a.state === 'attack')) log.push(a.id)
    if (active && guardAt === null && ['guard', 'block'].includes(b.state)) guardAt = frame - lastHit
    if (stage >= 0 && responses.at(-1) !== b.id) responses.push(b.id)
    check(Number.isFinite(a.jump + b.jump + a.tip.x + b.p.y) && frame < 3000, 'trajectory/timeout')
    check(a.damageUnits === 2000 - b.hpUnits, 'HP accounting')
  }
  const send = (key) => {
    const prior = a.state === 'attack' ? a.id : 0
    const { command: cmd, code } = command(w, a.rig.form, prior, a.jumps > 0, key.seq)
    const decoded = command(w, a.rig.form, prior, a.jumps > 0, code).command
    check(cmd === decoded, 'online input ' + cmd + '/' + decoded)
    tick(cmd)
  }
  function advance(key, fraction, denied = false) {
    const from = a.id
    const balance = a.rage
    if (key.auto) {
      while (a.state === 'attack' && a.id === from) tick()
    } else {
      const [lo, hi] = a.clip.chain[0]
      const threshold = lo + Math.floor((hi - lo) * fraction)
      while (a.id === from && a.state === 'attack' && a.clip.start + a.f + 1e-6 < threshold) tick()
      check(a.id === from && a.linkWindow, 'missed window ' + threshold)
      const jump = a.jump
      send(key)
      if (denied) {
        check(
          !a.link && a.rage === balance && (a.id === from || a.id === move[from].follow),
          'insufficient rage accepted',
        )
        return
      }
      check(
        a.link?.target === key.id || (a.time === 0 && a.id === key.id),
        'input ' + fmtSeq(key) + ' rejected for ' + key.id + ' got ' + a.link?.target,
      )
      while (a.link) tick()
      if ([253, 471].includes(from) && key.air)
        check(a.jumps && a.jump > 0 && jump >= 0, 'lost airborne state')
    }
    check(
      a.state === 'attack' && a.id === key.id && a.rage === balance - key.cost,
      'expected ' + key.id + ' rage ' + (balance - key.cost),
    )
  }
  try {
    const route = row.route ?? [row],
      opener = route[0]
    if (opener.start && !row.route) {
      // Standalone timing comparisons start at the selected form. In
      // combo trials below the switch itself is part of the trajectory.
      a.rig.equip(w, opener.start)
      a.start('idle', a.rig.idle)
      a.sync(true)
    } else if (opener.start) {
      send({ seq: opener.start === 1 ? 'A' : 'SS' })
      while (a.state === 'attack') tick()
      check(a.rig.form === opener.start, 'form change')
    }
    if (opener.air) {
      tick('jump')
      for (let n = 1; n < delay; n++) tick()
      check(a.jumps, 'jump failed')
    }
    if (route.length === 1) stage = 0
    send(opener)
    check(a.id === opener.id && a.rage === 100 - opener.cost, 'opener ' + opener.id)
    for (const key of route.slice(1)) {
      advance(key, 0)
      if (key === route.at(-1)) stage = 0
    }
    check(a.id === id, 'source')
    if (next) {
      advance(next, phase, limited)
      if (!limited) stage = 1
    }
    const spent = a.rage
    while (a.state === 'attack') tick()
    check(a.rage === spent, 'attacker gained rage')
    for (
      let n = 0;
      n < 540 &&
      (a.jumps ||
        (!b.free && !b.prone && b.hp > 0) ||
        (defend && active && guardAt === null && b.hp > 0));
      n++
    )
      tick()
    check(!a.jumps && (a.free || !a.hp), 'failed recovery')
    if (defend && active && b.hp > 0) check(guardAt !== null, 'no recovery')
    return {
      first,
      second,
      guardAt,
      interval,
      hitGuard,
      hits,
      responses,
      rage,
      travel: Math.round(10 * b.p.clone().sub(initial).setZ(0).length()) / 10,
    }
  } finally {
    end()
  }
}
function attempt(...args) {
  try {
    return run(...args)
  } catch (err) {
    if (!err.message.startsWith(resolveLabel(args[0]))) throw err
    failed.push(err.message)
    return {}
  }
}
const quick = process.argv.includes('--quick')
const selected = process.argv.find((x) => x.startsWith('--weapon='))?.split('=')[1]
const subset = (xs) => xs.filter((row) => !selected || selected.split(',').includes(String(row.w)))
const summary = []
const cases = []
for (let w = 0; w < weapons.length; w++) {
  const edges = subset(records).filter((r) => r.w === w)
  if (!edges.length) continue
  const before = failed.length
  for (const edge of edges) {
    const base = attempt(edge, 24, 0, false)
    const defense = edge.limited || quick ? null : attempt(edge, 24, 0, true)
    const other =
      edge.limited || quick ? [] : [attempt(edge, 36, 0.5, false), attempt(edge, 54, 0.8, false)]
    cases.push({ edge, base, defense, other })
  }
  const live = cases.filter((x) => x.edge.w === w && !x.edge.limited)
  const matched = live.filter((x) =>
    [x.base, ...x.other].some((r) => r.first > 0 && r.second > 0),
  ).length
  const landed = live.filter((x) => [x.base, ...x.other].some((r) => r.second > 0)).length
  const blocked = live.filter((x) => x.defense?.hitGuard).length
  const stats = [
    weapons[w].name,
    edges.length,
    edges.length - live.length,
    live.length,
    matched,
    landed,
    blocked,
  ]
  console.log(stats.join(' '), 'errors', failed.length - before)
  summary.push(stats)
}
// In continuous play 430 displaces the target before the kick. Retain
// this miss separately from a kick that starts at the specified range.
for (const row of subset(openers).filter((r) => r.w === 6 && r.air && !r.seq && r.f)) {
  const result = attempt({ ...row, route: [row] }, 24, 0, false)
  if (row.f === 1) assert.equal(result.first, 0)
}
const starters = subset(openers).map((row) => {
  const results = [attempt(row, 24, 0, false), attempt(row, 24, 0, true)]
  if (row.air && !row.seq) {
    for (const delay of [6, 20, 31]) results.push(attempt(row, 24, 0, false, delay))
    assert.ok(results[0].first > 0, 'air A did not hit on descent ' + resolveLabel(row))
    console.log('air A', row.w, row.f, row.id, results[0].first / 10, 'HP')
  }
  return { row, results }
})
if (!selected) {
  assert.equal(records.length, 1436)
  assert.equal(records.filter((r) => r.limited).length, 50)
  assert.equal(starters.length, 146)
}
if (process.argv.includes('--report') && !failed.length && !quick && !selected) {
  const lines = [
    '# 9.07 九武器连招与防御测试',
    '',
    '依据本机 Common/character.act 的目标和动作分组、P0.POS 的 NextPose 窗口及 Attack 参数。按键另参考[9.07 出招表](https://www.962.net/gl/31187_2.html)。逐段验证直接转招，循环连招按每条边统计。自动接段跟随实际动画，连招测试中乾坤刀经切换动作进入相应形态，保留切换时的伤害和推挤。',
    '',
    '共 1661 条 ACT 原始记录。指虎左右打虎中有 220 个其他武器或不可由指虎指令选择的表项，另有 3 条重复、2 条共用相同指令。可区分 1436 组，开局 100 怒下可执行 1386 组，另 50 组验证怒气不足会拒绝。',
    '',
    '孟星魂对持长枪的冷燕，双方初始 200 血。对手正常受击、移动、倒地，招式之间不重置位置、姿势、气血或怒气。用每个动作的一条起手路径测试，不穷举无限多的前缀。方向按 WASD 书写，攻指左键或 J。',
    '',
    '每组分别从正面 24、36、54 单位开始，在窗口开始、50%、80% 处输入。空中起手在短跳第 27 个模拟帧后输入。单独给距离 24 的对手从前招首次命中后的下一帧起持续防御。按键成功、造成伤害和对手无法防御分别记录。',
    '',
    '| 武器 | 指令组合 | 怒气不足 | 成功转招 | 至少一次前后都扣血 | 至少一次后招扣血 | 24 距离后招首触被挡 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...summary.map((row) => '| ' + row.join(' | ') + ' |'),
    '| 合计 | ' +
      summary[0]
        .slice(1)
        .map((_, i) => summary.reduce((s, r) => s + r[i + 1], 0))
        .join(' | ') +
      ' |',
    '',
    '后招无伤害包括位移、变式、增益和未碰到目标等情况。被挡列只计前招已命中、后招第一次接触被正常格挡的案例。破防招可在对方已防御时继续扣血。测试结果描述网页在这些条件下的行为，不能据此认定原版每个组合都能或都不能防御。',
    '',
    '## 空中 A',
    '',
    '单招测试从对应形态、距离 24 开始，每列按跳起后不同模拟帧数点击攻击。另测了乾坤刀从持刀切至持枪再跳起，切换动作会将目标推远，该次空踢落空。格内为该招连同自动段的总伤害。另以鼠标和 J 测试所有兵器的短跳、高跳、二段跳及空中多段平攻，共 108 条输入路径。',
    '',
    '| 武器 | 空中平攻 | 6 帧 | 20 帧 | 27 帧 | 31 帧 |',
    '|---|---|---:|---:|---:|---:|',
    ...starters
      .filter((x) => x.row.air && !x.row.seq)
      .map(
        ({ row: r, results: v }) =>
          '| ' +
          [
            weapons[r.w].name + style(r.w, r.f),
            label(r.id),
            ...[2, 3, 0, 4].map((j) => v[j].first / 10),
          ].join(' | ') +
          ' |',
      ),
    '',
    '## 逐招受击',
    '',
    '下表列出所有起手，含切换形态、空中方向攻击、自动段。第一列伤害为距离 24 无防御，后面两列来自受击后持续防御的独立对局。无接触、无硬直或已经死亡时没有转防数据。时间采用每秒 60 个模拟帧。全部方向的硬直见[受击时间](受击时间.md)。',
    '',
    '| 武器 | 输入 | 动作 | 伤害 | 受击后按防御的姿势编号 | 最后受击至防御帧数 |',
    '|---|---|---|---:|---|---:|',
    ...starters.map(
      ({ row: r, results: [u, g] }) =>
        '| ' +
        [
          weapons[r.w].name + style(r.w, r.f),
          fmtSeq(r),
          label(r.id),
          u.first / 10,
          g.responses.join('→'),
          g.guardAt ?? '—',
        ].join(' | ') +
        ' |',
    ),
    '',
    '## 逐组衔接',
    '',
    '三组伤害按前招与后招分别列出，后招包含自动段。转防对局的间隔从前招最后一次未被挡的命中算到后招第一次接触，单位为帧。未发生有效前招命中、没有接触、或未转防的部分用横线表示。',
    '',
  ]
  for (const [wi, w] of weapons.entries()) {
    lines.push(
      '### ' + w.name,
      '',
      '| 前招 → 后招 | 全部输入顺序 | 24 | 36 | 54 | 首触间隔 | 转防情况 | 防御对局后招伤害 |',
      '|---|---|---|---|---|---:|---|---:|',
    )
    for (const { edge: r, base, defense: g, other } of cases.filter((x) => x.edge.w === wi)) {
      const row = [
        label(r.id) + ' → ' + label(r.next.id),
        style(wi, r.route[0].start) + [...r.route, r.next].map(fmtSeq).join(' → '),
      ]
      if (r.limited) row.push('怒气不足', '—', '—', '—', '—', '—')
      else
        row.push(
          ...[base, ...other].map((v) => v.first / 10 + ' → ' + v.second / 10),
          g.interval ?? '—',
          !g.first
            ? '前招未扣血'
            : g.interval === null
              ? '后招未接触'
              : g.hitGuard
                ? '被挡'
                : g.guardAt !== null && g.guardAt <= g.interval
                  ? '已防御后命中'
                  : '转防前命中',
          g.second / 10,
        )
      lines.push('| ' + row.join(' | ') + ' |')
    }
    lines.push('')
  }
  lines.push(
    '### 共用输入或重复项',
    '',
    ...exceptions
      .filter((x) => ![412, 413].includes(x.id))
      .map((x) => '- ' + x.id + ' → ' + x.target + '　' + x.why),
    '',
  )
  writeFileSync('九武器连招验证.md', lines.join('\n'))
}
assert.equal(scene.children.length, 0)
if (failed.length) {
  console.log(failed.slice(0, 16).join('\n'))
  console.log(
    'errors by source',
    [...new Set(failed.map((e) => e.split('/')[2]))].join(','),
    failed.length,
  )
  process.exitCode = 1
}
