import assert from 'node:assert/strict'
import { data, drawGrounded, Rig, V, floor } from './harness.mjs'

const id = data.people.findIndex(person => person.costume)
if (id < 0) {
  console.log('Optional costume not installed')
} else {
  const a = new Rig(id), b = new Rig(id), yan = new Rig(data.names.indexOf('冷燕'))
  for (const rig of [a, b, yan]) {
    rig.group.position.set(0, 0, floor(0, 0) + 0.35)
    rig.equip(2)
    rig.pose(rig.idle, 10, 0, true)
  }
  function height(rig) {
    const mesh = rig.costume ?? rig.mesh
    const { index } = mesh.geometry
    const v = new V()
    let low = Infinity, high = -Infinity
    for (const i of new Set(index.array)) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)
      high = Math.max(high, v.z)
      low = Math.min(low, v.z)
    }
    return high - low
  }
  const bone = rig => rig.costume.skeleton.bones.find(j => j.name === 'costume-150')
  const tick = 1 / 60
  assert.equal(a.costume.skeleton.bones.length, 62)
  assert.notEqual(a.costume.skeleton, b.costume.skeleton)
  let boot, top
  drawGrounded([a, b, yan], () => {
    boot = height(yan)
    top = height(a)
    assert.ok(Math.abs(boot - top) < 0.1, [boot, top].join('/'))
  }, tick)
  const rest = bone(a).quaternion.clone()
  const start = a.group.position.z
  let peak = 0
  for (let i = 0; i < 165; i++) {
    a.group.position.z = start + (i < 24 ? 20 * Math.sin(Math.PI * i / 24) : 0)
    a.group.updateMatrixWorld(true)
    const before = a.tip.matrixWorld.clone()
    drawGrounded([a], () => {
      const deviation = rest.angleTo(bone(a).quaternion)
      peak = Math.max(deviation, peak)
      assert.ok(Number.isFinite(deviation))
    }, tick)
    assert.ok(before.equals(a.tip.matrixWorld))
    assert.equal(a.mesh.scale.x, 1)
  }
  assert.ok(peak > 0.01 && peak < 0.12)
  assert.ok(rest.angleTo(bone(a).quaternion) < 0.0005)
  assert.ok(rest.angleTo(bone(b).quaternion) < 1e-6)
  console.log('Idle heights', boot, top, 'spring peak (radians)', peak)
  for (const rig of [a, b, yan]) rig.dispose()
}
