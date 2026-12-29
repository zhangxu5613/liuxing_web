import assert from 'node:assert/strict'
import { duel, idle, separate, V } from './harness.mjs'
import { press } from './inputs.mjs'
import { createClient } from './game-client.mjs'

const forward = new V(0, 1, 0)
const directions = [forward, new V(0, -1, 0), new V(1, 0, 0), new V(-1, 0, 0), idle.move]
// Both the kick and the first two sword cuts have zero horizontal AMB
// translation. Any movement in these clips comes from the jump itself.
for (const wi of [0, 1, 2]) {
  const { a, b, end } = duel(0, wi, 450)
  for (const direction of directions) {
    for (const kind of ['short', 'high', 'retap']) {
      a.reset(0, 0, 0)
      const tick = (command = '', move = direction, jumpHeld = false) =>
        a.tick({ move, command, aim: 0, moveYaw: 0, jumpHeld }, b)
      for (let i = 0; i < 20; i++) tick()
      tick('jump', direction, kind === 'high')
      // The held jump now takes off on tick 12. Keep ten airborne steps before the click.
      for (let i = 0; i < (kind === 'high' ? 21 : 10); i++) tick('', direction, kind === 'high')
      if (kind === 'retap') {
        const velocity = a.vz
        tick('jump')
        assert.ok(a.vz < velocity)
      }
      assert.equal(a.jumps, 1)
      const last = a.p.clone()
      tick(press(wi, '', 0, true))
      assert.equal(a.id, wi ? 338 : 260)
      const initial = a.p.clone().sub(last).setZ(0)
      if (direction.lengthSq()) assert.ok(initial.dot(direction) > 0)
      const start = a.p.clone()
      let linked = false
      for (let n = 1; n <= 90 && a.jumps; n++) {
        const link = a.id === 260 && a.linkWindow && !a.link
        tick(link ? press(0, '', 260, true) : '', idle.move)
        if (a.id === 261) linked = true
        const travel = a.p.clone().sub(start).setZ(0)
        // Replay samples retain almost the entire launch velocity over
        // the first 0.15 s. No sideways drift or thrust from a standing jump.
        if (n === 9 && initial.lengthSq()) {
          const ratio = travel.length() / (9 * initial.length())
          assert.ok(ratio > 0.97 && ratio < 0.995)
        }
        assert.ok(travel.clone().cross(direction).length() < 0.001)
        if (!direction.lengthSq()) assert.ok(travel.length() < 0.001)
        else assert.ok(travel.dot(direction) > n * initial.length() * 0.85)
      }
      assert.equal(a.jumps, 0)
      assert.equal(linked, wi === 0)
      assert.equal(a.drift.lengthSq(), 0)
    }
  }
  end()
}

// No reset or repositioning between run-up, takeoff, attack and impact.
for (const [wi, seq, pose, range, delay] of [
  [0, '', 260, 164, 27],
  [1, '', 338, 156, 20],
  [2, '', 338, 156, 20],
  [0, 'S', 265, 112, 6],
  [1, 'S', 282, 116, 6],
  [2, 'S', 298, 152, 6],
]) {
  const { a, b, end } = duel(0, wi, range)
  const tick = (command = '', move = forward) => {
    a.tick({ move, command, aim: 0 }, b)
    b.tick(idle, a)
    separate(a, b)
    a.sync()
    b.sync()
    a.check(b)
  }
  for (let i = 0; i < 20; i++) tick()
  tick('jump')
  for (let i = 0; i < delay; i++) tick()
  tick(press(wi, seq, 0, true))
  assert.equal(a.id, pose)
  const start = a.p.y
  for (let i = 0; i < 80 && !a.strikes; i++) tick('', idle.move)
  assert.ok(a.p.y - start > 20 && a.strikes && b.hp < b.maxHp, 'moving hit ' + pose)
  if (wi === 2 && pose === 338) assert.equal(a.damage, 7)
  end()
}
console.log('45 aerial trajectories, sword links and 6 running jump hits passed')

// Run the actual lock-on camera at three display rates around a fixed 60 Hz
// simulation. Trigger the kick before, during and just after a crossover.
const { g, el, key, press: tap } = await createClient(0, 2)
const angleStep = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
el('train').onclick()
let peakTurn = 0,
  peakEye = 0,
  peakBody = 0
for (const hz of [30, 60, 120]) {
  for (const [range, run, delay, high, free] of [
    [36, 6, 8, false, false],
    [96, 20, 21, false, false],
    [96, 20, 16, true, false],
    [96, 20, 8, true, true],
  ]) {
    tap('KeyT')
    if (!free) tap('KeyQ')
    assert.equal(g.isLocked, !free)
    g.b.reset(g.a.p.x, g.a.p.y + range, Math.PI)
    g.view(0, true)
    let heading = g.camera[0],
      takeoff,
      recovery = 0,
      lastHeight,
      struck = false
    const eye = g.eye.quaternion.clone()
    key('KeyW')
    for (let frame = 0; frame < hz * 2.5; frame++) {
      for (let i = Math.floor((frame * 60) / hz); i < Math.floor(((frame + 1) * 60) / hz); i++) {
        if (i === run) high ? key('Space') : tap('Space')
        if (g.a.jumps && takeoff === undefined) takeoff = i
        if (i === takeoff + delay) tap('KeyJ')
        if (i === takeoff + delay + 1) key('KeyW', false)
        const before = g.a.rig.group.rotation.z
        g.tick()
        const a = g.a
        if (a.id !== 338) continue
        const body = a.rig.group.rotation.z
        peakBody = Math.max(peakBody, angleStep(body, before))
        if (a.f >= 13) {
          assert.ok(angleStep(body, Math.PI - a.face) < 1e-6)
          struck = true
        }
        if (a.f === a.length && a.jumps) {
          const z = a.rig.bones[0].position.z
          if (recovery++) assert.ok(z < lastHeight, 'kick froze before touchdown')
          lastHeight = z
        }
      }
      g.view(1 / hz)
      const turn = angleStep(g.camera[0], heading)
      const spin = eye.angleTo(g.eye.quaternion)
      assert.ok(turn <= 5 / hz + 1e-6 && spin < 6.3 / hz, 'abrupt camera turn')
      if (hz === 60) {
        peakTurn = Math.max(peakTurn, turn)
        peakEye = Math.max(peakEye, spin)
      }
      eye.copy(g.eye.quaternion)
      heading = g.camera[0]
    }
    assert.ok(struck && !g.a.jumps)
    if (high || delay < 10) assert.ok(recovery > 2)
    // The lateral camera exchanges screen sides when the player vaults
    // over a locked target. The movement and attack bearing still reverse.
    const target = Math.atan2(g.b.p.x - g.a.p.x, g.b.p.y - g.a.p.y)
    if (g.isLocked) {
      assert.ok(angleStep(g.control().moveYaw, target) < 0.01)
      const d = Math.hypot(g.b.p.x - g.a.p.x, g.b.p.y - g.a.p.y)
      assert.ok(Math.abs(angleStep(heading, target) - Math.atan2(90, Math.max(28, d - 16))) < 0.02)
    } else assert.ok(angleStep(heading, g.control().aim) < 0.01)
  }
}
assert.ok(peakBody < 0.37)
console.log(
  'Air kick 30/60/120 Hz passed. Peak 60 Hz heading, camera and body steps (degrees)',
  [peakTurn, peakEye, peakBody].map((x) => ((x * 180) / Math.PI).toFixed(2)),
)
