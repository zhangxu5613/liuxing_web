import assert from 'node:assert/strict'
import {
  data,
  weapons,
  names,
  formLight,
  listFor,
  skies,
  Directions,
  PracticeGuard,
  duel,
  idle,
  edition,
  V,
} from './harness.mjs'
import { airInputTick, owner, poses } from './inputs.mjs'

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
    if (best && (best.cost < cost || (best.cost === cost && best.route.length <= route.length)))
      return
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
            move[id].links.find((n) => root(n) === g) === target
              ? '重复记录'
              : '同一输入优先选用 ' + g,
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
// On the descent, sword and knuckle openers land before their exit.
// Test their links on the rise. Keep frame 27 for single-hit measurements.
export function jumpDelay(row) {
  return airInputTick(row.route?.[0]?.id ?? row.id, row.next)
}
function run(row, d, phase, defend, delay = jumpDelay(row), approach = false, trace = false, take = null) {
  const { w, id, next, limited } = row
  const { a, b, step, end } = duel(0, w, d)
  // The same-weapon VM trials started with no reserve for the knuckles.
  // tools/gear.mjs covers draws into the other eight weapon tables.
  if (w === 7) a.spare = -1
  const description = resolveLabel(row) + ' d=' + d + ' phase=' + phase
  const npc = take?.practiceGuard && defend ? new PracticeGuard() : null
  const defenderAim = take ? (take.spawn[4] * Math.PI) / 180 : Math.PI
  if (take) {
    const [ax, ay, bx, by] = take.spawn
    a.reset(ax, ay, Math.atan2(bx - ax, by - ay))
    b.reset(bx, by, defenderAim)
    a.sync(true)
    b.sync(true)
  }
  const block = { ...idle, guard: true, aim: defenderAim }
  let started,
    recovery = 0
  const prefixTicks = []
  const runIn = { move: new V(0, -1, 0), aim: Math.PI, moveYaw: Math.PI }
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
  let sourceFrame, changeFrame, firstActive, sourceBlend, nextBlend
  const log = [],
    hits = [],
    responses = []
  const initial = b.p.clone()
  // Record live positions only. No change to either fighter or the input.
  const samples = []
  // VM comparisons also need the trajectory between contacts, including
  // failed attacks and recovery on a frame where neither fighter hits.
  const timeline = trace === 'vm' ? [] : undefined
  const position = () =>
    [a.p.x, a.p.y, b.p.x, b.p.y, a.jump, b.jump].map((n) => Math.round(n * 100) / 100)
  let atChange, atInput, atActive
  let launching = -1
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
    // A new pose can already be live in the same step that releases
    // the old pose. Classify by the actual pose change, including self-links.
    const part = launching >= 0 && a.time === 0 ? launching : stage
    if (part < 0) return
    if (trace) samples.push([part, frame, ...position()])
    hits.push([frame, e.attackPose, b.id, amount, e.blocked])
    if (part === 0) first += amount
    else {
      second += amount
      if (interval === null && lastHit !== null) {
        interval = frame - lastHit
        hitGuard = e.blocked
      }
    }
    if (!e.blocked && part === 0) {
      npc?.hit(b.id)
      active = true
      lastHit = frame
      guardAt = null
    }
  }
  // Diagnostic control only. Stop sending the guard input after a
  // successful parry. The fighter must still finish its block animation.
  let releasedGuard = false
  const tick = (cmd = '') => {
    frame++
    const before = a.id
    let response =
      approach && !active && b.p.y - a.p.y > 7
        ? runIn
        : defend === 'rise'
          ? active && b.prone
            ? { ...idle, command: 'light' }
            : idle
          : defend && active
            ? block
            : idle
    if (npc && !npc.tick(b) && response === block) response = idle
    // Reproduce an observed roll / rise with ordinary inputs. Do not move
    // the receiver or force the simulated state if the timing differs.
    if (take && started != null) {
      // A prefix hit can trigger a guard before either measured attack
      // makes contact. Replay an observed input edge, never the guard pose.
      if (defend && take.prefixGuardTick != null && sourceFrame != null &&
          frame - sourceFrame >= take.prefixGuardTick) response = block
      if (take.observeGuard && response === block && frame - sourceFrame < take.guardTick) {
        response = idle
      }
      if (take.releaseAfterParry && b.state === 'block') releasedGuard = true
      if (releasedGuard && response === block) response = idle
      const entry = take.recovery[recovery]
      // A supplementary control can reproduce the recorded wake-up
      // choice: holding guard on the floor would automatically stand up.
      // Keep the ordinary guard input everywhere else.
      if (entry && take.waitForRise === recovery && b.prone && response === block) response = idle
      if (entry && frame - started >= Math.round(entry[0] * 0.06)) {
        if (b.prone) {
          const [, pose, yaw] = entry
          const aim = (yaw * Math.PI) / 180
          const bearing = aim + [0, 0.5, -0.5, 1][pose - 176] * Math.PI
          response =
            pose < 176
              ? { ...idle, command: 'light' }
              : { move: new V(Math.sin(bearing), Math.cos(bearing), 0), aim }
        }
        if (!b.prone || frame - started > Math.round(entry[0] * 0.06) + 6) recovery++
      }
    }
    // A negative initial distance denotes a rear target. Start unlocked,
    // then lock on for the follow-up. Only the ordinary aim input changes.
    const openRear = d < 0 && started == null
    if (d < 0) a.locked = !openRear
    // The native yaw uses -Y as zero. A direct rush can start just
    // off-axis. Supply its recorded aim only on the opener and let the
    // engine resolve all subsequent heading changes and collisions.
    const heading =
      take?.facing && !started && row.id === 556 && row.route?.length === 1
        ? Math.PI - (take.facing[0] * Math.PI) / 180
        : Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y)
    step(cmd, response, false, openRear ? 0 : heading)
    if (timeline)
      timeline.push([frame, a.id, b.id, ...position(), b.hpUnits, b.rage, a.rage, a.face, b.face])
    if (before !== a.id || (a.time === 0 && a.state === 'attack')) log.push(a.id)
    if (
      (stage === 1 || (stage === 0 && a.id === next?.id && a.time === 0)) &&
      firstActive == null &&
      !a.enteringAction &&
      a.clip.hits.some(
        ([lo, hi]) => a.f + a.clip.start >= lo - 1e-6 && a.f + a.clip.start < hi + 1 - 1e-6,
      )
    ) {
      firstActive = frame
      if (trace) atActive = position()
    }
    if (active && guardAt === null && ['guard', 'block'].includes(b.state))
      guardAt = frame - lastHit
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
      const threshold = lo + Math.floor((hi - lo) * (fraction.tick == null ? fraction : 0))
      while (
        a.id === from &&
        a.state === 'attack' &&
        (a.enteringAction ||
          a.clip.start + a.branchKey + 1e-6 < threshold ||
          (fraction.tick != null && frame - sourceFrame < fraction.tick) ||
          (fraction.prefix != null &&
            frame - sourceFrame < fraction.prefix &&
            a.clip.start + a.f < hi - 1 &&
            a.time + 1 / 30 < a.span))
      )
        tick()
      check(a.id === from && a.linkWindow, 'missed window ' + threshold)
      const jump = a.jump
      if (trace && key === next) atInput = frame - sourceFrame
      else if (take) prefixTicks.push(frame - sourceFrame)
      const charged = edition === '9.07' && from === 567 && [325, 566].includes(key.id)
      const early = charged && a.time <= 13 / 60 + 1e-8
      send(key)
      if (denied) {
        if (charged) {
          while (a.link) tick()
          check(a.id === (early ? key.id : 315) && a.rage === 0, 'hammer follow-up')
          return
        }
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
    started = frame
    check(a.id === opener.id && a.rage === 100 - opener.cost, 'opener ' + opener.id)
    for (const [i, key] of route.slice(1).entries()) {
      launching = key === route.at(-1) ? 0 : -1
      sourceFrame = frame
      // Time each prefix click from the actual start of its preceding pose.
      // POS controls transition and auto-follow as in the interactive game.
      const prior = take?.commands[i]
      const click = take?.commands[i + 1]?.[1]
      const prefix = prior && click != null ? Math.round((click - prior[2]) * 0.06) : null
      advance(key, prefix == null ? 0 : { prefix })
      if (key === route.at(-1)) stage = 0
      launching = -1
    }
    check(a.id === id, 'source')
    sourceFrame = frame
    sourceBlend = a.blendSeconds
    if (phase === 'scan') {
      // One uninterrupted take. Press only *outside* the POS interval.
      // A press queued for later, including an immediate self-link, fails.
      const [lo, hi] = a.clip.chain[0]
      const window = { early: 0, late: 0, first: null, last: null }
      const balance = a.rage
      while (a.state === 'attack' && a.id === id) {
        const f = Math.floor(a.clip.start + a.branchKey + 1e-6)
        const valid =
          !a.groundedAirAttack &&
          f >= lo &&
          f <= hi &&
          a.time + 1e-8 < a.span &&
          (a.clip.intro || a.time + 1e-8 >= sourceBlend)
        check(Boolean(a.linkWindow) === Boolean(valid), 'input window')
        if (valid) {
          window.first ??= frame - sourceFrame
          window.last = frame - sourceFrame
          tick()
        } else {
          if (window.first == null) window.early++
          else window.late++
          send(next)
        }
        check(
          !a.link &&
            a.rage === balance &&
            (a.state !== 'attack' || (a.id === id && a.time > 0) || a.id === move[id].follow),
          'queued an invalid attack',
        )
      }
      check(window.first != null, 'empty input window')
      return window
    }
    if (next) {
      launching = limited ? -1 : 1
      advance(next, phase, limited)
      launching = -1
      if (trace) atChange = position()
      changeFrame = frame
      nextBlend = a.blendSeconds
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
        (defend === true && active && guardAt === null && b.hp > 0));
      n++
    )
      tick()
    check(!a.jumps && (a.free || !a.hp), 'failed recovery')
    if (defend === true && active && b.hp > 0) check(guardAt !== null, 'no recovery')
    return {
      first,
      second,
      sourceFrame,
      changeFrame,
      firstActive,
      sourceBlend,
      nextBlend,
      guardAt,
      interval,
      hitGuard,
      hits,
      responses,
      rage,
      ...(trace ? { samples, atInput, atChange, atActive } : {}),
      ...(timeline ? { timeline, prefixTicks } : {}),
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

export { records, exceptions, openers, label, style, fmtSeq, run, attempt, failed, resolveLabel }
