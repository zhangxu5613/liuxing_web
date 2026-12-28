// Original 9.07.16 input schedules, expressed in 60 Hz ticks. Dispatch
// real key/button edges through the client, without forcing the next pose.
import assert from 'node:assert/strict'
import { createClient } from '../game-client.mjs'

const hammerHits = [[566, 41], [566, 41], [316, 83]]
const checks = [
  // Weapon, route, [key, down tick, held ticks], damage events (tenths of HP), spare.
  [
    0, [269, 560],
    [['A', 0, 2], ['!', 4], ['A', 58, 2], ['D', 63, 2], ['!', 67]],
    [[269, 57], [560, 127], [560, 127]],
  ],
  // The late kick still plays. Only the first and third poses debit HP.
  [
    4, [248, 249, 250],
    [['!', 0], ['!', 21], ['W', 39, 2], ['!', 43]],
    [[248, 35], [250, 48]],
  ],
  [
    4, [255, 251],
    [['D', 0, 4], ['!', 6], ['W', 47, 4], ['!', 53]],
    [[255, 39], [251, 57]],
  ],
  [
    5, [566, 316],
    [['A', 0], ['D', 2], ['W', 4], ['!', 6], ['W', 53], ['!', 55]],
    hammerHits,
  ],
  [
    5, [566, 316],
    [['A', 0, 2], ['D', 5, 2], ['W', 10, 2], ['!', 14], ['W', 96, 2], ['!', 100]],
    hammerHits,
  ],
  [
    5, [566, 316],
    [['A', 0, 4], ['D', 8, 4], ['W', 16, 4], ['!', 22], ['W', 142, 4], ['!', 148]],
    hammerHits,
  ],
  [
    7, [413, 238],
    [['D', 0, 4], ['D', 8, 4], ['!', 14], ['A', 32, 4], ['!', 38]],
    [[413, 20]], 3,
  ],
]
let time = 10000
const clock = { now: () => time }
for (const weapon of new Set(checks.map(([w]) => w))) {
  const { g, el, press, key, window } = await createClient(
    0, weapon, 'localhost', false, new Map(), undefined, clock,
  )
  el('train').onclick()
  for (const [w, route, keys, expected, spare = -1] of checks) {
    if (w !== weapon) continue
    press('KeyT')
    const { a, b } = g
    a.spare = spare
    a.reset(395.651, 380.604, -Math.PI / 2)
    b.reset(371.651, 380.604, Math.PI / 2)
    a.rage = 100
    g.alignCamera()
    const poses = [], hits = []
    const start = time + 100
    for (let tick = 0; tick < keys.at(-1)[1] + 180; tick++) {
      time = start + tick * 1000 / 60
      for (const [code, down, held = 1] of keys) {
        if (tick !== down && tick !== down + held) continue
        if (code === '!') {
          const event = new window.Event(tick === down ? 'mousedown' : 'mouseup')
          window.dispatchEvent(Object.assign(event, { button: 0 }))
        } else key('Key' + code, tick === down)
      }
      const before = b.hpUnits
      g.tick()
      if (a.state === 'attack' && a.id !== poses.at(-1)) poses.push(a.id)
      if (b.hpUnits < before) hits.push([a.id, before - b.hpUnits])
    }
    assert.deepEqual(poses, route)
    assert.deepEqual(hits, expected, route.join(' → '))
  }
}
console.log(checks.length + ' 9.07 physical input and HP traces passed')
