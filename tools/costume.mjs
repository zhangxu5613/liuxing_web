import assert from 'node:assert/strict'
import { data, clipFor, drawGrounded, Rig, V, floor } from './harness.mjs'

const ids = data.people.flatMap((person, i) => person.costume ? [i] : [])
if (!ids.length) console.log('Optional costumes not installed')
for (const id of ids) {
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
  const skin = a.costume.geometry
  const panel = skin.userData.panel
  const other = b.costume.geometry.attributes.position.array
  const positions = skin.attributes.position.array
  assert.notEqual(positions, other)
  if (data.names[id] === '哪吒.白') {
    assert.equal(id, data.names.indexOf('哪吒') + 1)
    assert.equal(skin.groups.length, 4)
    assert.equal(skin.groups.reduce((sum, g) => sum + g.count, 0), skin.index.count)
    assert.equal(panel[1] - panel[0], 1172)
    assert.ok(data.textures['nezha-satin.webp'] && data.textures['nezha-trim.webp'])
    // The head and braids share a material with the moving ornaments.
    // Compare with the shipped bind mesh to catch a whole-body rescale
    // or applying the head fit twice when the second player spawns.
    const raw = new Float32Array(Uint8Array.from(atob(data.people[id].costume.position),
      c => c.charCodeAt(0)).buffer)
    const bindHead = new V().setFromMatrixPosition(a.costume.skeleton.boneInverses[13].clone().invert())
    const restPoint = new V()
    let fitted = 0
    for (const i of new Set(skin.index.array.subarray(0, skin.groups[0].count))) {
      restPoint.fromArray(raw, i * 3).sub(bindHead)
      const factor = skin.attributes.skinIndex.getX(i) !== 13 ? 1 :
        restPoint.z >= -1 ? 1.21 : restPoint.z <= -7 ? 1 : null
      if (factor == null) continue
      const expected = restPoint.multiplyScalar(factor).add(bindHead)
      assert.ok(expected.distanceTo(new V().fromArray(positions, i * 3)) < 0.001)
      assert.ok(expected.distanceTo(new V().fromArray(other, i * 3)) < 0.001)
      if (factor > 1) fitted++
    }
    assert.ok(fitted > 100)
    const w = skin.attributes.skinWeight.array
    for (let j = 0; j < w.length; j += 4)
      assert.equal(w[j] + w[j + 1] + w[j + 2] + w[j + 3], 255)
  }
  const rest = bone(a).quaternion.clone()
  const start = a.group.position.z
  let peak = 0, skirtPeak = 0
  for (let i = 0; i < 165; i++) {
    a.group.position.z = start + (i < 24 ? 20 * Math.sin(Math.PI * i / 24) : 0)
    a.group.updateMatrixWorld(true)
    const before = a.tip.matrixWorld.clone()
    drawGrounded([a], () => {
      const deviation = rest.angleTo(bone(a).quaternion)
      peak = Math.max(deviation, peak)
      assert.ok(Number.isFinite(deviation))
      if (panel) {
        let swing = 0
        for (let k = panel[0]*3; k < panel[1]*3; k++)
          swing = Math.max(swing, Math.abs(positions[k] - other[k]))
        skirtPeak = Math.max(skirtPeak, swing)
        if (i === 164) assert.ok(swing < 0.002)
      }
    }, tick)
    assert.ok(before.equals(a.tip.matrixWorld))
    assert.equal(a.mesh.scale.x, 1)
  }
  assert.ok(peak > 0.01 && peak < 0.12)
  assert.ok(rest.angleTo(bone(a).quaternion) < 0.0005)
  assert.ok(rest.angleTo(bone(b).quaternion) < 1e-6)
  if (panel) {
    assert.ok(skirtPeak > 0.02 && skirtPeak < 1.5)
    // No stale movement from an earlier life or from another player's skin.
    a.group.position.x += 200
    a.group.updateMatrixWorld(true)
    drawGrounded([a], () => assert.deepEqual(positions, other), tick)
  }
  for (let wi = 0; wi < 9; wi++) {
    a.equip(wi)
    a.pose(a.idle, 0, 0, true)
    const grip = a.tip.matrixWorld.clone()
    drawGrounded([a], () => {
      assert.ok(Number.isFinite(height(a)))
    }, tick)
    assert.ok(grip.equals(a.tip.matrixWorld))
  }
  if (data.names[id] === '哪吒.白') {
    const [base, width, rings] = data.people[id].costume.neck
    assert.equal(base + width * rings, skin.attributes.position.count)
    assert.equal(skin.attributes.skinIndex.getX(base), 11)
    assert.equal(skin.attributes.skinIndex.getX(base + (rings - 1) * width), 13)
    const point = new V(), previous = new V()
    let samples = 0, longest = 0
    for (const pose of Object.keys(data.moves).map(Number)) {
      const clip = clipFor(id, pose)
      const end = clip.end - clip.start
      for (const frame of [0, end / 2, end]) {
        a.pose(pose, frame, tick, true)
        drawGrounded([a], () => {
          for (let side = 0; side < width; side += width / 8) {
            for (let i = 0; i < rings; i++) {
              a.costume.getVertexPosition(base + i * width + side, point)
              if (i) longest = Math.max(longest, previous.distanceTo(point))
              previous.copy(point)
            }
          }
          samples++
        }, tick)
      }
    }
    assert.ok(longest > 0 && longest < 1.5, 'neck stretched ' + longest)
    console.log('White neck', samples, 'poses sampled, max segment', longest)
  }
  console.log(data.names[id], 'idle heights', boot, top, 'spring angle', peak, 'panel', skirtPeak)
  for (const rig of [a, b, yan]) rig.dispose()
}
