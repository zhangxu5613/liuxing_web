import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'
import { edition, skies, weapons } from './harness.mjs'
import { openers, records } from './combo-lab.mjs'
import { writeFileSync } from 'node:fs'
const exportFile = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
const results = []
const inputs = []
const low = []
for (const [w, weapon] of weapons.entries()) {
  const { g, el, window, press, key } = await createClient(0, w)
  el('train').onclick()
  function attack(mouse) {
    if (!mouse) return press('KeyJ')
    for (const type of ['mousedown', 'mouseup'])
      window.dispatchEvent(Object.assign(new window.Event(type), { button: 0 }))
  }
  function reset() {
    press('KeyT')
    g.a.reset(0, 0, 0)
    g.b.reset(0, 24, Math.PI)
    g.a.rage = 100
  }
  const finish = () => {
    let t = 0,
      peak = g.a.jump
    while (g.a.state === 'attack' || g.a.jumps) {
      assert(++t < 1000)
      g.tick()
      peak = Math.max(peak, g.a.jump)
    }
    assert.equal(g.a.damageUnits, 2000 - g.b.hpUnits)
    return +peak.toFixed(2)
  }
  const move = (seq, mouse) => {
    for (const k of seq) press('Key' + k)
    attack(mouse)
    g.tick()
  }
  for (const mouse of [false, true]) {
    // No game step between the last key-up and the attack. Exercise
    // a same-frame tap, short holds and the 9.07 full-strength ground phase.
    for (const held of edition === '9.07' ? [0, 1, 3, 6, 8, 10, 11] : [0, 1, 3, 6])
      for (const delay of [0, 1, 2, 3, 6]) {
        reset()
        key('Space')
        for (let i = 0; i < held; i++) g.tick()
        key('Space', false)
        for (let i = 0; i < delay; i++) g.tick()
        attack(mouse)
        g.tick()
        const { a } = g
        const id = a.id,
          h = a.jump
        assert.equal(id, skies[w][0][1], JSON.stringify({ w, held, delay, mouse }))
        const peak = finish()
        if (delay <= 1) {
          assert.equal(h, 0)
          assert.equal(peak, 0)
          assert(a.damageUnits > 0, 'takeoff missed ' + w)
        }
        inputs.push({ w, mouse, held, delay, id, h, peak, damage: a.damageUnits, hits: a.strikes })
      }
    for (const held of [0, 2]) {
      reset()
      key('Space')
      for (let i = 0; i < held; i++) g.tick()
      attack(mouse)
      key('Space', false)
      g.tick()
      assert.equal(g.a.id, weapon.light[0], 'attack before release ' + w)
      finish()
    }
    for (const row of openers.filter((r) => r.w === w)) {
      reset()
      if (row.f) {
        move(row.f === 1 ? 'A' : 'SS', mouse)
        finish()
        assert.equal(g.a.rig.form, row.f)
      }
      if (row.air) press('Space')
      move(row.seq, mouse)
      const id = g.a.id
      assert.equal(id, row.id, JSON.stringify({ w, mouse, row, id }))
      const peak = finish()
      results.push({
        w,
        mouse,
        form: row.f,
        air: row.air,
        seq: row.seq,
        id,
        peak,
        damage: g.a.damageUnits,
      })
    }
    for (const row of records.filter((r) => r.w === w && r.route[0].air && !r.route[0].seq)) {
      for (const delay of [0, 1, 3, 13]) {
        reset()
        press('Space')
        for (let i = 0; i < delay; i++) g.tick()
        move('', mouse)
        if (delay <= 1) {
          assert(g.a.groundedAirAttack)
          const from = g.a.id
          while (
            g.a.id === from &&
            g.a.state === 'attack' &&
            g.a.f + g.a.clip.start < g.a.clip.chain[0][0]
          )
            g.tick()
          assert(!g.a.linkWindow)
          move((row.route[1] ?? row.next).seq, mouse)
          assert(!g.a.link)
          assert.notEqual(g.a.id, (row.route[1] ?? row.next).id)
          finish()
          low.push({ w, mouse, delay, id: row.id, to: row.next.id, landed: true })
          continue
        }
        let first, second
        const { a, b } = g
        let landed = false
        for (const target of [...row.route.slice(1), row.next]) {
          const from = a.id
          while (!a.linkWindow && a.id === from && a.state === 'attack') g.tick()
          assert(a.linkWindow)
          move(target.seq, mouse)
          while (a.link) g.tick()
          // Both the second sword swing and second dagger cut descend
          // before the buffered attack can leave the current pose.
          if (delay === 3 && (from === 246 || from === 261)) {
            assert.equal(a.jump, 0)
            assert.ok(a.groundedAirAttack && !a.linkWindow)
            assert.notEqual(a.id, target.id)
            landed = true
            break
          }
          assert.equal(a.id, target.id)
          if (target !== row.next) first = b.hpUnits
          else second = b.hpUnits
        }
        finish()
        if (landed) {
          low.push({ w, mouse, delay, id: row.id, to: row.next.id, landed })
          continue
        }
        low.push({
          w,
          mouse,
          delay,
          id: row.id,
          to: row.next.id,
          first: (first ?? 2000) - second,
          second: second - b.hpUnits,
        })
      }
    }
  }
  console.log(
    weapon.name,
    inputs
      .filter((r) => r.w === w && r.held === 1 && r.mouse)
      .map((r) => [r.delay, r.peak, r.damage]),
  )
}
console.log('Short jumps', inputs.length, 'openers', results.length, 'low links', low.length)
if (exportFile) writeFileSync(exportFile, JSON.stringify({ inputs, results, low }))
