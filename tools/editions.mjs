import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { chainTarget, data, duel, selectEdition } from './harness.mjs'
import { createClient } from './game-client.mjs'

const delta = readFileSync('assets/editions.json')
assert.equal(
  createHash('sha256').update(delta).digest('hex'),
  readFileSync('deploy/editions.sha256', 'utf8').trim(),
)
const profiles = {}
for (const value of ['9.07', '1.07', '9.07']) {
  selectEdition(value)
  const old = value === '1.07'
  if (profiles[value]) assert.equal(data.moves, profiles[value])
  profiles[value] = data.moves
  for (const [id, clip] of Object.entries(data.moves)) {
    const count = clip.end - clip.start + 1
    assert.equal(clip.frames.length, count * 140, id)
    if (clip.left) assert.equal(clip.left.length, count * 14, id)
    for (const [start, end] of [...clip.chain, ...clip.hits])
      assert.ok(start <= end && Number.isFinite(start + end), id)
  }
  assert.equal(chainTarget(305, 295), old ? undefined : 297)
  assert.equal(data.blendEnds[288], old ? 3044 : undefined)
  const { a, b, step, end } = duel(0, 2, 24)
  let peak = 0,
    pose
  for (let frame = 0; frame < 120; frame++) {
    step(frame ? '' : '@299', undefined, false)
    if (a.strikes) pose ??= b.id
    peak = Math.max(peak, b.jump)
  }
  assert.equal(pose, old ? 100 : 103)
  assert.equal(peak > 0, old)
  assert.equal(b.p.y > 100, !old)
  console.log(value, 'blade W', pose, peak, b.p.y - 24)
  end()
}
for (const [field, n] of Object.entries({
  links: 146,
  chain: 32,
  hits: 112,
  rates: 105,
  transition: 95,
  frames: 83,
  left: 83,
})) {
  const ids = Object.keys(profiles['1.07']).filter(
    (id) => !isDeepStrictEqual(profiles['1.07'][id][field], profiles['9.07'][id][field]),
  )
  assert.equal(ids.length, n, field)
}
const storage = new Map()
for (const [before, after] of [
  ['9.07', '1.07'],
  ['1.07', '9.07'],
]) {
  const { g, el, document } = await createClient(0, 2, 'localhost', true, storage)
  function check(value) {
    assert.ok(document.title.endsWith(value))
    for (const key of ['9.07', '1.07'])
      assert.equal(
        el('edition' + key.replace('.', '')).getAttribute('aria-pressed'),
        String(key === value),
      )
  }
  check(before)
  el('edition' + after.replace('.', '')).onclick()
  check(after)
  el('online').onclick()
  assert.ok(el('panel').textContent.includes(after + ' · 联机 v' + (after === '9.07' ? '36' : '33')))
  el('edition' + before.replace('.', '')).onclick()
  check(after)
  assert.ok(g.panel)
}
console.log('Edition switch, persistence, room version and launch verified')
