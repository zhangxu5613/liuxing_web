import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

// A frontal 277 hit carries the resource's guardMove value of four units.
// This regression catches the old implementation, which multiplied the
// defender's authored root track by four and produced a sixteen-unit slide.
const edition = process.env.METEOR_EDITION || '9.07'
let now = 1000
const { g, window, press, el } = await createClient(
  0, 2, 'localhost', false, new Map(), undefined, { now: () => now },
)
el('train').onclick()
const mouse = (button, down) => window.dispatchEvent(
  Object.assign(new window.Event(down ? 'mousedown' : 'mouseup'), { button }),
)
const tick = () => { now += 1000 / 60; g.tick() }
press('KeyT')
const { a, b } = g
a.wi = 1
b.wi = 0
a.rig.equip(0)
b.rig.equip(0)
a.reset(0, 0, 0)
b.reset(0, 24, Math.PI)
g.alignCamera()
mouse(2, true)
tick()
assert.equal(a.state, 'guard', `${edition} defender did not enter guard`)
b.guardVariant = 0
const ai = b.ai.bind(b)
let first = true
b.ai = (...args) => {
  const input = ai(...args)
  if (first) {
    input.command = '@277'
    first = false
  }
  return input
}
for (let i = 0; i < 90 && a.state !== 'block'; i++) tick()
assert.equal(a.state, 'block', `${edition} 277 did not contact guard`)
const enter = a.p.clone()
b.ai = () => ({ move: b.p.clone().set(0, 0, 0), aim: Math.PI })
b.start('idle', b.rig.idle)
mouse(2, false)
for (let i = 0; i < 120 && a.state === 'block'; i++) tick()
assert.notEqual(a.state, 'block', `${edition} 277 guard never recovered`)
const slide = a.p.distanceTo(enter)
assert.ok(slide <= 4.1, `${edition} guard slide ${slide.toFixed(3)} exceeds authored 4`)
console.log(JSON.stringify({ edition, pose: a.id, slide: Number(slide.toFixed(3)) }))
