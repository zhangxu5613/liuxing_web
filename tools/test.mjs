import { owner } from './inputs.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {
  weapons,
  edition,
  names,
  costs,
  settleHit,
  books,
  Directions,
  data,
  Fighter,
  effects,
  endingDuration,
  tickEnding,
  separate,
  V,
  floor,
  scene,
  idle,
  duel,
  entry,
} from './harness.mjs'
assert.equal(data.people.filter(p => !p.costume).length, 20)
assert.equal(data.people.length, data.names.length)
assert.equal(data.waypoints.length, 17)
assert.ok(data.waypoints.every(([x, y]) => Number.isFinite(floor(x, y))))
for (let w = 0; w < 3; w++) {
  for (const cmd of ['light', 'heavy', 'thrust', 'ult', 'chain', 'guard', 'far']) {
    const result = []
    for (let i = 0; i < 20; i++) {
      const { a, b, step, end } = duel(i, w, cmd === 'far' ? 150 : 36)
      a.rage = 100
      for (let t = 0; t < 160; t++) {
        step(
          cmd === 'chain' && t < 85
            ? 'light'
            : !t
              ? ['chain', 'guard', 'far'].includes(cmd)
                ? 'light'
                : cmd
              : '',
          cmd === 'guard' ? { ...idle, guard: true } : idle,
        )
        assert.ok(Number.isFinite(a.tip.length()) && Number.isFinite(b.tip.length()))
      }
      result.push(a.damage)
      end()
    }
    console.log(w, cmd, Math.min(...result), Math.max(...result))
    if (cmd === 'far' || cmd === 'guard') assert.equal(Math.max(...result), 0)
    else assert.ok(Math.min(...result) > 0)
  }
}
let seed = 128
Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
for (let w = 0; w < 3; w++) {
  const { a, b, step, end } = duel(0, 0, 95)
  b.wi = w
  b.rig.equip(w)
  for (let k = 0; k < 120 * 60 && a.hp > 0; k++) step(a.prone ? 'light' : '', b.ai(a, 2), false)
  console.log('AI', w, 'vs target that only gets up', a.hp)
  assert.equal(a.hp, 0)
  end()
}
assert.equal(scene.children.length, 0)
for (const [wi, book] of books.entries())
  for (const [seq, pose, label, cost] of book) {
    const dir = new Directions()
    let time = 0
    for (const c of seq) dir.push(c, (time += 160))
    const { command } = dir.take(time + 110, '', wi, false, 0)
    assert.equal(command, '@' + pose)
    const { a, b, step, end } = duel(0, wi)
    a.rage = 100
    step(command)
    assert.equal(a.id, pose)
    if (cost) assert.equal(a.rage, 100 - cost)
    const ids = new Set()
    for (let t = 0; t < (pose === 325 || pose === 244 ? 740 : 600); t++) {
      step('')
      ids.add(a.id)
    }
    console.log(wi, seq, label, Array.from(ids).join('/'), a.damage)
    // Back cuts in 9.07 move away from a frontal target. Check both sides
    // at the same range so a missing contact sensor cannot pass the test.
    if ([267, 343, 419].includes(pose)) {
      assert.equal(a.damage, 0, label + ' front')
      const rear = duel(0, wi, -36)
      rear.step(command)
      for (let t = 0; t < 240; t++) rear.step('')
      assert.ok(rear.a.damage > 0, label + ' rear')
      rear.end()
    } else if (wi < 3) assert.ok(a.damage > 0, label)
    if (pose === 468) assert.equal(a.hp, 0)
    else assert.equal(a.state, 'idle', label)
    end()
  }
let dir = new Directions()
dir.push('S', 0)
dir.push('W', 510)
assert.equal(dir.take(520, '', 0, false, 0).command, '@266')
assert.equal(dir.take(1000, '', 0, false, 0).command, 'light')
assert.equal(dir.take(1200, 'A', 0, false, 0).command, '@269')
for (const [w, cmd, follow] of [
  [0, 267, 268],
  [0, 272, 273],
  [0, 275, 276],
  [2, 303, 304],
  [2, 306, 307],
]) {
  const { a, step, end } = duel(0, w)
  step('@' + cmd)
  while (!a.linkWindow && a.id === cmd) step('')
  const motion = books[w].find((row) => row[1] === cmd)[0]
  let t = 0
  for (const c of motion) dir.push(c, (t += 80))
  step(dir.take(t, '', w, false, a.id).command)
  let seen = false
  for (let k = 0; k < 135; k++) {
    step('')
    if (a.id === follow) seen = true
  }
  assert.ok(seen)
  end()
}
console.log('Direction and chaining checks passed')

for (const [wi, book] of books.entries()) {
  for (const [, id, , cost] of book) {
    if (!cost) continue
    const { a, step, end } = duel(0, wi)
    step('@' + id)
    assert.notEqual(a.state, 'attack')
    end()
  }
}
{
  const { a, b, step, end } = duel(0, 0)
  step('jump')
  const initialJumpSpeed = a.vz
  step('jump')
  assert.equal(a.jumps, 1)
  assert.ok(a.vz < initialJumpSpeed)
  for (let t = 0; t < 90; t++) step('')
  assert.equal(a.jump, 0)
  step('cycle')
  assert.equal(a.wi, 0)
  for (let t = 0; t < 20; t++) step('')
  step('dodge')
  assert.equal(a.state, 'dodge')
  for (let t = 0; t < 50; t++) step('')
  assert.ok(a.p.distanceTo(b.p) > 70)
  end()
}
console.log('Rage, movement and gear checks passed')
// Exercise the same two animation phases in practice, combat and AI control.
for (const [cmd, fixed, npc] of [
  ['@293', true, false],
  ['ult', false, false],
  ['ult', false, true],
]) {
  const { a, b, step, end } = duel(0, npc ? 2 : 1)
  assert.equal(a.hp, 200)
  assert.equal(b.hp, 200)
  const [caster, victim] = npc ? [b, a] : [a, b]
  caster.rage = 100
  if (npc) step('', b.ai(a, 2), false)
  else step(cmd, idle, fixed)
  assert.equal(caster.id, 293)
  assert.equal(caster.spear.root.visible, true)
  assert.equal(caster.spear.wake.visible, false)
  assert.equal(caster.spear.burst.visible, false)
  const advance = () => {
    step('', idle, fixed)
    assert.equal(caster.rage, 0)
    assert.equal(caster.damageUnits, 2000 - victim.hpUnits)
  }
  for (let i = 0; i < 210 && caster.id === 293; i++) advance()
  assert.equal(caster.id, 294)
  assert.equal(caster.strikes, 1)
  assert.equal(caster.damageUnits, 37)
  assert.equal(victim.rage, 0)
  assert.equal(caster.spear.burst.visible, false)
  const spinDamage = caster.damage
  for (let k = 0; k < 17; k++) advance()
  assert.equal(caster.spear.beamLength, 0)
  assert.equal(caster.damage, spinDamage)
  advance()
  assert.equal(caster.spear.burst.visible, true)
  assert.equal(caster.spear.wake.visible, true)
  assert.ok(caster.spear.beamLength >= 200)
  assert.equal(caster.damageUnits, 154)
  assert.equal(victim.state, 'launch')
  assert.equal(victim.rage, 16)
  assert.equal(victim.id, 103)
  assert.equal(victim.reactionScale, 2)
  // P07 6790, 6796, 6802, 6808. Recheck the live shock, then
  // measure the full uninterrupted 103 track from the last contact.
  for (let k = 1; k <= 36; k++) {
    advance()
    const extra = Math.floor(k / 12)
    assert.equal(caster.damageUnits, 154 + extra * 117)
    assert.equal(victim.rage, 16 * (extra + 1))
  }
  const start = victim.p.clone()
  for (let k = 0; k < 42; k++) advance()
  const moved = Math.hypot(victim.p.x - start.x, victim.p.y - start.y)
  assert.ok(Math.abs(moved - 136.944) < 0.005, String(moved))
  assert.equal(caster.spear.shock.visible, false)
  assert.equal(caster.spear.wake.visible, true)
  assert.equal(caster.damageUnits, 505)
  assert.ok(caster.clip.start + caster.f >= 3487)
  for (let k = 0; k < 55; k++) advance()
  assert.equal(caster.spear.root.visible, false)
  assert.equal(caster.state, 'idle')
  if (!npc) {
    step('ult', idle, fixed)
    assert.equal(caster.state, 'idle')
    assert.equal(caster.rage, 0)
  }
  console.log(
    npc ? 'AI' : fixed ? 'Practice' : 'Player',
    caster.strikes,
    'hits,',
    caster.damage,
    'damage, rage',
    caster.rage,
  )
  end()
  assert.equal(scene.children.length, 0)
}
for (const [x, y, expected] of [
  [0, 230, 46.8],
  [100, 210, 0],
]) {
  const { a, b, step, end } = duel(0, 1)
  b.reset(x, y, Math.PI)
  a.locked = false
  a.rage = 100
  let farthest = 0
  for (let i = 0; i < 350; i++) {
    step(i ? '' : 'ult', idle, false)
    farthest = Math.max(farthest, a.p.y)
  }
  assert.ok(farthest > 95 && farthest - a.p.y > 25)
  assert.equal(a.damage, expected)
  assert.equal(a.rage, 0)
  end()
}
// The first real hit interrupts the rival's ultimate, including the automatic follow.
{
  const { a, b, step, end } = duel(0, 1)
  a.rage = b.rage = 100
  step('ult', { ...idle, command: 'ult', aim: Math.PI }, false)
  for (let i = 0; i < 350; i++) {
    step('', idle, false)
    assert.equal(a.rage, 0)
    if (b.hp < 200) assert.ok(!b.castingUltimate && !b.spear.root.visible)
  }
  assert.ok(a.hp === 200 && b.hp < 200 && b.rage > 0)
  end()
}
assert.equal(scene.children.length, 0)
console.log('Spear timing, damage, launch, aim, rage and cleanup passed')

// Exact lethal damage during spin and lethal damage on the final thrust.
// No queued follow-ups or new hits while the result overlay is pending.
for (const hp of [3.7, 10]) {
  const { a, b, step, end } = duel(0, 2)
  a.hp = hp
  b.rage = 100
  for (let k = 0; k < 340 && a.hp; k++) step('', k === 0 ? b.ai(a, 2) : idle, false)
  assert.equal(a.state, 'launch')
  assert.equal(b.id, hp === 3.7 ? 293 : 294)
  b.link = { target: 303, end: 0 }
  let sawWake = false
  for (let remaining = endingDuration(a, b); remaining > 0; remaining -= 1 / 60) {
    tickEnding(a, b)
    sawWake ||= b.id === 294 && b.f >= 40 && b.spear.wake.visible
    assert.equal(b.rage, 0)
    assert.equal(b.damage, hp)
  }
  assert.ok(sawWake)
  assert.equal(a.state, 'dead')
  assert.equal(b.state, 'idle')
  assert.equal(b.spear.root.visible, false)
  end()
}
assert.equal(scene.children.length, 0)
console.log('Lethal spin and lethal thrust finished recovery before results')

// Meter settlement is per victim. Raw HP is measured in tenths of a point.
assert.deepEqual(
  data.weapons.map((w) => [w.stats.attack, w.stats.defense]),
  [
    [110, 15],
    [115, 15],
    [130, 15],
    [85, 15],
    [90, 15],
    [140, 15],
    [112, 15],
    [87, 15],
    [100, 15],
  ],
)
// 9.07 rec1164-000 705.908s, rec20-000 117.530s and P08 slam.
assert.equal(settleHit(115, 15, data.moves[291].combat, 1632, 0, false).lost, 122)
assert.equal(settleHit(110, 15, data.moves[560].combat, 366, 0, false).lost, 127)
assert.equal(settleHit(130, 15, data.moves[331].combat, 2000, 0, false).lost, 245)
assert.deepEqual(settleHit(115, 15, data.moves[293].combat, 2000, 99, false), {
  lost: 37,
  rage: 95,
})
assert.deepEqual(settleHit(115, 15, data.moves[294].combat, 10, 0, false), { lost: 10, rage: 1 })
assert.deepEqual(settleHit(130, 15, data.moves[310].combat, 2000, 8, false), { lost: 0, rage: 0 })
for (const [w, damage, gain, blockedGain] of [
  [0, 24, 3, 0],
  [1, 37, 5, 1],
  [2, 44, 6, 1],
]) {
  for (const outcome of ['land', 'miss', 'block']) {
    const { a, b, step, end } = duel(0, w, outcome === 'miss' ? 160 : 36)
    const guard = outcome === 'block'
    a.rage = 17
    b.rage = 7
    for (let n = 0; n < 80; n++) {
      step(n ? '' : 'light', { ...idle, guard }, false)
      assert.equal(a.rage, 17)
    }
    assert.equal(b.hpUnits, 2000 - (outcome === 'land' ? damage : 0))
    assert.equal(b.rage, 7 + (guard ? blockedGain : outcome === 'miss' ? 0 : gain))
    end()
  }
}
console.log('Meter gain only on the receiving side, including block, miss, caps and item effects')

// Guarded strike moves the defender according to their weapon's actual AMB track.
// Also hold forward against the blow to ensure ordinary movement cannot erase it.
for (const defender of [0, 1, 2]) {
  for (const [cmd, scale] of [
    ['light', 5],
    ['heavy', 8],
  ]) {
    const { a, b, step, end } = duel(0, 1)
    b.wi = defender
    b.rig.equip(defender)
    const start = b.p.clone()
    let pose = 0,
      held = false
    const audio = []
    a.emit = (type, x) => {
      if (type === 'sound') audio.push(x)
    }
    for (let n = 0; n < 72; n++) {
      step(
        n ? '' : cmd,
        {
          guard: true,
          move: b.state === 'block' && b.time + 1 / 60 < b.span ? new V(0, -1, 0) : new V(),
        },
        false,
      )
      if (b.state === 'block') {
        pose = b.id
        assert.equal(b.reactionScale, scale)
        assert.ok(b.p.y >= start.y)
      } else if (pose) {
        assert.equal(b.state, 'guard')
        held = true
      }
    }
    assert.ok(held && b.weapon.guard.poses.slice(0, 4).includes(pose))
    assert.ok(audio.some((k) => /^w07grd0[123]$/.test(k) && data.sounds[k]))
    const frames = data.moves[pose].frames
    const distance = (frames.at(-2) - frames[138 + (pose === 60 ? 140 : 0)]) * scale
    assert.ok(distance > 18 && Math.abs(b.p.y - start.y - distance) < 0.01)
    assert.equal(a.damage, 0)
    assert.equal(b.hp, 200)
    assert.equal(a.rage, 0)
    step('', idle, false)
    assert.equal(b.state, 'idle')
    console.log('Block', defender, cmd, 'pose', pose, 'moved', distance.toFixed(2))
    end()
  }
}
{
  const { a, b, step, end } = duel(0, 2)
  for (let n = 0; n < 90; n++) step(n ? '' : 'heavy', { ...idle, guard: true }, false)
  assert.equal(a.damage, 8.9) // 303 is marked as piercing.
  assert.equal(a.rage, 0)
  assert.equal(b.rage, 12)
  end()
}
// Both player and AI as Leng Yan. Charge from taking hits, keep casting cost
// paid through the automatic follow, prevent a second cast with an empty bar.
for (const npc of [false, true]) {
  const { a, b, step, end } = duel(npc ? 0 : 1, 1)
  const [caster, opponent] = npc ? [b, a] : [a, b]
  assert.equal(caster.name, '冷燕')
  caster.rage = 95
  step(npc ? 'light' : '', npc ? idle : { ...idle, command: 'light', aim: Math.PI }, false)
  for (let n = 0; n < 70; n++) step('', idle, false)
  assert.equal(caster.rage, 100)
  assert.equal(opponent.rage, 0)
  a.reset(0, 0, 0)
  b.reset(0, 36, Math.PI)
  caster.rage = 100
  step(npc ? '' : '@293', npc ? b.ai(a, 2) : idle, false)
  assert.equal(caster.id, 293)
  assert.equal(caster.rage, 0)
  let sawFinal = false
  for (let n = 0; n < 390; n++) {
    step(!npc && n === 160 ? 'ult' : '', npc ? b.ai(a, 2) : idle, false)
    if (caster.id === 294) sawFinal = true
    assert.equal(caster.rage, 0)
  }
  assert.ok(sawFinal && !caster.castingUltimate)
  assert.equal(opponent.rage >= 16, true)
  end()
}
console.log('Leng Yan player and AI, cast and recovery at zero rage')
{
  const { a, b, step, end } = duel(1, 1)
  a.reset(0, -330, 0)
  b.reset(0, 330, Math.PI)
  assert.ok(Number.isFinite(a.p.z + b.p.z))
  a.rage = 100
  let atImpact = 0
  for (let n = 0; n < 350; n++) {
    step(n ? '' : 'ult', idle, false)
    if (b.state === 'launch' && !b.f) atImpact = a.p.distanceTo(b.p)
  }
  assert.ok(atImpact > 550)
  assert.equal(a.strikes, 2)
  assert.equal(a.damageUnits, 234)
  // The short shock is gone at this range. The long wave still overlaps
  // twice. The stage edge stops the second launch.
  assert.ok(Math.abs(b.p.y - 330 - 173.3) < 0.02)
  console.log(
    'Long-range strike from 660, range on impact',
    atImpact.toFixed(2),
    'knockback',
    (b.p.y - 330).toFixed(2),
  )
  const fx = a.spear
  const update = (t) => fx.update(294, t, new V(), 0, new V())
  update(0.35)
  assert.equal(fx.beamLength, 900)
  assert.ok(fx.contains(new V(0, 860, 20), 1))
  assert.ok(!fx.contains(new V(14, 860, 20), 1))
  assert.ok(fx.contains(new V(14, 100, 20), 1))
  assert.ok(!fx.contains(new V(0, 1010, 20), 1))
  update(0.57)
  assert.ok(fx.contains(new V(0, 1010, 20), 1))
  update(1.04)
  assert.ok(!fx.contains(new V(0, 60, 20), 1))
  end()
}
assert.equal(scene.children.length, 0)
console.log('Independent long and short shock tracks passed')

// The whirlwind is one long attack window, followed by a separate slam.
// Judge each sweep from the live pose. No total hit count is fixed in combat.
assert.deepEqual(
  data.weapons.map((w) => w.box.name),
  ['lsat', 'hgat', 'hbat', 'Rlnat', 'ldat', 'hmat', 'atBox', 'RatBox', 'AtBox'],
)
assert.deepEqual(data.moves[374].hits[0].slice(0, 2), [6797, 6830])
assert.deepEqual(data.moves[375].hits[0].slice(0, 2), [6842, 6845])
function whirlwind(actor, distance, training, guard = false, leave = false) {
  const { a, b, step, end } = duel(actor, 2, distance)
  const inputs = new Directions()
  inputs.push('A', 10)
  inputs.push('D', 100)
  const { command } = inputs.take(150, '', 2, false, 0)
  assert.equal(command, '@374')
  let tick = 0
  const contacts = []
  a.emit = (event, x) => {
    if (event === 'hit') contacts.push({ tick, id: a.id, amount: x.amount, blocked: x.blocked })
  }
  for (; tick < 260; tick++) {
    step(
      tick ? '' : command,
      { ...idle, guard, aim: Math.atan2(a.p.x - b.p.x, a.p.y - b.p.y) },
      training,
    )
    if (leave && contacts.length === 1 && b.p.y < 120) b.reset(0, 180, Math.PI)
    assert.equal(a.rage, 0)
    assert.ok(Number.isFinite(b.p.x + a.p.x))
  }
  for (const [n, h] of contacts.entries()) {
    const prev = contacts[n - 1]
    if (prev) assert.ok(h.tick > prev.tick)
    assert.equal(h.amount, h.blocked ? 0 : h.id === 374 ? 3.7 : 5)
    assert.equal(h.blocked, guard && h.id === 374)
  }
  const result = {
    spins: contacts.filter((h) => h.id === 374).length,
    slams: contacts.filter((h) => h.id === 375).length,
    damage: a.damage,
    rage: b.rage,
  }
  end()
  return result
}
for (const training of [true, false]) {
  for (let i = 0; i < 20; i++) {
    const r = whirlwind(i, 36, training)
    // At 36 a live reaction can carry the opponent out of the next arc.
    // At 32 all 20 skinned targets are still within the return sweep.
    assert.ok(
      r.spins >= (training ? 2 : 1) && r.slams === 1,
      'whirlwind ' + i + ' ' + JSON.stringify(r),
    )
    const close = whirlwind(i, 32, training)
    assert.ok(
      close.spins >= 2 && close.slams === 1,
      'close whirlwind ' + i + ' ' + JSON.stringify(close),
    )
    assert.equal(r.damage, (r.spins * 37 + 50 * r.slams) / 10)
    assert.equal(r.rage, 5 * r.spins + 7 * r.slams)
  }
}
assert.equal(whirlwind(0, 36, false, false, true).spins, 1)
assert.equal(whirlwind(0, 160, false).damage, 0)
assert.ok(whirlwind(0, 36, true, true).spins >= 1)
assert.equal(scene.children.length, 0)
console.log(
  'Whirlwind 374/375 passed for 20 characters in practice and combat, guard, escape and miss',
)

// A held key cannot pair with itself. A release, a second matching press
// and no intervening direction are all required, separately from move strings.
{
  const inputs = new Directions()
  inputs.push('S', 0)
  assert.equal(inputs.takeStep(), 'S')
  assert.equal(inputs.takeStep(), '')
  inputs.push('S', 50)
  assert.equal(inputs.takeHop(), '')
  inputs.release('S')
  inputs.push('S', 301)
  assert.equal(inputs.takeHop(), '')
  inputs.release('S')
  inputs.push('S', 500)
  inputs.release('S')
  assert.equal(inputs.takeHop(), 'S')
  assert.equal(inputs.takeHop(), '')
  inputs.push('S', 710)
  assert.equal(inputs.takeHop(), '')
  inputs.release('S')
  inputs.push('A', 820)
  inputs.release('A')
  inputs.push('S', 900)
  assert.equal(inputs.takeHop(), '')
  inputs.release('S')
  inputs.push('S', 1050)
  inputs.clear()
  assert.equal(inputs.takeHop(), '')
  inputs.push('S', 1300)
  inputs.release('S')
  inputs.push('S', 1400)
  assert.equal(inputs.takeHop(false), '')
  assert.equal(inputs.takeHop(), '')
}
const steps = [new V(0, 1, 0), new V(1, 0, 0), new V(-1, 0, 0), new V(0, -1, 0)]
for (let actor = 0; actor < 20; actor++) {
  const { a, b, end } = duel(actor, actor % 3, 180)
  for (const [index, move] of steps.entries()) {
    a.reset(0, 0, 0)
    const feet = []
    for (let t = 0; t < 120; t++) {
      a.tick({ move, aim: 0 }, b)
      a.sync()
      assert.equal(a.state, index === 0 ? 'run' : 'move')
      assert.equal(a.id, index === 0 ? 144 : 140 + index)
      if (index === 0) {
        assert.equal(a.clip.start + a.f, t < 10 ? 318 + t / 2 : 323 + ((t - 10) % 32) / 2)
        if (t === 0) assert.ok(a.p.y > 0 && a.p.y < 0.3)
        if (t === 9) assert.ok(Math.abs(a.p.y - 13.52) < 0.01)
        if (t === 59) assert.ok(Math.abs(a.p.y - 142.137) < 0.01)
      }
      assert.equal(a.clip.hits.length, 0) // F3 lists hit windows on every pose.
      assert.ok(a.f >= 0 && a.f < a.length)
      assert.equal(a.jumps, 0)
      if ((index === 3 || index === 0) && t > 10) {
        const [l, r] = [5, 9].map((i) => a.rig.bones[i].matrixWorld.elements)
        feet.push(l[13] - r[13])
      }
    }
    if (index === 0) {
      assert.ok(Math.abs(a.p.y - 297.682) < 0.01)
      assert.ok(Math.min(...feet) < -7 && Math.max(...feet) > 7, 'running stride ' + actor)
      assert.ok(a.runSpeed > 155 && a.runSpeed < 156)
    } else {
      assert.ok(Math.abs(a.p.dot(move) - 2 * data.rules.walkSpeed[index]) < 1e-5)
      assert.ok(a.p.dot(move) > 84 && a.p.dot(move) < 87)
    }
    if (index === 3) {
      assert.ok(Math.min(...feet) < -2 && Math.max(...feet) > 2, 'alternating feet ' + actor)
      assert.equal(a.clip.start, [1, 13, 17].includes(actor) ? 616 : 1076)
    }
    const lastPosition = a.p.clone()
    a.tick(idle, b)
    assert.equal(a.state, 'idle')
    assert.equal(a.runSpeed, 0)
    assert.ok(lastPosition.equals(a.p))
  }
  end()
}
{
  const { a, b, end } = duel(0, 2, 180)
  const forward = { move: steps[0], aim: 0 }
  for (const sign of [-1, 1]) {
    a.reset(0, 0, 0)
    for (let i = 0; i < 60; i++)
      a.tick({ move: new V(sign, 1, 0).normalize(), moveYaw: 0, aim: -sign * 0.22 }, b)
    assert.equal(a.id, 144)
    assert.ok(Math.abs(a.p.x / a.p.y - sign * 0.2) < 1e-6)
    assert.ok(Math.abs(Math.hypot(a.p.x, a.p.y) - 142.137) < 0.01)
    a.tick({ ...forward, guard: true }, b)
    assert.equal(a.state, 'guard')
    assert.equal(a.runSpeed, 0)
  }
  a.reset(0, 0, 0)
  for (let i = 0; i < 20; i++) a.tick(forward, b)
  a.tick({ ...forward, command: '@299' }, b)
  assert.equal(a.state, 'attack')
  assert.equal(a.runSpeed, 0)
  a.reset(0, 0, 0)
  a.tick(forward, b)
  a.tick({ ...forward, hop: 'W' }, b)
  assert.equal(a.state, 'hop')
  for (let i = 0; i < 45; i++) a.tick(forward, b)
  assert.equal(a.state, 'run')
  assert.equal(a.id, 144)
  a.tick({ ...forward, command: 'jump' }, b)
  assert.equal(a.state, 'air')
  assert.equal(a.runSpeed, 0)
  end()
}
console.log(
  'Forward run 144: 20 sets of start and loop frames, speed, diagonals, transitions passed',
)
for (let wi = 0; wi < 3; wi++) {
  const { a, b, end } = duel(0, wi, 180)
  for (const [index, key] of Array.from('WDAS').entries()) {
    a.reset(0, 0, 0)
    const inputs = new Directions()
    inputs.push(key, 0)
    inputs.release(key)
    inputs.push(key, 120)
    inputs.release(key)
    a.reactionScale = 2
    a.tick({ ...idle, hop: inputs.takeHop(), aim: 0 }, b)
    assert.equal(a.state, 'hop')
    assert.equal(a.id, 165 + index * 3 + (wi === 1 ? 1 : 0))
    for (let i = 0; i < 45; i++) a.tick({ ...idle, hop: inputs.takeHop(), aim: 0 }, b)
    assert.equal(a.state, 'idle')
    assert.equal(a.face, 0)
    const delta = a.p.dot(steps[index])
    assert.ok(delta > 55 && delta < 65)
    if (key === 'S') assert.ok(Math.abs(delta - (wi === 1 ? 58.93 : 63.31)) < 0.02)
  }
  a.reset(0, 0, Math.PI / 2)
  a.tick({ ...idle, hop: 'S', aim: Math.PI / 2 }, b)
  for (let i = 0; i < 90; i++) a.tick({ move: steps[2], aim: Math.PI / 2 }, b)
  assert.equal(a.id, 143)
  assert.ok(a.p.x < -102 && a.p.x > -113 && Math.abs(a.p.y) < 0.01)
  a.tick({ ...idle, guard: true, hop: 'S' }, b)
  assert.equal(a.state, 'guard')
  a.tick({ ...idle, command: 'jump' }, b)
  a.tick({ ...idle, hop: 'S' }, b)
  assert.equal(a.state, 'air')
  end()
}
for (const [wi, book] of books.entries()) {
  for (const [seq, id] of book.filter(([seq]) => /SS|WW/.test(seq))) {
    const inputs = new Directions()
    let t = 0
    for (const key of seq) {
      inputs.push(key, t)
      inputs.release(key)
      t += 80
    }
    // An attack arriving on the same tick takes precedence over the hop.
    assert.equal(inputs.take(t, '', wi, false, 0).command, '@' + id)
    assert.equal(inputs.takeHop(), '')
    // Attacking just after the hop has started must still use the full command.
    const { a, b, step, end } = duel(0, wi)
    a.rage = 100
    t = 0
    for (const key of seq) {
      inputs.push(key, t)
      inputs.release(key)
      t += 125
      a.tick({ ...idle, hop: inputs.takeHop() }, b)
    }
    assert.equal(a.state, 'hop')
    step(inputs.take(t + 10, '', wi, false, 0).command)
    assert.equal(a.state, 'attack')
    assert.equal(a.id, id)
    assert.ok(!a.link)
    end()
  }
}
assert.equal(scene.children.length, 0)
console.log('Walking, alternating feet, single hops, held input and attack priority passed')

// Scan every exported attack on each build. Ground-started vertical tracks
// must reach the rig at the POS speed. Absolute heights on air-only cuts
// belong to a jump already in progress, so classify them separately.
const jumpInputs = [
  226, 227, 228, 229, 235, 236, 245, 246, 247, 252, 256, 260, 261, 265, 282, 298, 318, 332, 333,
  334, 336, 338, 344, 345, 346, 347, 405, 406, 410, 427, 428, 429, 446, 458, 465, 478, 479, 483,
  484, 488, 530, 531, 532, 533, 559,
]
const verticalTracks = []
let attackCount = 0
const frameValue = (clip, f, index) => {
  const at = (k) => clip.frames[k * 140 + index]
  return at(Math.floor(f)) + (at(Math.ceil(f)) - at(Math.floor(f))) * (f - Math.floor(f))
}
const solePeaks = new Map()
const reference = duel(0, 2)
for (const [key, clip] of Object.entries(data.moves)) {
  if (!clip.combat) continue
  attackCount++
  const id = Number(key)
  const heights = clip.frames.filter((_, i) => i % 140 === 139)
  assert.equal(heights.length, clip.end - clip.start + 1)
  // Check the rendered 471 track against the recorded height at its exit.
  // 357/358 carry large AMB offsets, but the 9.07 attacker stays at
  // floor height. Check the rig pose AND the grounded group separately.
  const scale =
    id === 357 || id === 358
      ? 0
      : id === 471
        ? JSON.parse(fs.readFileSync('tools/replay_chains.json')).swings['471-479'][1][0] /
          heights[clip.exits[0] - clip.start]
        : 1
  const absolute = Math.max(...heights) - Math.min(...heights) >= 0.1 && !jumpInputs.includes(id)
  if (absolute) verticalTracks.push(id)
  const wi = owner(id)
  const { a, step, end } = duel(0, wi, 650)
  a.rage = 100
  step('@' + key)
  assert.equal(a.id, id)
  // Replay the original pose directly in a second rig, without combat code.
  // Compare it to the visible model after the short transition blend.
  let peak = 0,
    feet = 0,
    samples = 0
  for (let i = 0; i < 500 && a.id === id; i++) {
    const baseZ = absolute ? Math.max(0, frameValue(clip, a.f, 139) * scale) : 0
    const lift = a.rig.group.position.z - a.p.z - 0.35
    if (!jumpInputs.includes(id))
      assert.ok(Math.abs(lift - baseZ) < 1e-4, 'ignored lift on ' + key + ' frame ' + a.f)
    if (a.rig.blend === 1) {
      reference.a.rig.pose(id, a.f, 1 / 60, true)
      const local = reference.a.rig.soleHeight
      assert.ok(
        Math.abs(a.clearance - lift - local) < 1e-3,
        'foot mismatch on ' + key + ' frame ' + a.f,
      )
      feet = Math.max(feet, local)
      samples++
    }
    peak = Math.max(peak, a.jump)
    step('')
  }
  assert.notEqual(a.id, id)
  assert.ok(samples > 0 || (a.rig && clip.end - clip.start < 3), 'no samples ' + key)
  if (absolute) assert.ok(peak >= Math.max(...heights) * scale - 1, 'low peak ' + id)
  if (feet > 2) solePeaks.set(id, feet)
  a.reset(0, 0, 0)
  assert.equal(a.jump, 0)
  end()
}
reference.end()
assert.ok(solePeaks.has(312) && solePeaks.has(313))
console.log('Local foot peaks over two units', [...solePeaks.keys()].join(','))
assert.deepEqual(
  verticalTracks,
  [244, 253, 304, 314, 325, 326, 327, 328, 350, 357, 358, 425, 426, 471, 558, 562, 563],
)
console.log('Vertical movement scan', attackCount, 'attacks, ground takeoffs', verticalTracks)
const bladePeaks = [[], []]
const charge = data.moves[310]
assert.equal(charge.combat.onHitItem, 21)
assert.equal(charge.combat.attackPercent, 0)
assert.equal(charge.combat.rageDelta, -10)
assert.equal(charge.fx.Particle_8.count, 50)
assert.equal(charge.fx.Particle_8.target, 'AttackBall')
assert.equal(charge.fx.AttackBall.parent, 'd_wpnRS')
const exampleHits = []
for (const [distance, initial, expected] of [
  [36, 0, 0],
  [36, 7, 0],
  [36, 12, 0],
  [36, 100, 80],
  [53, 80, 60],
  [120, 80, 80],
]) {
  const { a, b, step, end } = duel(0, 2, distance)
  const events = []
  a.emit = (kind, e) => {
    if (kind === 'hit') events.push(e)
  }
  a.rage = 100
  b.rage = initial
  let sawCharge = false
  step('ult')
  for (let k = 0; k < 90 && a.id === 310; k++) {
    step('')
    if (a.f >= 18 && a.f < 19 && a.id === 310) {
      sawCharge = true
      const sprites = []
      a.rig.group.traverseVisible((o) => {
        if (o.isSprite) sprites.push(o)
      })
      assert.ok(
        sprites.length >= charge.fx.Particle_8.count &&
          sprites.some((o) => o.parent === a.rig.blade),
      )
    }
  }
  assert.ok(sawCharge)
  assert.equal(a.id, 311)
  assert.equal(b.hp, 200)
  assert.equal(b.rage, expected)
  assert.equal(events.length, distance === 120 ? 0 : 2)
  assert.equal(
    events.reduce((sum, e) => sum + e.rageLost, 0),
    initial - expected,
  )
  a.reset(0, 0, 0)
  a.rig.group.traverse((o) => assert.ok(!o.isSprite))
  end()
}
for (const fixed of [true, false]) {
  // Escape after a successful first sweep. A lock must never award a
  // second hit when the defender is outside the weapon and wave volumes.
  const { a, b, step, end } = duel(0, 2)
  a.rage = 100
  step('ult', idle, fixed)
  for (let t = 0; t < 210 && a.id !== 313; t++) step('', idle, fixed)
  assert.ok(a.id === 313 && b.hp < 200)
  const hp = b.hp
  b.move(new V(420, 0, 0))
  for (let t = 0; t < 130 && a.id === 313; t++) step('', idle, fixed)
  assert.equal(a.id, 314)
  assert.equal(b.hp, hp)
  end()
}
// Blade ultimate. Read the animated base height, including the fractional
// frame across the 314 -> 331 boundary, while keeping the shadow grounded.
for (const fixed of [true, false])
  for (let actor = 0; actor < 20; actor++) {
    const { a, b, step, end } = duel(actor, 2)
    const sounds = []
    a.emit = (kind, name) => {
      if (kind === 'sound') sounds.push(name)
    }
    a.rage = 100
    b.rage = 80
    step(fixed ? '@310' : 'ult', idle, fixed)
    const contacts = [0, 0]
    const spinPeaks = [0, 0],
      ticks = [0, 0],
      travel = [0, 0]
    const stages = new Set()
    let groundedBetween = false,
      prior = a.p.clone()

    let peak = 0,
      tipHeight = 0,
      arcTicks = 0,
      landed = false,
      impact = 0
    for (let i = 0; i < 530 && a.state === 'attack'; i++) {
      const before = b.hpUnits
      step('', idle, fixed)
      assert.equal(a.rage, 0)
      if (a.state === 'attack') stages.add(a.id)
      if (a.id === 311) {
        assert.equal(b.hp, 200)
        assert.equal(b.rage, 60)
        assert.equal(a.strikes, 2)
      }
      if (a.id === 312 || a.id === 313) {
        const k = a.id - 312
        if (before > b.hpUnits) {
          assert.equal(before - b.hpUnits, 37)
          assert.equal(b.rage, 60)
          contacts[k]++
        }
        if (ticks[k]++) travel[k] += a.p.distanceTo(prior)
        prior.copy(a.p)
        assert.equal(a.jumps, 0)
        const frame = a.clip.start + a.f
        const z = new V().setFromMatrixPosition(a.rig.bones[0].matrixWorld).z - a.p.z - 0.35
        // Bone b carries the spin. Never flatten or double the local lift.
        assert.ok(Math.abs(z - frameValue(a.clip, a.f, 2)) < 0.001, 'root ' + actor + ' ' + frame)
        assert.ok(Math.abs(a.jump - a.rig.soleHeight) < 0.001)
        assert.ok(Math.abs(a.shadow.position.z - a.p.z - 0.52) < 1e-6)
        if (frame >= 7070 && frame <= 7076 && a.jump < 1) groundedBetween = true
        if (a.jump > 2) assert.ok(a.shadow.scale.x < 1 && a.shadow.material.opacity < 0.94)
        spinPeaks[k] = Math.max(spinPeaks[k], a.jump)
      }
      if (a.id === 314) {
        assert.equal(a.jumps, 0)
        assert.equal(a.vz, 0)
        assert.equal(b.hpUnits, before)
        assert.equal(a.clip.start, 7141)
        assert.ok(Math.abs(a.shadow.position.z - a.p.z - 0.52) < 1e-6)
        assert.ok(Math.abs(a.rig.group.position.z - a.p.z - 0.35 - a.jump) < 1e-6)
        if (arcTicks === 85) assert.ok(Math.abs(a.jump - 8.516) < 0.01)
        if (arcTicks === 78) assert.ok(Math.abs(a.jump - 41.33) < 0.01)
        if (a.jump > peak) peak = a.jump
        tipHeight = Math.max(tipHeight, a.tip.z - a.p.z)
        arcTicks++
      } else if (a.id === 331) {
        assert.equal(a.jump, 0)
        assert.equal(a.jumps, 0)
        assert.ok(a.bladeFinish)
        if (!landed) {
          assert.equal(a.clip.start + a.f, 7184)
          landed = true
        }
        if (before > b.hpUnits) {
          assert.ok(a.f >= 0 && a.f <= 10)
          assert.equal(before - b.hpUnits, 245)
          impact++
        }
      }
    }
    assert.deepEqual([...stages], [310, 311, 312, 313, 314, 331])
    assert.deepEqual(ticks, [84, 116])
    assert.ok(
      contacts.every((n) => n > 0),
      'each spin must deal damage at default distance ' + actor + ' ' + fixed,
    )
    if (actor === 0) exampleHits.push(contacts)
    assert.equal(sounds.filter((k) => k === 'sfpowup').length, 2)
    assert.ok(sounds.includes('w02hit02'))
    assert.ok(
      groundedBetween && spinPeaks[0] > 2 && spinPeaks[1] > 12,
      'spin clearance ' + actor + ' ' + spinPeaks,
    )
    assert.ok(travel[0] > 145 && travel[1] > 95, 'spin travel ' + actor + ' ' + travel)
    if (fixed) spinPeaks.forEach((z, k) => bladePeaks[k].push(z))
    assert.equal(sounds.filter((k) => k === 'w05fir03').length, 2)
    assert.equal(sounds.filter((k) => k === 'qfhijump').length, 3)
    assert.ok(sounds.includes('qftdown'))
    assert.equal(arcTicks, 86)
    assert.ok(Math.abs(peak - 78.78) < 0.01)
    assert.ok(tipHeight > 119 && landed && impact > 0, 'blade landing ' + actor + ' ' + fixed)
    assert.ok(sounds.includes('sfboom01'))
    assert.equal(a.state, 'idle')
    assert.equal(a.jump, 0)
    assert.equal(a.bladeFinish, undefined)
    end()
  }
{
  const { a, b, step, end } = duel(0, 1)
  b.wi = 2
  b.rig.equip(2)
  b.rage = 100
  step('', b.ai(a, 2), false)
  assert.equal(b.id, 310)
  const aiPeaks = [0, 0],
    aiHits = new Set()
  a.rage = 80
  for (let k = 0; k < 350 && b.jump < 75; k++) {
    const hp = a.hp
    step('', idle, false)
    if (b.id === 311) assert.equal(a.rage, 60)
    if (a.hp < hp) aiHits.add(b.id)
    if (b.bladeSpin) aiPeaks[b.id - 312] = Math.max(aiPeaks[b.id - 312], b.jump)
  }
  assert.deepEqual([...aiHits], [312, 313])
  assert.ok(aiPeaks[0] > 2 && aiPeaks[1] > 12)
  assert.ok(b.jump > 75 && b.bladeViewHeight >= b.jump)
  const damage = b.damage
  for (let k = 0; k < 200 && b.state === 'attack'; k++) step('', idle, false)
  assert.ok(b.damage > damage && b.jump === 0 && b.rage === 0)
  end()
}
for (const escape of [true, false]) {
  const { a, b, step, end } = duel(0, 2)
  a.rage = 100
  step('ult')
  for (let t = 0; t < 350 && a.jump < 70; t++) step('')
  assert.equal(a.id, 314)
  const hp = b.hp
  if (escape) {
    b.move(new V(80, 0, 0))
    for (let t = 0; t < 210; t++) step('')
    assert.equal(b.hp, hp)
    assert.equal(a.state, 'idle')
  } else {
    a.reset(0, 0, 0)
    assert.equal(a.bladeFinish, undefined)
    assert.equal(a.jump, 0)
  }
  end()
}
{
  const { a, b, step, end } = duel(0, 2)
  a.rage = 100
  step('ult', idle, false)
  for (let t = 0; t < 350 && a.jump < 75; t++) step('', idle, false)
  assert.equal(a.id, 314)
  b.hp = 10
  for (let t = 0; t < 100 && b.hp; t++) step('', idle, false)
  assert.equal(b.hp, 0)
  assert.equal(a.id, 331)
  for (let t = endingDuration(a, b); t > 0; t -= 1 / 60) tickEnding(a, b)
  assert.equal(a.state, 'idle')
  assert.equal(a.jump, 0)
  assert.equal(a.bladeFinish, undefined)
  end()
}
assert.equal(scene.children.length, 0)
for (const id of [312, 313]) {
  const { a, b, step, end } = duel(0, 2, 650)
  a.locked = false
  a.rage = 100
  step('ult')
  for (let k = 0; k < 340 && a.id !== id; k++) step('')
  assert.equal(a.id, id)
  const start = a.p.clone(),
    clip = a.clip
  while (a.id === id) step('')
  const forward = frameValue(clip, 0, 138) - frameValue(clip, clip.end - clip.start, 138)
  assert.ok(Math.abs(a.p.y - start.y - forward) < 0.001, 'free spin stride ' + id)
  assert.equal(b.hp, 200)
  a.reset(0, 0, 0)
  assert.equal(a.jump, 0)
  assert.equal(a.bladeFinish, undefined)
  end()
}
{
  const { a, b, step, end } = duel(0, 2, 200)
  a.rage = 100
  const hits = new Set()
  for (let i = 0; i < 520; i++) {
    const before = b.hpUnits
    step(i ? '' : 'ult')
    if (b.hpUnits < before) hits.add(a.id)
  }
  assert.deepEqual([...hits], [312, 313, 331])
  end()
}
{
  const { a, b, step, end } = duel(0, 2)
  a.rage = 100
  b.hp = 1
  for (let i = 0; i < 170 && b.hp; i++) step(i ? '' : 'ult', idle, false)
  assert.equal(a.id, 312)
  assert.equal(b.hp, 0)
  const hits = a.strikes
  for (let t = endingDuration(a, b); t > 0; t -= 1 / 60) tickEnding(a, b)
  assert.equal(a.strikes, hits)
  assert.equal(a.state, 'idle')
  assert.equal(a.jump, 0)
  assert.equal(a.bladeFinish, undefined)
  end()
}
assert.equal(scene.children.length, 0)
console.log('Charge drain, miss, both spins at 36 and AI passed', exampleHits)
console.log(
  'Blade 310 through 331: 20 characters, double spin, landing, travel, AI, escape, reset, lethal hit passed',
)

if (process.argv.includes('--report')) {
  const lines = [
    '# 四方阵战斗参数',
    '',
    '此表由同一份本地资源与网页结算函数生成。默认双方气血 200、受击者初始怒气 0、防御 15。表内伤害和所得怒气均按一次有效命中计算，实际连段要逐次相加。负数表示最多扣除的怒气值。括号内保留精简包中的原始动作名称。',
    '',
    '详见[按键与连招](连招表.md)和[逐招核对](逐招核对.md)。必杀技无论从起手还是直接衔接中段进入，只扣一次怒气。',
    '',
    '## 试招结果',
    '',
    '- 大刀旋风在 6797–6830 帧按刀路和身体接触判定，6842–6845 帧单独判定破防落地斩。每次独立旋转接触扣 3.7，落地命中扣 5。对手离开攻击范围可以减少命中次数。',
    '- 长枪万圣龙王破起手清空 100 怒。起距 36 的正面测试中，旋转命中一次扣 3.7，末段冲击四击各扣 11.7。第 7 集贴墙测试为气罩 15 击、末段 8 击。动作 293 关联道具 37，受击加 5 怒后再减 5。动作 294 命中加 16 怒。攻击方各段均不回怒。',
    '- 末击正面受击动作 103 的水平位移约 68.47，乘以 TargetMove 2 得约 136.94 个场景单位。两层冲击分别读取 pos294.ef 的 AttackShock 和 AttackWave01。双方起始距离 660 的测试中冲击命中两次，这个距离只代表测试条件。场地边界、侧向偏移和朝向都会影响结果。',
    '',
    '## 大刀腥风逐段检查',
    '',
    '满怒时按 A、D、S、左键。自动测试对 20 名角色分别运行木桩和对战两种场景，检查旋转时双脚离地、两段之间落脚、末跳、下劈、怒气和收招。表内高度和距离使用游戏场景单位。两段旋转的峰值按各角色脚部蒙皮最低点统计，末跳按整体位移轨迹统计。',
    '',
    '| 动作 | 原始帧 | 网页验证结果 |',
    '|---|---|---|',
    '| 310、311 起手 | 6955–7007 | 起手消耗 100 怒。刀身聚光，每段命中扣对手最多 10 怒，气血不变 |',
    ...[312, 313].map((id, k) => {
      const clip = data.moves[id],
        peaks = bladePeaks[k]
      const d = frameValue(clip, 0, 138) - frameValue(clip, clip.end - clip.start, 138)
      return (
        '| ' +
        id +
        ' 第' +
        (k ? '二' : '一') +
        '次旋转 | ' +
        clip.start +
        '–' +
        clip.end +
        ' | 脚底离地峰值 ' +
        Math.min(...peaks).toFixed(1) +
        '–' +
        Math.max(...peaks).toFixed(1) +
        '，空场向前移动 ' +
        d.toFixed(2) +
        ' |'
      )
    }),
    '| 314 高跳 | 7141–7183 | 整体最高升至 78.78，下降末帧插值至 7184 |',
    '| 331 下劈 | 7184–7240 | 攻击窗 7184–7194，检查刀身接触和正前方冲击，第 8 集两段各扣 24.5 |',
    '',
    '起手的扣怒来自 Meteor.res 中的动作 310 和道具 21，怒气变化为 −10。第 8 集的近身起手命中两次，实测从 47 降至 27。每次命中独立扣怒，最低为 0。pos310.ef 的 Particle_8 将光点从 Sphere_7 汇聚到刀身的 AttackBall。精简包有两张空白贴图，网页分别用同包的 ZS07.tga 和 FF80101.bmp 替代。',
    '',
    '锁定状态下，孟星魂和冷燕间距 36，冷燕初始 80 怒。近身两次起手命中后剩 60 怒。固定木桩测试中左旋和右旋分别命中 ' +
      exampleHits[0].join('、') +
      ' 次，对战静止目标时分别命中 ' +
      exampleHits[1].join('、') +
      ' 次。每次旋转命中扣 3.7 气血。以上为测试结果，实际次数随位置和移动变化。第一旋越过受击者后，网页会将多余的位移转为弧线，第二旋按刀路和刀光扫过的范围检查接触。解锁后保留原始前冲方向。',
    '',
    '扫描了 ' +
      attackCount +
      ' 条招式及收招动作的整体升降轨迹，并用独立的孟星魂模型按原始动作帧复核过渡结束后的脚底高度。地面起手的 304、314、562、563 已核对实际高度。需先跳起的 260、261、265、282、298、338 单独归类，在跳跃和重力上叠加空中动作的相对高度变化。锁定转向、贴身分离和特效命中形状属于网页实现，尚未在 Windows 原版逐帧核验。',
    '',
    '## 数据来源与换算',
    '',
    '- Meteor.res 的武器条目提供攻击和防御，动作条目提供百分比和关联道具。下表末列为原文件的字节偏移。Pmodel/P0.POS 提供攻击帧、攻击类型、受击动作和位移参数。Common/character.amb 提供骨架与根位移。武器判定盒来自 Cmodel 的 lsat、hgat 和 hbat。',
    '- 从本机 Meteor.exe 静态读取常量，按其战斗逻辑实现。内部 10 单位气血等于显示的 1 点。动作倍率按单精度乘以原包百分比常量。攻击值乘以「倍率减一」后向零取整，再加回攻击值并扣除防御。最低伤害为零，实际扣血最多为当前剩余气血。',
    '- 攻击者不因命中、被挡或挥空获得怒气。受击方按实际扣血的内部数值乘 14 再除 100，格挡按挡住的内部伤害乘 14 再除 500，均向下取整。先限制在 0 到 100 之间，存活且未格挡时再处理命中附加值。怒气条已满时附加扣怒仍可生效。',
    '- 按指定的接触规则，攻击帧内武器持续接触只算一次，离开后再次碰到即可重新结算。倒地和起身时依然检测兵器。格挡后移由 DefenseMove 和格挡动作共同决定。表中移动栏是原文件的系数，实际移动还取决于受击方向和动作。',
    '- 受击体积、旋转时的锁定跟随、冲击特效碰撞和格挡停顿是网页实现。未在 Windows 原版中逐帧比对。本表不包含其他版本、装备增益或剧情加成。',
    '',
  ]
  for (const [index, w] of weapons.entries()) {
    const { attack, defense } = w.stats
    lines.push(
      '## ' + w.name + '　攻击 ' + attack + '　防御 ' + defense,
      '',
      '| 动作 | 招式（资源名） | 系数 | 气血损失 | 受击怒气变化 | 格挡得怒 | 起手耗怒 | 受击移动 | 格挡移动 | 原文件偏移 |',
      '|---|---|---|---|---|---|---|---|---|---|',
    )
    for (const [key, m] of Object.entries(data.moves)) {
      const id = Number(key),
        move = m.combat
      if (!move) continue
      const wi = [338, 339].includes(id) ? [1, 2, 5] : [owner(id)]
      if (!wi.includes(index)) continue
      const hit = settleHit(attack, defense, move, 2000, 0, false),
        block = settleHit(attack, defense, move, 2000, 0, true)
      const cols = (fn) => [...new Set(m.hits.map(fn))].join(' / ') || '—'
      const label =
        names[id] ||
        {
          294: '万圣龙王破收枪',
          311: '腥风踏步',
          312: '腥风左旋',
          313: '腥风右旋',
          314: '腥风高跳',
          331: '腥风下劈',
          375: '旋风落地斩',
          563: '伏龙翔天破下击',
        }[id] ||
        '衔接动作'
      lines.push(
        '| ' +
          [
            key,
            label + '（' + move.sourceName + '）',
            move.attackPercent + '%',
            cols(() => hit.lost / data.rules.hpScale),
            cols(() => (id === 310 ? move.rageDelta : hit.rage)),
            cols((h) => (h[4] ? '破防' : block.rage)),
            costs[entry(id)] && entry(id) !== id ? '直连时 ' + costs[entry(id)] : costs[id] || 0,
            cols((h) => h[3]),
            cols((h) => (h[4] ? '—' : h[10])),
            '0x' + move.offset.toString(16),
          ].join(' | ') +
          ' |',
      )
    }
    lines.push('')
  }
  lines.push(
    '同一动作有多段不同配置时用斜线分隔。横线表示没有相应的有效攻击或格挡判定。动作 338、339 由长枪和大刀共用，按各自武器攻击值分别列出。',
  )
  fs.writeFileSync('战斗参数.md', lines.join('\n') + '\n')
}

// Freeze the defender's *pose*, not the detector: hundreds of milliseconds
// of overlap must not produce another hit. A one-tick exit must re-arm it.
{
  const { a, b, step, end } = duel(0, 1, 126)
  step('@279')
  const first = a.clip.hits[0][0] - a.clip.start
  a.f = first
  a.sync(true)
  b.sync(true)
  const chest = b.rig.bones[11].getWorldPosition(new V())
  a.bladeRotation.identity()
  a.oldRotation.identity()
  a.hilt.copy(chest)
  function contact(x, expected) {
    a.oldHilt.copy(a.hilt)
    a.hilt.copy(chest)
    a.hilt.x += x
    b.rig.pose(7, 0, 1 / 60, true)
    a.check(b, 'stationary-test-target')
    assert.deepEqual(
      [a.strikes, a.damageUnits, b.rage, a.rage],
      [expected, 37 * expected, 5 * expected, 0],
    )
  }
  for (let n = 0; n < 30; n++) contact(0, 1)
  a.f = 0
  contact(0, 1)
  a.f = first
  contact(0, 1)
  contact(75, 1)
  contact(0, 2)
  contact(75, 2)
  contact(-75, 3) // both ends outside, sweep crosses the torso
  contact(-75, 3)
  end()
}
console.log('Weapon overlap, interval boundary, exit and swept re-entry passed')

// Every actor as the opponent. Samples at 60 Hz, including the short/held
// boundary, separate takeoff and descent clips, and the landing.
for (let actor = 0; actor < 20; actor++) {
  for (const hold of [0, 6, 7, 8, 10, 11, 12, 16]) {
    const { a, b, end } = duel((actor + 19) % 20, 2, 150)
    let take = -1,
      land = -1,
      peak = 0,
      sawFall = false
    // 9.07 samples reach full strength at 8 ticks and auto-launch at 12.
    const high = hold >= (edition === '9.07' ? 8 : 7)
    // Keep the same post-takeoff observation interval for both editions.
    for (let k = 0; k < (edition === '9.07' ? 95 : 90); k++) {
      b.tick({ ...idle, command: k === 0 ? 'jump' : '', jumpHeld: k < hold, aim: Math.PI }, a)
      b.sync()
      if (b.state === 'air' && take < 0) {
        take = k
        assert.equal(b.vz, high ? 375 : 282)
        assert.equal(b.id, 151)
        assert.equal(b.clip.start, [1, 13, 17].includes(actor) ? 686 : 655)
      }
      if (b.id === 152) sawFall = true
      peak = Math.max(peak, b.jump)
      if (b.state === 'land' && land < 0) {
        land = k
        assert.equal(b.id, 180)
      }
    }
    assert.equal(take, Math.min(hold, edition === '9.07' ? 11 : 6))
    assert.equal(land - take, high ? 49 : 36)
    assert.ok(sawFall && Math.abs(peak - (high ? 70.84 : 38.87)) < 0.02)
    assert.equal(b.jump, 0)
    assert.equal(b.state, 'idle')
    end()
  }
  for (const [x, y, id] of [
    [0, 1, 151],
    [1, 0, 153],
    [-1, 0, 155],
    [0, -1, 157],
  ]) {
    const { a, b, end } = duel((actor + 19) % 20, 2, 150)
    const move = new V(x, y, 0)
    b.tick({ move, command: 'jump', aim: 0 }, a)
    assert.equal(b.id, id)
    for (let k = 0; k < 25; k++) b.tick({ move, aim: 0 }, a)
    assert.equal(b.id, id + 1)
    end()
  }
}
// Actual AI decision and the two paths of the airborne hit reaction.
for (const held of [false, true]) {
  const { a, b, end } = duel(0, 1, 36)
  for (let k = 0; k < (held ? (edition === '9.07' ? 12 : 7) : 1); k++)
    a.tick({ ...idle, command: k ? '' : 'jump', jumpHeld: held }, b)
  for (let k = 0; k < 36 && !b.jumps; k++) {
    b.tick(b.ai(a, 2), a)
    if (k < 16) assert.equal(b.jumps, 0)
  }
  assert.equal(b.id, 151)
  assert.equal(b.vz, held ? 375 : 282)
  end()
}
{
  const { a, b, step, end } = duel(0, 1, 36)
  step('@285', idle, false)
  let fall = 0,
    sawLift = false,
    peak = 0
  for (let k = 0; k < 140; k++) {
    step('', idle, false)
    if (b.id === 100) sawLift = true
    if ((b.id === 100 || b.id === 118) && b.jump > 0 && b.vz < 0) fall++
    peak = Math.max(peak, b.jump)
  }
  // 501 observed 285 launches peak at 30. Falling begins before 118.
  const replay = JSON.parse(fs.readFileSync('tools/replay_chains.json'))
  assert.equal(peak, Math.max(...replay.lift[285][1]))
  assert.ok(sawLift && fall >= 14 && fall <= 16)
  assert.equal(b.jump, 0)
  assert.equal(b.state, 'idle')
  end()
}
console.log('20 opposing characters: tap/hold, 4 directional arcs, AI jumps, lift and fall passed')

// A long weapon's padded attack box may still surround a close opponent
// between two stabs. Check every actual phase, not merely total damage.
for (let wi = 0; wi < 3; wi++)
  for (let actor = 0; actor < 20; actor++)
    for (const fixed of [true, false]) {
      const { a, b, step, end } = duel(actor, wi, 36)
      const struck = new Set(),
        sequence = []
      a.emit = (type, evt) => {
        if (type === 'hit' && evt.amount > 0) struck.add(a.id)
      }
      step('light', idle, fixed)
      for (let n = 0; n < 450 && a.state === 'attack'; n++) {
        if (a.time === 0) sequence.push(a.id)
        const tap = a.linkWindow && !a.link && sequence.length < 3
        step(tap ? 'light' : '', idle, fixed)
      }
      assert.deepEqual(sequence, weapons[wi].light)
      assert.deepEqual([...struck], sequence, 'missing light hit ' + actor + ' ' + wi + ' ' + fixed)
      assert.equal(a.damageUnits, 2000 - b.hpUnits)
      assert.equal(a.rage, 0)
      assert.equal(a.state, 'idle')
      end()
    }
console.log('All three normal attacks dealt damage for 3 weapons x 20 actors x 2 modes')
