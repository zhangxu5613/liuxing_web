import assert from 'node:assert/strict'
import { createClient } from '../game-client.mjs'
import { edition, weapons } from '../harness.mjs'

const dt = 1000 / 60
let now = 0
const rows = []

async function replay(client, w, delay) {
  const { g, key, window } = client
  const { a, b } = g
  a.reset(395.65, 380.6, -Math.PI / 2)
  b.reset(371.65, 380.6, Math.PI / 2)
  g.alignCamera()
  if (!g.isLocked) key('KeyQ')
  const start = now + 450
  const click = (type) => window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
  const events = [
    [0, () => key('Space', true)],
    [81, () => key('Space', false)],
    [81 + delay, () => click('mousedown')],
    [81 + delay + 72, () => click('mouseup')],
    [0, () => key('KeyW', true)],
    [400, () => key('KeyW', false)],
  ].sort(([x], [y]) => x - y)
  let attack
  let peak = 0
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
    if (!attack && a.state === 'attack') attack = { id: a.id, jump: a.jump }
    if (!events.length && !a.jumps && a.free && t > 220) break
  }
  assert.ok(attack, `${weapons[w].name}/${edition}/${delay} 未出招`)
  assert.ok(Number.isFinite(peak), `${weapons[w].name}/${edition}/${delay} 高度无效`)
  if (edition === '9.07' && delay <= 90)
    assert.ok(peak < 0.1, `${weapons[w].name}/${edition}/${delay} 短窗口异常升空 ${peak}`)
  if (delay >= 120)
    assert.ok(peak > 0 && peak < 60, `${weapons[w].name}/${edition}/${delay} 高度异常 ${peak}`)
  return { weapon: weapons[w].name, edition, delay, id: attack.id, jump: attack.jump, peak }
}

for (let w = 0; w < weapons.length; w++) {
  const client = await createClient(0, w, 'localhost', false, new Map(), undefined, { now: () => now })
  client.el('train').onclick()
  for (const delay of [50, 90, 120, 150, 200]) rows.push(await replay(client, w, delay))
}

console.log(`${edition} ${rows.length} moving jump+A checks passed`)
console.log(JSON.stringify(rows))
