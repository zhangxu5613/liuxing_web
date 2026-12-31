import assert from 'node:assert/strict'
import { duel, idle, V, weapons } from './harness.mjs'

// Defense is a planted stance. A held movement key must not turn it into a
// slow walk, and an attack command must not be buffered behind the guard.
for (let wi = 0; wi < weapons.length; wi++) {
  const { a, b, end } = duel(0, wi, 36, 1, wi)
  const start = a.p.clone()
  const input = {
    move: new V(0, 1, 0),
    moveYaw: 0,
    aim: 0,
    guard: true,
    command: '@' + weapons[wi].light[0],
  }
  a.tick(input, b)
  assert.equal(a.state, 'guard', weapons[wi].name + ' entered attack while guarding')
  assert.equal(a.id, a.weapon.guard.stance, weapons[wi].name + ' left the guard stance')
  assert.equal(a.p.distanceTo(start), 0, weapons[wi].name + ' moved on guard entry')

  for (let frame = 0; frame < 60; frame++) {
    a.tick({ ...input, command: '' }, b)
    assert.equal(a.state, 'guard', weapons[wi].name + ' left guard while held')
    assert.equal(a.p.distanceTo(start), 0, weapons[wi].name + ' moved while guarding')
  }

  // Releasing guard exits to idle. The rejected command never starts later.
  a.tick(idle, b)
  assert.equal(a.state, 'idle', weapons[wi].name + ' did not leave guard')
  assert.equal(a.id, a.rig.idle, weapons[wi].name + ' replayed a buffered attack')
  end()
}

console.log('Guard stance blocks movement and attack commands for all weapons')
