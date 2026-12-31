import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'
import { data, edition } from './harness.mjs'

assert.ok(edition === '9.07' || edition === '1.07')

// Recovery ticks measured from the first frame in the web simulation that
// enters `block` until the defender leaves that reaction pose. The attacker
// is stopped after the first impact so this measures one native collision,
// independently of follow-up AI attacks.
const profiles = {
  '9.07': {
    262: { base: 18, special: { 0: 20 } },
    279: { base: 18, special: { 0: 20 } },
    281: { base: 20 },
    295: { base: 32, special: { 5: 32 } },
    297: { base: 44 },
    230: { base: 18, special: { 0: 20 } },
    248: { base: 18, special: { 0: 20 } },
    315: { base: 38 },
    432: { base: 18, special: { 0: 20 } },
    407: { base: 18, special: { 0: 20 } },
    409: { base: 26 },
    461: { base: 18, special: { 0: 20, 8: 18 } },
  },
  '1.07': {
    262: { base: 29 },
    279: { base: 22 },
    281: { base: 22 },
    295: { base: 46, special: { 5: 46 } },
    297: { base: 82 },
    230: { base: 22 },
    248: { base: 22 },
    315: { base: 58 },
    432: { base: 22 },
    407: { base: 22 },
    409: { base: 35 },
    461: { base: 22, special: { 8: 22 } },
  },
}
const cases = [
  [0, 262], [1, 279], [1, 281], [2, 295], [2, 297], [3, 230],
  [4, 248], [5, 315], [6, 432], [7, 407], [7, 409], [8, 461],
]
const expected = profiles[edition]
let now = 1000
const { g, window, press, el } = await createClient(
  0, 2, 'localhost', false, new Map(), undefined, { now: () => now },
)
el('train').onclick()
const mouse = (button, down) => window.dispatchEvent(
  Object.assign(new window.Event(down ? 'mousedown' : 'mouseup'), { button }),
)
function tick() {
  now += 1000 / 60
  g.tick()
}
function expectedTicks(pose, defender) {
  const values = expected[pose]
  assert.ok(values, `missing ${edition} profile for pose ${pose}`)
  return values.special?.[defender] ?? values.base
}
function run(weapon, pose, defender) {
  press('KeyT')
  const { a, b } = g
  for (const [fighter, wi] of [[a, defender], [b, weapon]]) {
    fighter.wi = wi
    fighter.rig.equip(wi)
  }
  a.reset(0, 0, 0)
  b.reset(0, 24, Math.PI)
  g.alignCamera()
  const hp = a.hpUnits
  mouse(2, true)
  tick()
  assert.equal(a.state, 'guard', `${edition} defender ${defender} did not enter guard`)
  b.guardVariant = 0
  const ai = b.ai.bind(b)
  let first = true
  b.ai = (...args) => {
    const input = ai(...args)
    if (first) {
      input.command = '@' + pose
      first = false
    }
    return input
  }
  let contact = null
  for (let i = 0; i < 90 && a.state !== 'block'; i++) {
    tick()
    if (a.state === 'block') contact = i + 1
  }
  assert.ok(contact !== null, `${edition} no guard contact ${weapon}/${pose}/${defender}`)
  assert.equal(a.hpUnits, hp, `${edition} guard lost HP ${weapon}/${pose}/${defender}`)
  b.ai = () => ({ move: b.p.clone().set(0, 0, 0), aim: Math.PI })
  b.start('idle', b.rig.idle)
  const block = a.id
  mouse(2, false)
  let release = null
  for (let i = 1; i <= 120; i++) {
    tick()
    if (a.state !== 'block') {
      release = i
      break
    }
  }
  assert.equal(block, data.rules.guards[defender].poses[0],
    `${edition} wrong guard pose ${weapon}/${pose}/${defender}`)
  assert.equal(release, expectedTicks(pose, defender),
    `${edition} recovery ${weapon}/${pose}/${defender}`)
  return { weapon, pose, defender, block, contact, release, ms: Math.round(release * 1000 / 60) }
}
const rows = []
for (const [weapon, pose] of cases) {
  for (let defender = 0; defender < 9; defender++) rows.push(run(weapon, pose, defender))
}
const summary = Object.fromEntries([...new Set(cases.map(([, pose]) => pose))].map((pose) => [pose, expected[pose]]))
console.log(JSON.stringify({ edition, cases: rows.length, recoveries: summary }))
