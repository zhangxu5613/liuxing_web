import assert from 'node:assert/strict'
import * as api from './harness.mjs'
import { checkGround } from './ground-check.mjs'
const rows = checkGround(
  api,
  (r) => console.log(JSON.stringify(r)),
  process.argv.includes('--quick'),
)
console.log(
  'Ground check passed',
  rows.length,
  'actors',
  rows.reduce((n, r) => n + r.frames, 0),
  'pose samples',
  rows.reduce((n, r) => n + r.ramps, 0),
  'ramp samples',
)

// Exercise the normal combat sequence as well as isolated keyframes. Test
// both actors simultaneously and compare gameplay transforms after the draw.
const { drawGrounded, duel, idle } = api
for (let actor = 0; actor < rows.length; actor++) {
  const { a, b, step, end } = duel(0, 2, 24, actor, 1)
  const states = new Set()
  for (let tick = 0; tick < 175; tick++) {
    step(tick === 0 ? '@299' : '', b.prone ? { ...idle, guard: true } : idle, false)
    states.add(b.state)
    const rigs = [a.rig, b.rig]
    const nodes = rigs.flatMap((r) => [r.group, r.bones[0], r.bones[13], r.blade, r.tip])
    const before = nodes.map((n) => n.matrixWorld.clone())
    drawGrounded(rigs, () => {
      if (b.prone) {
        assert(b.rig.group.position.z > before[5].elements[14])
        // Even this landing point has a slight cross slope. Compare
        // against the tilt and the uniform, render-only costume scale.
        const model = b.rig.mesh
        const scale = b.rig.costume ? 32.87 / 42 : 1
        assert.deepEqual(model.scale.toArray(), [scale, scale, scale])
        const delta = model.matrixWorld.clone().multiply(before[5].clone().invert())
        for (let i = 6; i < nodes.length; i++) {
          const expected = before[i].clone().premultiply(delta)
          assert(
            expected.elements.every(
              (v, k) => Math.abs(nodes[i].matrixWorld.elements[k] - v) < 1e-7,
            ),
          )
        }
      }
    })
    for (let i = 0; i < nodes.length; i++) assert(nodes[i].matrixWorld.equals(before[i]))
  }
  for (const s of ['launch', 'down', 'rise']) assert(states.has(s), actor + ' missing ' + s)
  b.rig.group.position.set(0, 390, api.floor(0, 390) + 0.35)
  b.rig.group.rotation.z = 4
  b.rig.pose(113, 0, 0, true)
  const tip = b.rig.tip.matrixWorld.clone()
  assert.throws(
    () =>
      drawGrounded([b.rig], () => {
        assert(b.rig.group.rotation.x !== 0)
        throw Error('stop draw')
      }),
    /stop draw/,
  )
  assert(b.rig.tip.matrixWorld.equals(tip))
  end()
}
console.log('Live knockdowns, recovery, weapon transforms and interrupted draws passed')
