// Replay each distinct Windows input schedule, including the order of
// simultaneous edges. The fixture is evidence only and isn't bundled.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'
import { edition } from '../harness.mjs'

assert.equal(edition, '9.07')
const cases = JSON.parse(readFileSync(new URL('./takeoff.json', import.meta.url)))
let now = 10000, stable = 0, trials = 0, modal = 0
const misses = []
for (let w = 0; w < 9; w++) {
  const { g, el, key, press, window } = await createClient(
    0, w, 'localhost', false, new Map(), undefined, { now: () => now },
  )
  el('train').onclick()
  if (w === 2) {
    // Move for 240 ms, release, wait 680 ms. The two actors are
    // compressed during the run and ease apart only after contact.
    press('KeyT')
    const { a, b } = g
    const gap = () => a.p.x - b.p.x
    const advance = (ticks) => {
      for (let i = 0; i < ticks; i++) {
        now += 1000 / 60
        g.tick()
      }
    }
    a.reset(395.651, 380.604, -Math.PI / 2)
    b.reset(371.651, 380.604, Math.PI / 2)
    g.alignCamera()
    key('KeyW', true)
    advance(15)
    key('KeyW', false)
    assert.ok(gap() < 18, [gap(), a.state, a.id, a.p.x, b.p.x].join(' '))
    const restore = [a.checkpoint(), b.checkpoint()]
    advance(41)
    const settled = gap()
    assert.ok(settled > 22 && settled <= 24)
    advance(70)
    for (const reset of restore) reset()
    advance(41)
    assert.ok(Math.abs(gap() - settled) < 1e-6)
    a.reset(395.651, 380.604, -Math.PI / 2)
    b.reset(379.651, 380.604, Math.PI / 2)
    advance(41)
    assert.equal(gap(), 16)
  }
  for (const [, keys, outcomes] of cases.filter(([weapon]) => weapon === w)) {
    press('KeyT')
    const { a, b } = g
    a.reset(395.651, 380.604, -Math.PI / 2)
    b.reset(371.651, 380.604, Math.PI / 2)
    g.alignCamera()
    a.rage = 100
    let first, edge = 0
    const start = now + 100
    for (let tick = 0; tick <= 165; tick++) {
      const ms = tick * 1000 / 60
      while (edge < keys.length && keys[edge][0] <= ms + 1e-5) {
        const [at, event] = keys[edge++]
        now = start + at
        const down = event.startsWith('+')
        const k = event.slice(1)
        if (k === '!') {
          const click = new window.Event(down ? 'mousedown' : 'mouseup')
          window.dispatchEvent(Object.assign(click, { button: 0 }))
        } else key(k === 'spc' ? 'Space' : 'Key' + k.toUpperCase(), down)
      }
      now = start + ms
      g.tick()
      if (a.state === 'attack') first ??= a.id
      if (tick > 26 && !a.jumps && a.free) break
    }
    assert.equal(edge, keys.length)
    const damage = 2000 - b.hpUnits
    const match = outcomes.find(([id, hp]) => first === id && hp === damage)
    if (!match) misses.push({ w, keys, first, damage, outcomes })
    if (outcomes.length === 1) stable++
    if (match && match[2] === outcomes[0][2]) modal++
    for (const [, , count] of outcomes) trials += count
  }
}
console.log({ trials, schedules: cases.length, stable, modal, unseen: misses.length })
assert.equal(trials, 344)
assert.equal(cases.length, 108)
assert.deepEqual(misses, [])
