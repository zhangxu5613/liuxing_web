import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Directions, DroppedWeapons, chainTarget, duel, edition, floor, listFor, scene, weapons } from './harness.mjs'

const vm = JSON.parse(readFileSync('tools/vm907/gear.json'))
const original = edition === '9.07'
const initial = scene.children.length
assert.equal(vm.drop.length, 26)
assert.equal(new Set(vm.fist.map((r) => r.side + r.reserve)).size, 16)

for (const trial of vm.fist) {
  const { side, reserve, poses, damageUnits, delayMs } = trial
  const { a, b, step, end } = duel(0, 7, 24)
  a.spare = reserve
  const dir = new Directions()
  dir.push(side[0], 0)
  dir.release(side[0])
  dir.push(side[1], 140)
  const log = [], damage = []
  for (let n = 0; n < 130; n++) {
    const click = !n || n === Math.round(delayMs * 0.06)
    const prior = a.state === 'attack' ? a.id : 0
    const button = click ? dir.take(195 + n / 0.06, '', a.wi, false, prior, a.rig.form).command : ''
    const hp = b.hpUnits
    step(button, undefined, false)
    if (hp !== b.hpUnits) damage.push(hp - b.hpUnits)
    if (a.state === 'attack' && log.at(-1) !== a.id) log.push(a.id)
    assert.deepEqual([a.wi, a.spare, a.rig.weapon], [reserve, 7, reserve])
  }
  const tag = side + ' → ' + weapons[reserve].name
  assert.deepEqual(log, poses, tag)
  if (original) assert.deepEqual(damage, damageUnits, tag)
  end()
}
for (const pose of [412, 413]) {
  for (const spare of [2, -1]) {
    const { a, b, step, end } = duel(0, 7, 54)
    a.spare = spare
    for (let i = 0; i < 45; i++) step(i ? '' : '@' + pose, undefined, false)
    assert.equal(b.hpUnits, 2000)
    assert.equal(a.wi, spare === -1 ? 7 : spare)
    assert.equal(a.spare, spare === -1 ? -1 : 7)
    end()
  }
}
{
  const { b, step, end } = duel(0, 8, 24)
  for (let i = 0; i < 60; i++) step(i ? '' : 'light', undefined, false)
  if (original) assert.equal(b.hpUnits, 1975)
  end()
}
// Separately exercise the ground ACT edges with the drawn weapon's input
// table. This checks transitions, not whether each button guarantees damage.
let links = 0
for (const from of [412, 413]) {
  for (let wi = 0; wi < weapons.length; wi++) {
    const table = [['', weapons[wi].light[0]], ...listFor(wi, 0)]
    for (const [seq, request] of table) {
      const target = chainTarget(from, request)
      if (!target) continue
      const { a, step, end } = duel(0, 7, 24)
      a.spare = wi === 7 ? -1 : wi
      a.rage = 100
      for (let i = 0; i < 12; i++) step(i ? '' : '@' + from, undefined, false)
      const dir = new Directions()
      for (let n = 0; n < seq.length; n++) {
        dir.push(seq[n], 45 * n)
        dir.release(seq[n])
      }
      const { command } = dir.take(195, '', a.wi, false, a.id, a.rig.form)
      for (let i = 0; i < 24 && a.id === from; i++) step(i ? '' : command, undefined, false)
      assert.equal(a.id, target, [from, weapons[wi].name, seq, command].join(' → '))
      end()
      links++
    }
  }
}
assert.equal(links, original ? 196 : 178)
const drops = new DroppedWeapons()
{
  const { a, b, end } = duel(0, 2, 80)
  a.emit = (kind, event) => { if (kind === 'drop') drops.throw(event) }
  a.equip('drop')
  for (let t = 1; t < 52 + 599; t++) drops.step(a, b)
  const restore = drops.checkpoint()
  drops.step(a, b)
  drops.draw()
  const before = scene.children.length
  assert.ok(drops.state, 'still present 599 ticks after landing')
  b.spare = -1
  drops.step(a, b)
  drops.draw()
  assert.equal(drops.state, '', 'expires 600 ticks after landing')
  assert.equal(scene.children.length, before - 1)
  assert.equal(b.spare, -1, 'expired item cannot be claimed')
  restore()
  drops.step(a, b)
  assert.equal(b.spare, 4, 'last frame pickup after rollback')
  drops.clear()
  end()
}
for (const { distance, pickupMs } of vm.drop) {
  const { a, b, end } = duel(0, 2, distance)
  a.emit = (kind, event) => { if (kind === 'drop') drops.throw(event) }
  b.spare = -1
  a.equip('drop')
  assert.deepEqual([a.wi, a.spare], [2, -1])
  for (let t = 1; t <= 120; t++) {
    drops.step(a, b)
    if (t <= 48) assert.equal(b.spare, -1)
  }
  assert.equal(b.spare, pickupMs ? 4 : -1, 'drop distance ' + distance)
  assert.equal(!drops.state, !!pickupMs)
  drops.clear()
  end()
}
{
  const { a, b, end } = duel(0, 2, 80)
  a.emit = (kind, event) => { if (kind === 'drop') drops.throw(event) }
  a.spare = 1
  a.equip('drop')
  for (let i = 0; i < 60; i++) drops.step(a, b)
  assert.ok(drops.state, 'full reserve cannot claim the item')
  b.spare = -1
  drops.step(a, b)
  assert.equal(b.spare, -1, 'already equipped')
  const y = b.p.y
  a.p.set(0, y, floor(0, y))
  b.wi = 4
  b.rig.equip(4)
  drops.draw()
  const snapshot = drops.checkpoint(), before = scene.children.length
  drops.step(b, a)
  assert.deepEqual([a.spare, b.spare], [-1, 1])
  drops.draw()
  assert.equal(scene.children.length, before - 1)
  snapshot()
  b.spare = -1
  drops.draw()
  assert.equal(scene.children.length, before)
  drops.step(a, b)
  assert.deepEqual([a.spare, b.spare], [1, -1])
  drops.draw()
  assert.equal(drops.state, '')
  drops.clear()
  end()
}
assert.equal(scene.children.length, initial)
console.log(edition, links, 'ACT links, 16 draw follow-ups, whiffs, 26 pickup trials, claim priority and rollback passed')
