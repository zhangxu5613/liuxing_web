import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'
import { edition } from './harness.mjs'
import { records, resolveLabel, jumpDelay } from './combo-lab.mjs'

// Run the actual main.ts event handlers and training loop. No command
// strings, forced poses, position resets or rage top-ups during a route.
let chains = 0,
  refused = 0,
  launches = 0
for (let w = 0; w < 9; w++) {
  const { g, el, key, press, window } = await createClient(0, w)
  el('train').onclick()
  const attack = (mouse) => {
    if (!mouse) return press('KeyJ')
    for (const type of ['mousedown', 'mouseup'])
      window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
  }
  for (const row of records.filter((r) => r.w === w)) {
    for (const mouse of [true, false]) {
      press('KeyT')
      const { a, b } = g
      // This matrix expects the same weapon after 412/413. The default
      // dagger otherwise changes the next direction table on the draw.
      if (w === 7) a.spare = -1
      let ticks = 0
      const desc = resolveLabel(row) + (mouse ? ' mouse' : ' J')
      const tick = () => {
        assert.ok(++ticks < 3000, desc + ' timeout')
        g.tick()
        assert.equal(a.damageUnits, 2000 - b.hpUnits, desc + ' HP')
      }
      const send = (seq) => {
        for (const c of seq) press('Key' + c)
        attack(mouse)
        tick()
      }
      const [opener, ...rest] = row.route
      if (opener.start) {
        send(opener.start === 1 ? 'A' : 'SS')
        while (a.state === 'attack') tick()
        assert.equal(a.rig.form, opener.start, desc)
      }
      if (opener.air) {
        press('Space')
        for (let j = 0; j < jumpDelay(row); j++) tick()
        assert.ok(a.jumps, desc)
      }
      send(opener.seq)
      assert.equal(a.id, opener.id, desc)
      for (const next of [...rest, row.next]) {
        const from = a.id
        const balance = a.rage
        if (next.auto) {
          while (a.id === from && a.state === 'attack') tick()
        } else {
          while (!a.linkWindow && a.id === from && a.state === 'attack') tick()
          assert.ok(a.linkWindow, desc)
          send(next.seq)
          const bell = edition === '9.07' && from === 567 && [325, 566].includes(next.id)
          if (next === row.next && row.limited && !bell) {
            assert.equal(a.rage, balance, desc)
            assert.ok(!a.link && a.id !== next.id, desc)
            refused++
            break
          }
          while (a.link) tick()
          if (bell) {
            assert.equal(a.id, next.id, desc)
            assert.equal(a.rage, 0, desc)
            chains++
            continue
          }
        }
        assert.equal(a.id, next.id, desc)
        assert.equal(a.rage, balance - next.cost, desc)
      }
      while (a.state === 'attack' || a.jumps) tick()
      if (!row.limited) chains++
    }
  }
  if (w === 4 || w === 8) {
    // Keep W held across the second click, as when running into a launch.
    for (const mouse of [true, false])
      for (const offset of [0, 6, 18, 22]) {
        press('KeyT')
        press(w === 4 ? 'KeyW' : 'KeyS')
        for (let j = 0; j < 3; j++) g.tick()
        key('KeyW')
        g.tick()
        attack(mouse)
        g.tick()
        const { a, b } = g
        const [start, cut] = w === 4 ? [253, 245] : [471, 479]
        assert.equal(a.id, start)
        for (let i = 0; i < 100 && !a.linkWindow; i++) g.tick()
        assert.ok(a.linkWindow)
        for (let i = 0; i < offset; i++) g.tick()
        attack(mouse)
        let hit = false
        for (let i = 0; i < 120; i++) {
          const hp = b.hpUnits
          g.tick()
          if (a.id === cut && b.hpUnits < hp && !hit) {
            assert.ok(hp < 2000 && a.jump > 0 && b.jump > 0)
            hit = true
          }
          if (i === 40) key('KeyW', false)
        }
        assert.ok(hit, 'air contact ' + start + ' → ' + cut + ' offset ' + offset)
        assert.equal(a.jump, 0)
        assert.equal(b.jump, 0)
        launches++
      }
  }
  console.log(w, { chains, refused, launches })
}
assert.deepEqual([chains, refused, launches], edition === '1.07' ? [1480, 48, 16] : [2776, 96, 16])
