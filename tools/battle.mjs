import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { duel, idle, weapons, stations, DroppedWeapons, scene, data, edition, entry, follow, airPose, skies, separate } from './harness.mjs'
import { owner, poses } from './inputs.mjs'
import { createClient } from './game-client.mjs'

const rows = []
// Freeze the outgoing pose at an authored key. Send a real 279 or 294 through the
// held pose, so no change can be attributed to its natural end or to F.
for (const [wi, weapon] of weapons.entries()) {
  const ids = new Set([...poses.filter(id => owner(id) === wi), ...skies[wi].map(row => row[1])])
  const {a,b,end} = duel(0,1,36,1,wi)
  for (const id of ids) for (const fraction of [0, 0.5, 0.95]) for (const incoming of [279,294]) {
    b.reset(0,36,Math.PI)
    a.reset(0,0,0)
    b.origin = entry(id)
    b.start('attack',id)
    b.f = b.length*fraction
    b.time = b.span*fraction
    b.link = {target:weapon.light[0],end:b.clip.end}
    if (airPose(id)) { b.jumps = 1; b.jump = 9 }
    b.sync(true)
    // For airborne keys put the emitter at the pelvis height. This checks
    // interruption after contact, not ground-to-air reach or a combo.
    const pelvis = b.rig.bones[0].matrixWorld.elements
    a.origin = entry(incoming)
    a.start('attack',incoming)
    for(let k=0;k<85 && b.state==='attack';k++){
      a.tick(idle,b)
      a.p.set(pelvis[12], pelvis[13] - 36, pelvis[14] - 20)
      a.sync()
      a.check(b,undefined,true)
    }
    assert.ok(b.hp < b.maxHp, 'no contact ' + [wi,id,fraction])
    assert.ok(b.state===(incoming===279?'hurt':'launch') && !b.link && !b.castingUltimate && !b.bladeFinish &&
        !b.spear?.root.visible && !b.lingering, 'interrupt '+[wi,id,fraction,b.state])
    const hp=a.hp
    b.check(a)
    assert.equal(a.hp,hp)
    rows.push([weapon.name,id,data.moves[id].combat.sourceName,fraction,incoming,b.id,Number((b.maxHp-b.hp).toFixed(1))])
  }
  end()
  console.log(weapon.name, ids.size, 'poses x 3 phases x 2 strikes')
}
// A normal, non-launching strike must also stop the actual 293. Let
// both characters progress. Begin the spin one tick before contact.
{
  const {a,b,step,end} = duel(0,1,24,1,1)
  a.origin = 279
  a.start('attack',279)
  for (let i=0; i<15; i++) step('',idle,false)
  assert.equal(b.hp,b.maxHp)
  b.origin = 293
  b.start('attack',293)
  for(let i=0; i<6 && b.state==='attack';i++) step('',idle,false)
  assert.ok(b.hp < b.maxHp && b.state==='hurt' && !b.castingUltimate, [a.id,b.id,b.hp,a.hp].join())
  for(let i=0;i<260;i++) {
    step('',idle,false)
    assert.notEqual(b.id,294)
  }
  end()
}
if (process.env.ROWS) writeFileSync(process.env.ROWS,'\uFEFF武器,动作,名称,进度,来招,受击动作,扣血\n'+rows.map(r=>r.join(',')).join('\n')+'\n')
for (const wi of weapons.keys()) {
  for (const [d,rage] of [[24,59],[24,60],[36,100],[54,100]]) {
    const {a,b,step,end} = duel(0,wi,d)
    a.rage = rage
    a.start('hurt',91,30,0,0.5)
    if (rage >= 60 && d===24) b.start('attack',293)
    b.origin = 293
    step('burst',idle,false)
    assert.equal(a.rage, rage<60?rage:rage-60)
    assert.equal(a.id, rage<60?91:367)
    for (let i=0;i<15;i++) step('',idle,false)
    assert.equal(b.state, rage<60?'idle':d<54?'launch':'idle', [wi,d,rage].join())
    assert.equal(b.hp,b.maxHp)
    if (b.state==='launch') {
      const start=d
      for (let i=0;i<60;i++) step('',idle,false)
      assert.ok(b.p.y-start>56 && b.p.y-start<76, String(b.p.y-start))
    }
    end()
  }
}
for (const { wi, end: point } of stations) {
  const {a,b,end} = duel(0,(wi+1)%9,36,1,(wi+2)%9)
  const drops=new DroppedWeapons()
  a.reset(point.x,point.y,0)
  b.reset(point.x,point.y,Math.PI)
  assert.ok(Number.isFinite(a.p.z))
  a.spare=b.spare=-1
  drops.step(a,b)
  assert.equal(a.spare,-1)
  const restore=drops.checkpoint()
  for(let i=0;i<52;i++){
    a.tick({...idle,command:i?'':'jump'},b)
    drops.step(a,b)
    if (a.spare>=0) break
  }
  assert.equal(a.spare,wi)
  assert.ok(a.jump>0)
  drops.draw()
  a.spare=-1
  drops.step(a,b)
  assert.equal(a.spare,-1)
  restore()
  drops.step(a,b)
  assert.equal(a.spare,wi)
  a.spare=-1
  for(let i=0;i<479;i++)drops.step(a,b)
  assert.equal(a.spare,-1)
  drops.step(a,b)
  assert.equal(a.spare,wi)
  drops.clear()
  end()
}
for (const wi of weapons.keys()) for(const level of [1,2,3]) {
  const {a,b,end}=duel(0,1,23,1,wi)
  a.start('guard',a.weapon.guard.stance)
  let t=0, pierced=false
  for (;t<360 && a.hp===a.maxHp;t++){
    const input=b.ai(a,level)
    if(t < [0,27,16,9][level])assert.ok(!input.command)
    b.tick(input,a)
    a.tick({...idle,guard:true},b)
    separate(a,b)
    a.sync()
    b.sync()
    if (b.state==='attack') {
      for(let id=b.id;id;id=follow[id]) if (data.moves[id].hits.some(h=>h[4])) pierced=true
    }
    b.check(a)
  }
  assert.ok(pierced && a.hp<a.maxHp, 'guard held '+[wi,level,b.id])
  end()
}
assert.equal(scene.children.length,0)
const c=await createClient(0,2)
c.el('train').onclick()
c.press('KeyK')
c.turn()
assert.equal(c.g.a.wi,2)
c.press('KeyF')
c.turn()
assert.equal(c.g.a.id,367)
assert.equal(c.g.a.rage,40)
console.log(edition,rows.length,'interruption contacts, 36 escapes, 9 jump pickups, 27 AI guard decisions, K disabled and F passed')
