import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'
import { edition } from '../harness.mjs'

assert.equal(edition, '9.07')
const samples = JSON.parse(readFileSync(new URL('keys.json', import.meta.url)))
assert.equal(samples.length, 202)
const clock = {
  time: 1000,
  now() {
    return this.time
  },
}
const mismatches = []
let airChecks = 0
for (let w = 0; w < 9; w++) {
  const { g, el, window, key, press } = await createClient(
    0,
    w,
    'localhost',
    false,
    new Map(),
    undefined,
    clock,
  )
  el('train').onclick()
  for (const sample of samples.filter((s) => s.w === w)) {
    const { name, keys, ms, poses, spawn } = sample
    const air = /^(air|high)_/.test(name)
    const reference = poses.map((p) => p[1])
    let baseline
    for (const fps of [60, 30, 144]) {
      press('KeyT')
      const { a, b } = g
      const [x, y, u, v] = spawn
      a.reset(x, y, Math.atan2(u - x, v - y))
      b.reset(u, v, Math.PI / 2)
      g.alignCamera()
      a.spare = -1
      a.rage = 100
      const observed = []
      const tick = a.tick.bind(a)
      a.tick = (input, other) => {
        const prev = a.id
        tick(input, other)
        if (a.state === 'attack' && prev !== a.id) observed.push(a.id)
      }
      let i = 0
      const start = clock.time + 100
      // Compare the first attack for jump timing. For longer routes allow
      // the final click to resolve even if it landed between two renders.
      const end = air ? keys.at(-1)[0] + 260 : ms + 120
      for (let f = 1; (1000 * f) / fps <= end; f++) {
        const render = (1000 * f) / fps
        while (i < keys.length && keys[i][0] <= render + 1e-6) {
          const [t, event] = keys[i++]
          const code = event.slice(1),
            down = event[0] === '+'
          clock.time = start + t
          if (code === '!') {
            const mouse = new window.Event(down ? 'mousedown' : 'mouseup')
            window.dispatchEvent(Object.assign(mouse, { button: 0 }))
          } else key(code === 'spc' ? 'Space' : 'Key' + code.toUpperCase(), down)
        }
        clock.time = start + render
        g.advanceCombat(1 / fps)
      }
      assert.equal(i, keys.length, name)
      const route = air ? observed.slice(0, 1) : observed
      baseline ??= route
      assert.deepEqual(route, baseline, name + ' @ ' + fps)
      if (air) {
        assert.equal(route[0], reference[0], name)
        airChecks++
      }
    }
    if (air) continue
    // The native client can miss a very short tap and some trials are
    // deliberately outside its window. Report both directions of disagreement.
    if (String(baseline) !== String(reference)) mismatches.push({ name, reference, web: baseline })
    if (name.startsWith('chain_')) {
      const wanted = [
        [270, 271],
        [279, 287],
        [295, 303],
        [240, 239],
        [248, 343],
        [315, 319],
        [432, 431],
        [407, 413],
        [461, 526],
      ]
      assert.deepEqual(baseline.slice(0, 2), wanted[w], name)
    }
    if (name.startsWith('edge_7')) assert.deepEqual(baseline.slice(0, 2), [412, 420], name)
    if (name.startsWith('phase_6') && reference.includes(456))
      assert.ok(baseline.includes(456), name)
    if (w === 2 && reference.includes(375) && reference.includes(309))
      assert.ok(baseline.includes(309), name)
    if (name === 'late_2_2980') assert.ok(!baseline.includes(309), name)
    if (name.startsWith('phase_5')) assert.deepEqual(baseline, reference, name)
  }
}
assert.equal(airChecks, 405)
console.log(
  JSON.stringify({ samples: samples.length, airChecks, renderRates: [30, 60, 144], mismatches }),
)
