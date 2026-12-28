// Exercise the actual training inputs, including movement before the click.
import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

let time = 10000
const { g, el, press, key, window } = await createClient(
  0, 4, 'localhost', false, new Map(), undefined, { now: () => time },
)
el('train').onclick()
function pass(distance, delay, guard, mouse) {
  time += 500
  press('KeyT')
  const { a, b } = g
  a.reset(395.651, 380.604, -Math.PI / 2)
  b.reset(395.651 - distance, 380.604, Math.PI / 2)
  g.alignCamera()
  if (!g.isLocked) press('KeyQ')
  assert.ok(g.isLocked)
  if (guard) press('KeyN')
  const hits = []
  let seen = false
  for (let tick = 0; tick < 100; tick++) {
    time += 1000 / 60
    if (tick === 0) key('KeyD')
    if (tick === delay + 1) key('KeyD', false)
    if (tick === delay || tick === delay + 1) {
      const down = tick === delay
      if (mouse) {
        const event = new window.Event(down ? 'mousedown' : 'mouseup')
        window.dispatchEvent(Object.assign(event, { button: 0 }))
      } else key('KeyJ', down)
    }
    const hp = b.hpUnits
    g.tick()
    if (tick === 2 && guard) assert.equal(b.state, 'guard')
    if (a.state === 'attack') {
      assert.equal(a.id, 255)
      seen = true
    }
    if (hp !== b.hpUnits) hits.push(hp - b.hpUnits)
  }
  if (guard) press('KeyN')
  assert.ok(seen)
  return hits
}
let trials = 0
for (const guard of [false, true]) {
  for (const mouse of [false, true]) {
    for (const distance of [7, 10, 14, 18, 24, 36, 80]) {
      for (const delay of [0, 3, 6, 9]) {
        const hits = pass(distance, delay, guard, mouse)
        const label = [guard, mouse, distance, delay].join('/')
        if (distance === 80) assert.deepEqual(hits, [], label)
        else {
          // Two separate POS windows. Neither may debit the same hit twice.
          assert.ok(hits.length >= 1 && hits.length <= 2, label)
          assert.ok(hits.every((hp) => hp === 39), label)
          if (!guard && [14, 18].includes(distance)) assert.equal(hits.length, 1, label)
          if (distance >= 24) assert.equal(hits.length, 2, label)
        }
        trials++
      }
    }
  }
}
console.log(trials, 'locked D + click / J trials against standing and guarding targets passed')
