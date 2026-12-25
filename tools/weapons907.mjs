import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  data,
  skies,
  weapons,
  Directions,
  duel,
  idle,
  settleHit,
  listFor,
  formLight,
  names,
  scene,
  tex,
} from './harness.mjs'
import { Texture, ShaderLib } from 'three'
for (const k of Object.keys(data.textures)) tex[k] = new Texture()
const report = process.argv.includes('--report')
const frames = JSON.parse(fs.readFileSync('tools/hud907.json', 'utf8'))
const mapping = { 4: 3, 5: 4, 6: 0, 9: 5, 10: 6, 11: 7, 12: 8 }
const note = {
  4: '左右手分开取样。41 秒附近左扇手两次展示各扣 24。75 秒附近空踢使人倒地。末段合太极的吸气逐击结算，后半段对手怒气最低为零。',
  5: '短兵器贴身命中。约 52 秒的重击会打倒目标。90.8 秒阎罗单次扣 795。荆轲现匕包含挥刀与踢击，不能把两次扣血都算作同一倍率。',
  6: '已有长剑对应片中的轻剑。乱草连中两次各扣 24。约 190 秒的鹤舒翎能将人打倒。末段凤凰羽的气环与剑波分开结算。',
  9: '约 39 秒下砸令目标倒地。大招约 98 秒起手连续压制，随后高空锤击和金色冲击波把目标打远。录像结束前对手剩 7838。',
  10: '视频分持刀、拔刀、持枪三式。持刀和拔刀有近身切换伤害。约 166 秒的死斗前半段背景过亮，连续扣血按可读区间计。收刀阶段重复扣 69。',
  11: '约 108 秒虎啸波出现蓝白远程光效。114 秒饿虎嗜血之后攻击提升 40，后续虎王虐袭杀按 127 攻击结算，末段五次各扣 112。',
  12: '约 117 秒爆弹形成烟幕，环杀继续伤害。约 152 秒同归于尽使攻击方倒地，目标扣 635。下一段隐身另外扣 15。',
}
const unlabelled = {
  244: '合太极·连续段',
  360: '合太极·脚挂',
  361: '合太极·脚挂二',
  362: '合太极·翻踢',
  363: '合太极·双手插',
  364: '合太极·双手撕',
  342: '刻铭·落地',
  325: '俯爆压头灯·起',
  326: '俯爆压头灯·冲击',
  368: '凤凰羽·气环',
  369: '凤凰羽·剑波',
  452: '死斗·斩',
  453: '死斗·双斩',
  454: '死斗·再斩',
  455: '死斗·终斩',
  456: '死斗·收刀',
  487: '死斗·影斩',
  422: '虎王·疾步',
  423: '虎王·百烈',
  424: '虎王·上勾',
  425: '虎王·下锤',
  426: '虎王·气功',
}
let total = 0,
  combined = 0,
  unknown = 0
// Readable spans within a single demonstration. Keep repeated demonstrations
// separate, including tentative split points for footage with an obscured HUD.
const spans = {
  230: [1242],
  233: [2040],
  238: [1853],
  239: [4004, 4018],
  240: [3810],
  243: [4189],
  556: [4500, 4519],
  557: [4628],
  244: [4966, 5247],
  248: [892],
  250: [1205],
  256: [2260],
  253: [3067],
  343: [3883, 3896],
  255: [4106],
  259: [2723],
  260: [1979],
  262: [1242, 1249],
  266: [2681],
  275: [4178],
  274: [5146],
  272: [5593],
  368: [6859, 6919],
  315: [988],
  316: [1078],
  317: [1174],
  318: [1276],
  319: [1546, 1557],
  320: [1706],
  321: [1832],
  323: [1978],
  322: [2116],
  566: [2546, 2553],
  567: [2790],
  325: [2955, 3116],
  432: [1684],
  431: [3053],
  443: [5804],
  444: [5895],
  445: [5979],
  570: [6077],
  451: [5011, 5120],
  407: [1134],
  414: [1852],
  415: [2027],
  420: [2538, 2566],
  416: [3274],
  489: [3428],
  421: [3698, 3856],
  461: [1267],
  463: [1474],
  464: [1554],
  466: [1659],
  472: [2087, 2113],
  468: [4550],
  535: [4666],
  473: [3508, 3520],
}
const readings = new Map()
const comparison = [
  '# 录像选段与网页接触对比',
  '',
  '统一正面距离 24。保持正常碰撞与受击位移。空中招式在起跳第 27 帧后输入。指虎的虎王虐袭杀带入饿虎嗜血的增益。目标初始怒气取前一可读区间并计入段间耗气。选段以可读血量划分，可能只包含一个动作的部分过程，合计区间无法精确区分单次命中。网页只统计造成扣血的接触。',
  '',
  '| 兵器 | 招式 | 录像帧 | 录像扣血区间数 | 网页扣血次数 | 录像扣血 | 网页扣血 | 扣血差 | 录像末怒 | 网页末怒 | 网页受击动作 | 网页最终位移 |',
  '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|---:|',
]
const output = [
  '# 七段教学录像与网页版结算对照',
  '',
  '来源为本地 BV1MJ411D7Ut 第 4、5、6、9、10、11、12 集，均按 30 帧每秒定位。录像中的 HP 是内部值，10 点等于常规对战界面的 1 点。各集目标初始 10000 HP，防御 15。',
  '',
  '按画面上的招式名和血条变化分段。相同伤害的相邻招式可能共用统计行，不能据此确定具体动作编号。表内时间指血条可读帧，未必是首次碰撞帧。合计栏位用多次单击的和核对，拆分仅是候选解释。',
  '',
  '“核算”列调用当前网页 settleHit。气量从上一次读数滚动，另列可辨认的耗气和不明读数。对手的退步、倒地、击飞以画面和动作文件分列。单目视频没有世界坐标，网页测试距离不当作录像实测距离。详见[九武器实战测试](九武器实测.md)。',
  '',
]
const stamp = (f) =>
  Math.floor(f / 1800) +
  ':' +
  (Math.floor(f / 30) % 60).toString().padStart(2, '0') +
  '.' +
  Math.floor(((f % 30) * 100) / 30)
    .toString()
    .padStart(2, '0')
for (const [part, rows] of Object.entries(frames)) {
  const wi = mapping[part],
    weapon = weapons[wi],
    atk = weapon.stats.attack
  let hp = 10000,
    rage = 0,
    ok = 0,
    readable = 0,
    agreed = 0
  output.push(
    '## P' + part + '　' + weapon.name + '　攻击 ' + atk,
    '',
    note[part],
    '',
    '| 时刻 · 帧 | 招式 / 参考动作 | 血量 | 录像扣血 | 网页核算 | 录像怒气 | 网页核算 | 说明 |',
    '|---|---|---|---:|---:|---:|---:|---|',
  )
  for (const [frame, value, ang, code] of rows) {
    const ids = [code].flat()
    total++
    const remarks = []
    if (ids.length > 1) {
      combined++
      remarks.push('合计')
    }
    if ([2874, 3197, 4189, 3307, 2832, 4347, 5593, 6487, 5572].includes(frame))
      remarks.push('本段结束后另耗怒')
    if ([3063, 3312, 4500, 3383, 2918, 4558, 5749, 6664, 4822, 5708, 2354, 2644].includes(frame)) {
      rage -= 60
      remarks.push('段间 −60')
    }
    readings.set(part + '-' + frame, { hp, rage })
    if (frame === 5011) {
      rage -= 20
      remarks.push('死斗起手 −20')
    }
    if (frame === 3698) {
      rage -= 20
      remarks.push('前置扣怒，带嗜血')
    }
    const before = hp
    const attack = atk + (wi === 7 && frame >= 3698 ? data.moves[489].combat.status.amount : 0)
    const losses = []
    for (const id of ids) {
      const hit = settleHit(attack, 15, data.moves[id].combat, hp, rage, false)
      losses.push(hit.lost)
      hp -= hit.lost
      rage = hit.rage
    }
    if (hp === value) ok++
    else remarks.push('扣血差 ' + (hp - value))
    if (ang == null) {
      remarks.push('读数遮挡')
      unknown++
    } else {
      readable++
      if (ang === rage) agreed++
      else remarks.push('怒气差 ' + (ang - rage))
    }
    output.push(
      '| ' +
        [
          stamp(frame) + ' · ' + frame,
          (unlabelled[ids[0]] || names[ids[0]]) + ' / ' + ids.join('+'),
          before + ' → ' + value,
          before - value,
          losses.join('+'),
          ang ?? '—',
          rage,
          remarks.join('，'),
        ].join(' | ') +
        ' |',
    )
    hp = value
    if (ang !== null) rage = ang
  }
  output.push(
    '',
    '扣血一致 ' +
      ok +
      ' / ' +
      rows.length +
      ' 个读数区间。怒气一致 ' +
      agreed +
      ' / ' +
      readable +
      ' 个可读区间。',
    '',
  )
  console.log('P' + part, rows.length, 'HP', ok, 'ANG', agreed + '/' + readable, 'final', hp)
  assert.equal(ok, rows.length)
  assert.equal(agreed, readable)
}
console.log({ total, combined, unknown })
if (report) fs.writeFileSync('七段视频核对.md', output.join('\n'))
const tests = [
  '# 九武器实战测试',
  '',
  '输入由方向键和攻击键触发。对手可以正常受击移动，起手后不重新摆位。每格依次记录接触次数、内部扣血、对手最终怒气、对手相对起点的水平位移。没有接触显示为零。每条动作轨迹来自本机 9.07 的 POS、AMB、ACT 和 EF。',
  '',
  '站位测试为正面、无防御、双方武器相同、对手初始 10000 HP 和 0 怒气。表中的动作、时间、特效和位移是网页测量值。落空可能来自距离、方向、对手状态，或招式本身无伤害。不能将独立演示直接等同于连招。',
  '',
]
let trials = 0,
  misses = [],
  cases = 0
function action(wi, form, seq, air) {
  const input = new Directions()
  let t = 0
  for (const c of seq) {
    input.push(c, t)
    input.release(c)
    t += 70
  }
  return input.take(t, '', wi, air, 0, form).command
}
const unit = (x) => Math.round(10 * x) / 10
function compare(wi, form, air, seq, id, name) {
  const [first, last = first] = spans[id]
  const part = Object.keys(mapping).find((k) => mapping[k] === wi)
  const rows = frames[part].filter(([f]) => f >= first && f <= last)
  assert.equal(rows[0][0], first)
  assert.equal(rows.at(-1)[0], last)
  const { hp, rage } = readings.get(part + '-' + first)
  const { a, b, step, end } = duel(0, wi, 24, 1, wi)
  if (form) {
    a.rig.equip(wi, form)
    a.start('idle', a.rig.idle)
    a.sync(true)
  }
  a.rage = 100
  b.hpUnits = hp
  b.rage = rage
  if (id === 421) {
    const effect = data.moves[489].combat.status
    a.buffs.set(effect.attribute, { ...effect })
  }
  let contact = 0
  const poses = new Set(),
    start = b.p.clone()
  a.emit = (event, info) => {
    if (event === 'hit' && info.amount > 0) contact++
  }
  if (air) {
    step('jump', idle, false)
    for (let t = 1; t < 27; t++) step('', idle, false)
  }
  step(action(wi, form, seq, air), idle, false)
  assert.equal(a.id, id)
  for (let j = 0; j < 1000 && a.state === 'attack'; j++) {
    if (!b.free) poses.add(b.id)
    step('', idle, false)
  }
  for (let j = 0; j < 60; j++) step('', idle, false)
  const loss = hp - rows.at(-1)[1]
  // A single crossing by two hands or through a gap between limbs
  // caused duplicate damage in these frontal teaching examples.
  if ([233, 557, 253, 256, 321, 322, 415, 464, 535].includes(id)) {
    assert.equal(contact, 1, 'one crossing ' + id)
    assert.equal(a.damageUnits, loss, 'damage ' + id)
    assert.equal(b.rage, rows.at(-1)[2], 'rage ' + id)
  }
  const merged = rows.some((row) => Array.isArray(row[3]))
  comparison.push(
    '| ' +
      [
        'P' + part + ' ' + weapons[wi].name,
        name + ' / ' + id,
        first === last ? first : first + '–' + last,
        rows.length + (merged ? ' 含合计' : ''),
        contact,
        loss,
        a.damageUnits,
        a.damageUnits - loss,
        rows.at(-1)[2],
        b.rage,
        [...poses].join('、') || '—',
        unit(b.p.sub(start).setZ(0).length()),
      ].join(' | ') +
      ' |',
  )
  end()
}
for (let wi = 0; wi < weapons.length; wi++) {
  const w = weapons[wi]
  tests.push(
    '## ' + w.name + '　攻击 ' + w.stats.attack + '　防御 ' + w.stats.defense,
    '',
    '| 输入 | 招式 | 动作轨迹 | 耗怒 | 时长秒 | 特效层 / 音效 | 出招位移 / 离地峰值 | 距离 16 | 距离 24 | 距离 36 | 距离 60 | 受击动作 |',
    '|---|---|---|---:|---:|---|---|---|---|---|---|---|',
  )
  for (const form of wi === 6 ? [0, 1, 2] : [0]) {
    const light = wi === 6 ? formLight[form] : w.light[0]
    const options = [['', light, names[light]], ...listFor(wi, form)].map((row) => [false, ...row])
    if (!form) options.push(...skies[wi].map((row) => [true, ...row]))
    for (const [air, seq, id, name, cost = 0] of options) {
      const results = [],
        seen = new Set(),
        poses = new Set()
      let horizontal = 0,
        peak = 0,
        duration = 0,
        hits = 0
      for (const distance of [16, 24, 36, 60]) {
        const { a, b, step, end } = duel(0, wi, distance, 1, wi)
        if (form) {
          a.rig.equip(wi, form)
          a.reset(0, 0, 0)
          a.rig.equip(wi, form)
          a.start('idle', a.rig.idle)
          a.sync(true)
        }
        a.rage = 100
        b.hpUnits = 10000
        const start = a.p.clone(),
          target = b.p.clone()
        if (air) {
          step('jump', idle, false)
          for (let t = 0; t < 19; t++) step('', idle, false)
        }
        const command = action(wi, form, seq, air)
        step(command, idle, false)
        assert.equal(a.id, id, 'input ' + wi + ' ' + seq + ' ' + command)
        assert.equal(a.rage, 100 - cost)
        let t = 0
        while (a.state === 'attack' && t++ < 1000) {
          seen.add(a.id)
          if (!b.free) poses.add(b.id)
          peak = Math.max(peak, a.clearance)
          assert.ok(Number.isFinite(a.clearance + a.tip.x + b.p.z), name)
          step('', idle, false)
        }
        assert.ok(t < 1000, 'recovery ' + name)
        for (let j = 0; j < 60; j++) step('', idle, false)
        if (id === 468) assert.equal(a.hp, 0)
        if ([557, 567, 489, 535].includes(id))
          assert.equal(
            a.bonus(data.moves[id].combat.status.attribute),
            data.moves[id].combat.status.amount,
          )
        if (!air && wi === 6 && [430, 431, 440, 441, 447, 448].includes(id))
          assert.equal(a.rig.form, { 430: 1, 431: 2, 440: 0, 441: 2, 447: 0, 448: 1 }[id])
        assert.equal(a.damageUnits, 10000 - b.hpUnits)
        if (distance === 36) {
          horizontal = unit(a.p.clone().sub(start).setZ(0).length())
          duration = (t / 60).toFixed(2)
        }
        hits += a.strikes
        results.push(
          [a.strikes, a.damageUnits, b.rage, unit(b.p.clone().sub(target).setZ(0).length())].join(' / '),
        )
        end()
        trials++
      }
      if (!hits) misses.push(id)
      const clips = [...seen].map((n) => data.moves[n])
      tests.push(
        '| ' +
          [
            (wi === 6 ? ['持刀 ', '持枪 ', '拔刀 '][form] : '') + (air ? '空中 ' : '') + (seq || '平攻'),
            name,
            [...seen].join('→'),
            cost,
            duration,
            ['layers', 'audio'].map((x) => clips.reduce((sum, m) => sum + m[x].length, 0)).join(' / '),
            horizontal + ' / ' + unit(peak),
            ...results,
            [...poses].join('、') || '—',
          ].join(' | ') +
          ' |',
      )
      if (spans[id]) compare(wi, form, air, seq, id, name)
      cases++
    }
  }
}
tests.push(
  '',
  '## 时机与方向补测',
  '',
  '轻行和跃虎脚在相距 24 时，跳跃第 20 帧后出招均越过对手，第 27 帧后出招各命中一次。双刺左右揽鹊尾在正面距离 16 和对应侧面距离 24 均可命中。忍刀的八个瞬移输入只改变位置。',
)
for (const wi of [0, 7])
  for (const delay of [20, 27]) {
    const { a, step, end } = duel(0, wi, 24, 1, wi)
    step('jump', idle, false)
    for (let t = 1; t < delay; t++) step('', idle, false)
    step(action(wi, 0, '', true), idle, false)
    assert.equal(a.id, wi === 0 ? 260 : 405)
    for (let j = 0; j < 150 && a.state === 'attack'; j++) step('', idle, false)
    assert.equal(a.strikes, delay === 20 ? 0 : 1, 'air ' + wi + ' ' + delay)
    end()
  }
for (const dir of ['A', 'D'])
  for (const side of [true, false]) {
    const { a, b, step, end } = duel(0, 3, 16, 1, 3)
    if (side) {
      b.reset(dir === 'D' ? 24 : -24, 0, Math.PI)
      a.locked = false
    }
    step(action(3, 0, dir, false), idle, false)
    for (let j = 0; j < 150 && a.state === 'attack'; j++) step('', idle, false)
    assert.ok(a.strikes > 0, 'side ' + dir + ' ' + side)
    end()
  }
for (let i = 0; i < 20; i++) {
  const { a, step, end } = duel(i, 0)
  const g = a.rig.mesh.geometry
  assert.ok(g.index.count > g.userData.contact.indices.length * 4)
  assert.equal(g.groups.reduce((n,group) => n+group.count,0),g.index.count)
  for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite))
  const shader = { vertexShader: ShaderLib.standard.vertexShader }
  a.rig.mesh.material[0].onBeforeCompile(shader)
  assert.ok(
    shader.vertexShader.includes('weightDelta') &&
      shader.vertexShader.includes('#include <skinning_vertex>'),
  )
  const attr = g.attributes
  for (const v of [attr.skinWeight, attr.skinIndex, attr.edgeVector, attr.weightDelta])
    assert.equal(v.count, attr.position.count)
  const src = data.people[i]
  assert.equal(g.userData.contact.count, src.v.length)
  assert.deepEqual(g.userData.contact.indices, Object.values(src.groups).flat())
  for (let j = 0; j < src.v.length; j++) {
    const expected = src.v[j]
    for (const [attrName, offset, width] of [
      ['position', 0, 3],
      ['skinIndex', 5, 4],
      ['skinWeight', 9, 4],
    ]) {
      for (let k = 0; k < width; k++)
        assert.equal(attr[attrName].array[j * width + k], Math.fround(expected[offset + k]))
    }
  }
  if (i === 0) {
    // Pick up each weapon into the vacant reserve, draw and discard the old one.
    step('drop', idle)
    assert.ok(a.free)
    assert.equal(a.wi, 0)
    assert.equal(a.spare, -1)
    for (let j = 1; j <= weapons.length; j++) {
      assert.ok(a.canPickUp(j % weapons.length))
      a.spare = j % weapons.length
      step('switch', idle)
      for (let t = 0; t < 50; t++) step('', idle)
      step('drop', idle)
      assert.equal(a.wi, j % weapons.length)
      for (let t = 0; t < 60 && !a.free; t++) step('', idle)
      assert.ok(a.free)
    }
  }
  end()
}
assert.equal(comparison.filter((row) => row.startsWith('| P')).length, Object.keys(spans).length)
if (report) fs.writeFileSync('录像选段对比.md', comparison.join('\n') + '\n')
assert.equal(scene.children.length, 0)
if (report) fs.writeFileSync('九武器实测.md', tests.join('\n') + '\n')
console.log({ cases, trials, misses })
