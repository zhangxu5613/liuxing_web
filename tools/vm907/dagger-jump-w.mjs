import assert from 'node:assert/strict'
import { createClient } from '../game-client.mjs'

const dt = 1000 / 60
const old = process.env.METEOR_EDITION === '1.07'
let now = 0
const client = await createClient(0, 4, 'localhost', false, new Map(), undefined, { now: () => now })
const { g, el, key, window } = client
el('train').onclick()

async function replay({ hold, delay, w = 'none' }) {
  const { a, b } = g
  a.reset(395.65, 380.6, -Math.PI / 2)
  b.reset(371.65, 380.6, Math.PI / 2)
  g.alignCamera()
  if (!g.isLocked) key('KeyQ')
  const start = now + 450
  const click = (type) => window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
  const events = [
    [0, () => key('Space', true)],
    [hold, () => key('Space', false)],
    [hold + delay, () => click('mousedown')],
    [hold + delay + 72, () => click('mouseup')],
  ]
  if (w === 'same') {
    events.push([0, () => key('KeyW', true)], [400, () => key('KeyW', false)])
  } else if (w === 'short') {
    events.push([0, () => key('KeyW', true)], [100, () => key('KeyW', false)])
  }
  events.sort((x, y) => x[0] - y[0])
  let attack
  let peak = 0
  const hp = b.hpUnits
  for (let tick = 0; tick <= 180; tick++) {
    const t = tick * dt
    while (events.length && events[0][0] <= t + 1e-6) {
      const [offset, action] = events.shift()
      now = start + offset
      action()
    }
    now = start + t
    g.tick()
    peak = Math.max(peak, a.jump)
    if (!attack && a.state === 'attack') attack = { id: a.id, jump: a.jump, at: t }
    if (!events.length && !a.jumps && a.free && t > 220) break
  }
  return {
    w,
    hold,
    delay,
    id: attack?.id ?? null,
    attackJump: attack?.jump ?? null,
    peak,
    damage: hp - b.hpUnits,
    gap: a.p.distanceTo(b.p),
  }
}

const rows = []
for (const sample of [
  { hold: 81, delay: 50, w: 'same', id: 250, oldIds: [245, 250], minDamage: 0, maxPeak: 1, oldMaxPeak: 15 },
  { hold: 81, delay: 90, w: 'same', id: 245, minDamage: 0, maxPeak: 1, oldMaxPeak: 30 },
  { hold: 81, delay: 120, w: 'same', id: 245, minDamage: 0, maxPeak: 16, oldMaxPeak: 35 },
  { hold: 81, delay: 150, w: 'same', id: 245, minDamage: 0, maxPeak: 22, oldMaxPeak: 45 },
  { hold: 81, delay: 200, w: 'same', id: 245, minDamage: 0, maxPeak: 37, oldMaxPeak: 55 },
]) {
  const row = await replay(sample)
  rows.push(row)
  const expectedId = old ? sample.oldIds ?? sample.oldId ?? sample.id : sample.id
  if (Array.isArray(expectedId)) assert.ok(expectedId.includes(row.id), `${sample.w} ${sample.hold}/${sample.delay} pose ${row.id}`)
  else assert.equal(row.id, expectedId, `${sample.w} ${sample.hold}/${sample.delay} pose`)
  assert.ok(row.damage >= sample.minDamage, `${sample.w} ${sample.hold}/${sample.delay} damage`)
  const maxPeak = old ? 60 : sample.maxPeak
  if (maxPeak != null) assert.ok(row.peak <= maxPeak, `${sample.w} peak ${row.peak}`)
}

console.log(JSON.stringify(rows, null, 2))
