import assert from 'node:assert/strict'
import { createClient } from '../game-client.mjs'
import { data, duel, edition, idle } from '../harness.mjs'

assert.equal(edition, '9.07')
let now = 1000
const { g, window, press, el } = await createClient(
  0, 2, 'localhost', false, new Map(), undefined, { now: () => now },
)
el('train').onclick()
const mouse = (button, down) =>
  window.dispatchEvent(Object.assign(new window.Event(down ? 'mousedown' : 'mouseup'), { button }))
function tick() {
  now += 1000 / 60
  g.tick()
}
// Time the full simulation, including the shared impact pause. Let the
// defender release guard immediately after contact and click once.
function check(weapon, pose, click, defender = 2, variant = 1) {
  press('KeyT')
  const { a, b } = g
  for (const [fighter, w] of [[a, defender], [b, weapon]]) {
    fighter.wi = w
    fighter.rig.equip(w)
  }
  a.reset(0, 0, 0)
  b.reset(0, 24, Math.PI)
  g.alignCamera()
  const hp = a.hpUnits
  mouse(2, true)
  tick()
  assert.equal(a.state, 'guard')
  b.guardVariant = variant
  const ai = b.ai.bind(b)
  let attack = true
  b.ai = (...args) => {
    const input = ai(...args)
    if (attack) input.command = '@' + pose
    attack = false
    return input
  }
  for (let i = 0; i < 90 && a.state !== 'block'; i++) tick()
  assert.equal(a.state, 'block', 'no contact ' + pose + '/' + defender)
  assert.equal(a.hpUnits, hp)
  const block = a.id
  if (click !== null) mouse(2, false)
  let release, counter
  for (let f = 1; f <= 60; f++) {
    if (f === click) mouse(0, true)
    if (f === click + 1 && click !== null) mouse(0, false)
    tick()
    if (a.state !== 'block') release ??= f
    if (a.state === 'attack') counter ??= f
    if (release && f > release + 6) break
  }
  assert.ok(release, 'no recovery')
  if (click === null) {
    assert.equal(a.state, 'guard')
    mouse(2, false)
  } else if (click <= release) {
    assert.equal(counter, undefined, 'early click must not queue')
    assert.equal(a.state, 'idle')
  } else assert.equal(counter, click)
  return [block, release]
}
// Guard recovery in ticks for all seven observed GuardValue groups.
for (const [weapon, pose, expected] of [
  [0, 262, 18], [1, 279, 18], [1, 281, 20], [2, 295, 32], [2, 297, 44],
  [3, 230, 18], [4, 248, 18], [5, 315, 38], [6, 432, 18], [7, 407, 18],
  [7, 409, 26], [8, 461, 18],
]) {
  const [block, ticks] = check(weapon, pose, null)
  assert.equal(ticks, expected, 'recovery against ' + pose)
  for (const click of [2, ticks - 1, ticks, ticks + 1]) {
    assert.deepEqual(check(weapon, pose, click), [block, ticks])
  }
}
for (let defender = 0; defender < 9; defender++) {
  for (let i = 0; i < 4; i++) {
    const [block, ticks] = check(1, 279, null, defender, i)
    assert.equal(block, data.rules.guards[defender].poses[i])
    assert.equal(ticks, block === 60 ? 20 : 18)
  }
}
for (const [range, guard] of [[24, false], [24, true], [72, false]]) {
  const { a, b, step, end } = duel(0, 8, range)
  a.rage = 100
  const hp = b.hpUnits
  let follow = false
  for (let i = 0; i < 130 && a.hp; i++) {
    step(i ? '' : '@468', { ...idle, guard }, false)
    follow ||= a.id === 469
    if (b.hpUnits < hp || b.state === 'block') assert.equal(a.hp, 0)
  }
  assert.equal(a.hp, 0)
  assert.equal(follow, range === 72)
  assert.equal(hp - b.hpUnits, range === 24 && !guard ? 635 : 0)
  end()
}
// The status is awarded even if the opener whiffs and is cancelled
// into the earliest possible link, before normal attack recovery.
{
  const { a, b, step, end } = duel(0, 7, 24)
  a.rage = 100
  const hp = b.hpUnits
  step('@489', idle, false)
  for (let i = 0; i < 90 && !a.linkWindow; i++) step('', idle, false)
  assert.ok(a.linkWindow)
  assert.equal(a.bonus(3), 0)
  step('@411', idle, false)
  for (let i = 0; i < 60 && a.id === 489; i++) step('', idle, false)
  assert.equal(a.id, 411)
  assert.equal(a.bonus(3), 40)
  for (let i = 0; i < 90; i++) step('', idle, false)
  assert.equal(hp - b.hpUnits, 112)
  a.reset(0, 0, 0)
  assert.equal(a.bonus(3), 0)
  end()
}
console.log('9.07 guard recovery and counters, nine weapons, 468 contact and miss, 489 buff')
