import fs from 'node:fs'
import assert from 'node:assert/strict'
import { data, books, duel, names, costs, entry, scene, weapons, V, idle, tex } from './harness.mjs'
import { owner, poses, keysFor, press } from './combos.mjs'

let seed = 985
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
const test = duel(0, 0)
const ImageMap = test.a.shadow.material.map.constructor
test.end()
for (const key of Object.keys(data.textures)) tex[key] = new ImageMap()
const air = [260, 261, 265, 282, 298, 338]
const shared = [338, 339]
const sign = (n) => (n > 0 ? '+' + n : '' + n)
const fmt = (n) => String(+n.toFixed(2))

const label = { 311: '腥风踏步', 314: '腥风高跳', 331: '腥风下劈', 375: '旋风落地斩' }
const at = (clip, f, n) => {
  let k = Math.floor(f),
    j = Math.ceil(f),
    a = clip.frames[k * 140 + n],
    b = clip.frames[j * 140 + n]
  return a + (b - a) * (f - k)
}
let samples = 0,
  runs = 0,
  events = 0
function trace(id) {
  const clip = data.moves[id]
  const { a, step, end } = duel(0, owner(id), 650)
  a.locked = false
  a.rage = 100
  step('@' + id)
  assert.equal(a.id, id)
  const start = a.p.clone(),
    elapsed = clip.rates.reduce((t, [x, y, r]) => t + (y - x + 1) / (30 * r), 0) +
      (id === 412 || id === 413 ? 1 / 60 : 0)
  assert.ok(Math.abs(a.span - elapsed) < 1e-6, 'duration ' + id)
  let peak = 0,
    travel = 0,
    tick = 0
  let prior = start.clone()
  let expectedX = 0,
    expectedY = 0,
    oldFrame = 0
  while (a.id === id && tick < 600) {
    const dx = at(clip, a.f, 137) - at(clip, oldFrame, 137)
    const dy = at(clip, a.f, 138) - at(clip, oldFrame, 138)
    const stepScale = Math.min(1, data.rules.velocityCap / 60 / (Math.hypot(dx, dy) || 1))
    expectedX -= dx * stepScale
    expectedY -= dy * stepScale
    oldFrame = a.f
    assert.ok(
      Math.abs(a.p.x - start.x - expectedX) < 0.002 &&
        Math.abs(a.p.y - start.y - expectedY) < 0.002,
      'movement ' + id + ' ' + tick,
    )
    assert.ok(Math.abs(tick / 60 - a.time) < 1e-7)
    assert.ok(Number.isFinite(a.clearance) && Number.isFinite(a.tip.length()))
    peak = Math.max(peak, a.clearance)
    travel += a.p.distanceTo(prior)
    prior.copy(a.p)
    if (a.poseFx) {
      assert.equal(a.poseFx.layers.length, clip.layers.length)
      for (const layer of a.poseFx.layers) {
        const { keys } = layer.track
        assert.equal(layer.active, a.time >= keys[0][0] && a.time <= keys.at(-1)[0])
        assert.ok(layer.anchor.matrixWorld.elements.every(Number.isFinite))
        if (layer.mesh) assert.ok(layer.mesh.material.map)
      }
    }
    samples++
    step('')
    tick++
  }
  assert.ok(tick < 600 && Math.abs(tick / 60 - elapsed) <= 1 / 60 + 1e-7, 'duration ' + id)
  end()
  return [fmt(elapsed), fmt(travel), fmt(peak)]
}
function trial(id, wi, d = 36, mode = 'dummy', actor = 0, whole = false) {
  // 267 swings behind the attacker in 9.07, including when locked on.
  const { a, b, step, end } = duel(actor, wi, id === 267 ? -d : d)
  const fixed = mode === 'dummy' || mode === 'far'
  const target =
    mode === 'guard'
      ? { ...idle, guard: true, aim: Math.PI }
      : mode === 'moving'
        ? { move: new V(1, 0, 0), aim: Math.PI }
        : idle
  if (mode === 'offAxis') {
    b.reset(160, b.p.y, Math.PI)
    assert.ok(Number.isFinite(b.p.z))
    a.locked = false
  }
  const jump = air.includes(id)
  if (jump) {
    step('jump')
    for (let t = 0; t < 36; t++) step('')
  }
  a.rage = 100
  let hp = b.hpUnits,
    rage = (b.rage = 40),
    strikes = 0,
    damage = 0,
    initial = 40,
    part = 0,
    prior = -100,
    frame = 0
  const stages = new Set(),
    log = []
  const paid = costs[entry(id)] || 0
  a.emit = (kind, e) => {
    if (kind !== 'hit') return
    const clip = a.clip,
      window = clip.hits[e.window]
    assert.ok(e.frame >= window[0] - 1e-5 && e.frame < window[1] + 1, 'outside window ' + a.id)
    assert.ok(frame > prior, 'duplicate settlement per tick ' + a.id)
    prior = frame
    const { attackPercent, rageDelta } = clip.combat
    const atk = data.weapons[wi].stats.attack
    const potential = Math.max(
      0,
      atk +
        Math.trunc(
          Math.fround(atk * Math.fround(Math.fround(attackPercent * data.rules.percent) - 1)),
        ) -
        b.weapon.stats.defense,
    )
    const lost = e.blocked ? 0 : Math.min(hp, potential)
    if (e.blocked) assert.equal(window[4], 0)
    hp -= lost
    const gain = Math.floor(((e.blocked ? potential : lost) * 14) / (e.blocked ? 500 : 100))
    rage = Math.max(
      0,
      Math.min(100, Math.min(100, rage + gain) + (e.blocked || !hp ? 0 : rageDelta)),
    )
    assert.deepEqual([b.hpUnits, b.rage, e.amount], [hp, rage, lost / 10], 'settlement ' + a.id)
    if (a.id === id || whole) {
      strikes++
      damage += lost
      part = rage - initial
      log.push(a.id)
    }
    events++
  }
  const command = whole ? press(wi, keysFor(wi, id), 0, jump) : '@' + id
  const limit = id === 244 ? 740 : 600
  step(command, target, fixed)
  assert.equal(a.id, id, 'input ' + id)
  do {
    assert.equal(a.rage, 100 - paid, 'attacker rage ' + id)
    stages.add(a.id)
    frame++
    step('', target, fixed)
  } while (a.state === 'attack' && (whole || a.id === id) && frame < limit)
  assert.ok(frame < limit)
  assert.equal(a.damageUnits, 2000 - hp)
  assert.equal(a.rage, 100 - paid)
  if (whole) assert.equal(a.state, 'idle')
  end()
  runs++
  return {
    strikes,
    damage: damage / 10,
    rage: part,
    text: strikes ? [strikes, damage / 10, sign(part)].join(' / ') : '—',
    stages: [...stages],
    log,
  }
}
const result = new Map()
for (const id of poses) result.set(id, trace(id))
const scenarios = [
  [36, 'dummy'],
  [36, 'idle'],
  [36, 'guard'],
  [36, 'moving'],
  [90, 'far'],
  [180, 'far'],
  [24, 'dummy'],
  [19, 'dummy'],
]
const report = [
  '# 逐招核对记录',
  '',
  '本机精简包提供动作、位移、攻击窗口、武器属性、命中附加效果与衔接关系。下表的命中、伤害和怒气是在网页战斗引擎里复测的结果。此表只统计网页对局。Windows 9.07.16 的独立实测见[连招对照](tools/vm907/README.md)。',
  '',
  '相关资料见[可衔接动作和按键](连招表.md)、[连招伤害实测](连招伤害实测.md)与[单次伤害、受击位移和怒气公式](战斗参数.md)。',
  '',
  '## 测试方法',
  '',
  '孟星魂对持枪冷燕。双方 200 气血，攻击者初始 100 怒，对手初始 40 怒。长剑 267 从背后放置目标，其余从正面开始。起始距离 36 的测试包含固定位木桩、对战静止、持续格挡和持续侧移。90、180 两列为远距离木桩。空中动作在起跳 36 次模拟更新后输入，额外用间距 24 和 19 检查近身攻击。固定位木桩用于隔离变量，仍可被击飞。游戏内陪练使用实战受击位移。',
  '',
  '每格按「接触数 / 总扣血 / 对手净怒气变化」排列，接触包括格挡和仅扣怒的起手。横线表示没有接触。攻击方只扣招式消耗。每次接触都检查攻击帧、单次结算、血量和怒气，并检查未命中时的消耗。',
  '',
  '刀、枪、剑普攻三连另测了 20 个角色的木桩与对战，共 120 场。起距 36，每段单独检查是否有扣血事件。长枪两次刺击之间按可见枪身的包围盒复核是否已撤回。',
  '',
  '## 整招输入复测',
  '',
  '下表从实际方向输入进入招式，包含所有自动接段。每个起手另外用 20 名角色逐个运行，初测未扣血则在 19 至 90 的不同距离复查。输入一栏中的方向后均需按攻击。',
  '',
  '| 兵器与指令 | 招式 | 动作顺序 | 耗怒 | 木桩 | 对战 | 格挡 | 侧移 | 距离 90 | 距离 180 | 木桩 24 | 木桩 19 |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|',
]
let entries = 0
for (const wi of [2, 1, 0]) {
  for (const id of [
    weapons[wi].light[0],
    ...books[wi].map((row) => row[1]),
    ...(wi === 0 ? [260, 265] : [338, wi === 1 ? 282 : 298]),
  ]) {
    const key = (air.includes(id) ? '空中 ' : '') + (keysFor(wi, id) || '平攻')
    const values = scenarios.map(([d, mode]) => trial(id, wi, d, mode, 0, true))
    assert.ok(
      values.some((v) => v.damage > 0),
      'no damage in all distances for ' + id,
    )
    const expected = [id]
    while (data.moves[expected.at(-1)].follow) expected.push(data.moves[expected.at(-1)].follow)
    for (const v of values) assert.deepEqual(v.stages, expected)
    for (let actor = 0; actor < 20; actor++) {
      const test = trial(id, wi, air.includes(id) ? 24 : 36, 'dummy', actor, true)
      assert.deepEqual(test.stages, expected)
      if (!test.damage) {
        const retry = [19, 24, 30, 42, 54, 65, 90].some(
          (d) => trial(id, wi, d, 'dummy', actor, true).damage > 0,
        )
        assert.ok(retry, 'no damage in range scan for ' + actor + ' ' + wi + ' ' + id)
      }
    }
    entries++
    report.push(
      '| ' +
        [
          weapons[wi].name + ' ' + key,
          names[id],
          expected.join('→'),
          costs[id] || 0,
          ...values.map((v) => v.text),
        ].join(' | ') +
        ' |',
    )
  }
}
for (const wi of [2, 1, 0]) {
  report.push(
    '',
    '## ' + weapons[wi].name + '分段检查',
    '',
    '下表把每段单独启动，只记该段的接触。各段重新摆位，因此不能相加推算整招。路程为解锁空场沿水平轨迹的累计长度，离地为脚底最大高度，不含玩家起跳本身。特效栏依次为组件、拖尾及原始音效触发点数量。',
    '',
    '| 编号与动作 | 帧区间 | 秒 | 路程 | 离地 | 特效 | 攻击帧 | 木桩 24 | 木桩 36 | 格挡 36 | 侧移 36 | 木桩 90 | 木桩 19 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  )
  for (const id of poses.filter((x) => (shared.includes(x) ? wi > 0 : owner(x) === wi))) {
    const clip = data.moves[id]
    const count = [clip.layers.length, clip.drags.length, clip.cues.length].join(' / ')
    const windows = clip.hits.map(([x, y]) => x + '–' + y).join('、') || '—'
    const results = [[24, 'dummy'], scenarios[0], scenarios[2], scenarios[3], scenarios[4], [19, 'dummy']].map(
      ([d, mode]) => trial(id, wi, d, mode),
    )
    if (clip.hits.length)
      assert.ok(
        results.some((x) => (id === 310 ? x.strikes : x.damage)),
        'no contact for pose ' + id,
      )
    report.push(
      '| ' +
        [
          id + ' ' + (names[id] || label[id]),
          clip.start + '–' + clip.rates.at(-1)[1],
          ...result.get(id),
          count,
          windows,
          ...results.map((v) => v.text),
        ].join(' | ') +
        ' |',
    )
  }
}
for (const [id, d] of [
  [369, 180],
  [565, 180],
  [560, 90],
  [571, 90],
  [294, 660],
]) {
  assert.ok(trial(id, owner(id), d, 'far').strikes > 0, 'lost projectile ' + id)
  assert.equal(trial(id, owner(id), 660, 'offAxis').strikes, 0, 'off-axis collision ' + id)
}
assert.equal(scene.children.length, 0)
report.push(
  '',
  '## 原始文件与适配范围',
  '',
  '- tools/verify_source.py 核验 20 份 POS、71 段动作的 3,396 个 AMB 采样、86 个攻击窗口、474 条连招、334 个 EF 组件、57 段拖尾及 275 个声音事件。314 为落地插值额外读取相邻一帧。',
  '',
  '- 网页按 60 Hz 采样。原文件部分攻击区间跨越动作边界，实际判定限于当前动作。562 的两段结束帧都超过动作末帧，重叠时采用后开启的一段。空中攻击叠加相对高度，受击 100 使用原始升高轨迹，118 落下时按本机程序读取的重力 882 计算。',
  '',
  '- 攻击者和受击者的朝向、人体受击体积、击退后与场地的碰撞、贴身限位、特效混合亮度、粒子路径及个别连续命中规则由网页实现。长枪必杀气罩依次转为白、黄、红，尾雾保留蓝色。大刀和长枪必杀使用专门的特效逻辑，其余招式按 EF 组件的时间及挂点处理。空白的辅助节点只用于定位。',
  '',
  '- 贴图替代配置为 ' +
    Object.entries(data.fx.substitutes)
      .map(([x, y]) => x + ' → ' + y)
      .join('、') +
    '。部分专用特效单独处理烟雾和聚光。缺失的 ball0b00.bmp、ball0b001.bmp 用于辅助挂点，保留轨迹，不绘制贴图。',
  '',
  '- 音效替代配置为 ' +
    Object.entries(data.fx.aliases)
      .map(([x, y]) => x + ' → ' + y)
      .join('、') +
    '。缺失的 sfnoise1 省略，完全同时的同名音效合并，动作切换后不再触发上一段的延迟音效。',
  '',
  '本次核对包含 ' +
    entries +
    ' 个武器起手输入，' +
    samples +
    ' 次空场轨迹采样，' +
    runs +
    ' 次场景模拟和 ' +
    events +
    ' 次接触结算。测试范围限于本地素材包和网页实现。',
  '',
)
if (process.argv.includes('--report')) fs.writeFileSync('逐招核对.md', report.join('\n'))
console.log({ entries, samples, runs, events })
