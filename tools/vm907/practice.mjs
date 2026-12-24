import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createClient } from '../game-client.mjs'
import { PracticeGuard, scene } from '../harness.mjs'
import { replay } from './compare.mjs'
import { cases } from './spec.mjs'

// These references start before the first attack. No post-hit correction.
const samples = JSON.parse(readFileSync(new URL('vertical.json', import.meta.url)))
for (const t of samples) {
  const c = cases.get(t.k)
  const v = replay(c, t)
  assert.ok(!v.error, v.error)
  if (t.k === '263-560-1') {
    assert.ok(v.blocked && !v.second)
    const npc = replay(c, { ...t, practiceGuard: true })
    assert.deepEqual([npc.first, npc.second], [t.first, t.second])
    assert.deepEqual(v.delta, npc.delta)
  } else {
    assert.deepEqual([v.first, v.second], [t.first, t.second], t.k)
  }
  if (t.k.startsWith('285-')) {
    assert.ok(v.delta.every((d) => d > 12 && d < 24))
    assert.ok(Math.abs(v.gap[1] - 16) < 1)
  }
  if (t.k === '556-243-1') assert.ok(v.gap[1] > 80)
  if (t.k.startsWith('285-287-')) {
    assert.ok(Math.abs(v.facing[1] - 270) < 1)
    if (t.second) {
      const thrust = v.events.find((e) => e[1] === 1)
      assert.equal(thrust[3], 98)
      assert.ok(thrust[0] - v.change > 800)
    }
  }
}
assert.equal(scene.children.length, 0)

const npc = new PracticeGuard()
assert.equal(npc.tick(), false)
for (const pose of [90, 91, 92, 93, 94]) {
  npc.hit(pose)
  for (let i = 1; i < 41; i++) assert.equal(npc.tick(), false)
  assert.equal(npc.tick(), true)
}
npc.hit(103)
assert.equal(npc.tick(), true)
npc.reset()
assert.equal(npc.tick(), false)

// Exercise the UI with a real attack, then switch back to held guard.
const { g, el, press } = await createClient(0, 0)
el('train').onclick()
press('KeyB')
for (let i = 0; i < 50; i++) g.tick()
assert.notEqual(g.b.state, 'guard')
const hp = g.b.hpUnits
press('KeyJ')
let hit = 0,
  defense = 0
for (let i = 1; i <= 150; i++) {
  g.tick()
  if (g.b.hpUnits < hp && !hit) hit = i
  if (g.b.state === 'guard') {
    defense = i
    break
  }
}
assert.ok(hit > 0, 'the training attack must connect')
assert.equal(defense - hit, 41)
press('KeyT')
g.tick()
assert.notEqual(g.b.state, 'guard')
press('KeyG')
g.tick()
assert.equal(g.b.state, 'guard')
press('KeyG')
g.tick()
assert.notEqual(g.b.state, 'guard')
console.log(samples.length, 'measured conditions and reactive/held training guard passed')
