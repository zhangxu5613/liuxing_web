import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

// Dispatch actual key/mouse edges at millisecond offsets between renders.
// Run the same fixed-step sampler as the browser, including catch-up frames.
let now = 1000
const { g, el, key, press, window } = await createClient(
  0,
  8,
  'localhost',
  false,
  new Map(),
  undefined,
  { now: () => now },
)
el('train').onclick()
let trials = 0
function fly(
  fps,
  phase,
  { gap = 700, spacing = 110, delay = 105, lead = 54, hold = 560, single = false } = {},
) {
  const events = []
  function tap(ms, code, duration) {
    events.push([ms, code, true], [ms + duration, code, false])
  }
  tap(0, 'Space', 183)
  for (let j = 0; j < 2; j++) {
    const hit = 475 + j * gap
    const direction = j ? 'KeyD' : 'KeyA'
    if (!j || !single) tap(hit - delay - spacing, direction, Math.min(50, spacing / 2))
    tap(hit - delay, direction, delay + 10)
    tap(hit - (j ? lead : 54), 'Space', j ? lead + 620 : 54 + hold)
    tap(hit, j ? 'Mouse0' : 'KeyJ', 38)
  }
  events.sort((a, b) => a[0] - b[0])
  press('KeyT')
  const start = now + 100
  const poses = []
  let previous = 0,
    rises = 0
  for (let frame = 0; previous < gap + 1210; frame++) {
    const t = phase + (frame * 1000) / fps
    while (events.length && events[0][0] <= t + 1e-6) {
      const [ms, code, down] = events.shift()
      now = start + ms
      if (code === 'Mouse0') {
        const type = down ? 'mousedown' : 'mouseup'
        window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
      } else key(code, down)
    }
    now = start + t
    const last = g.a.id
    g.advanceCombat((t - previous) / 1000)
    previous = t
    if (last !== g.a.id && g.a.state === 'attack') poses.push(g.a.id)
    if ([531, 532].includes(last) && g.a.state === 'air' && g.a.vz > 0) {
      rises++
      g.hud()
      assert.match(el('cast').textContent, /忍刀飞天/)
    }
  }
  trials++
  return { poses, rises }
}

for (const fps of [30, 60, 120, 144]) {
  for (const phase of [0, 5, 11, 15]) {
    function check(options, expected = 2) {
      const { poses, rises } = fly(fps, phase, options)
      const context = JSON.stringify({ fps, phase, options, poses, rises })
      if (expected === 2) assert.deepEqual(poses, [532, 531], context)
      if (options.single) assert.ok(!poses.includes(531), context)
      assert.equal(rises, expected, context)
    }
    // At 650–750 ms the first D arrives before the left shift ends.
    for (const gap of [650, 675, 700, 733, 750, 767, 800, 850, 1000, 1100]) check({ gap })
    for (const spacing of [24, 60, 90, 130, 180, 235, 295]) check({ gap: 770, spacing, delay: 85 })
    for (const lead of [2, 15, 55, 90, 110, 124]) check({ gap: 900, lead })
    for (const lead of [160, 205]) check({ gap: 900, lead }, 1)
    check({ gap: 600, lead: 42, hold: 534 })
    check({ gap: 630, hold: 540 })
    check({ gap: 720, single: true }, 1)
    check({ gap: 820, hold: 490 }, 0)
    check({ gap: 820, hold: 520 }, 0)
  }
}
console.log(trials, 'ninja flight timing checks at 30/60/120/144 FPS passed')
