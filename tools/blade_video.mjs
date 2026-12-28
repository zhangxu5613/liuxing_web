import assert from 'node:assert/strict'
import fs from 'node:fs'
import { data, duel, scene, V, names, idle, Directions } from './harness.mjs'
import { press } from './inputs.mjs'

// Read independently from the two HUD rows and the yellow title in BV1MJ411D7Ut P08.
// Times locate the demonstration. Health is in raw integer units, before UI scaling.
// [time, opening pose, initial distance, HP after, ANG after, expected hits, observed reaction]
const cases = [
  ['00:52.8', 295, 36, 9956, 6, [295], '向后踉跄，站稳'],
  ['00:55.6', 296, 36, 9899, 13, [296], '受击退步，保持站立'],
  ['01:00.5', 297, 36, 9823, 23, [297], '后仰摔倒，随后起身'],
  ['01:05.4', 338, 24, 9753, 32, [338], '空踢，后退站稳'],
  ['01:09.1', 565, 36, 9449, 72, [565, 565, 565, 565], '连续四击向后飞，落地倒下'],
  ['01:19.0', 299, 36, 9347, 86, [299], '向后击飞，倒地后起身'],
  ['01:25.1', 300, 36, 9297, 93, [300], '站立硬直，基本留在原地'],
  ['01:27.7', 301, 36, 9150, 100, [301], '横向甩飞，远处倒地'],
  ['01:31.9', 302, 36, 9093, 100, [302], '仅中一刀，侧翻倒地'],
  ['01:34.1', 302, 24, 8979, 100, [302, 302], '先侧倒，再被第二刀打飞'],
  ['01:40.3', 298, 36, 8890, 52, [298], '空中下劈，短距离击倒'],
  ['01:53.4', 303, 36, 8801, 64, [303], '向后击飞倒地'],
  ['01:55.8', 303, 36, 8712, 76, [303], '再次击飞倒地'],
  ['01:58.8', 303, 36, 8623, 88, [303], '再次击飞倒地'],
  ['02:12.4', 304, 36, 8514, 100, [304], '前翻下砸，目标近处翻倒'],
  ['02:18.3', 305, 36, 8431, 51, [305], '向后翻倒并滑远，出刀者同时后撤'],
  ['02:21.8', 306, 36, 8335, 64, [306], '弯腰硬直，随后站稳'],
  // The video shows the front fall. At 36 the 9.07 VM crosses and
  // lands 99 from behind. The 54-unit trial reproduces the front 95.
  ['02:26.1', 306, 54, 8124, 93, [306, 307], '先弯腰，再被追击打倒'],
  ['02:30.3', 307, 36, 8009, 100, [307], '仅追击命中，倒地'],
  ['02:43.7', 374, 36, 7811, 100, [374, 374, 374, 374, 375], '旋转四击带动目标，再下砍击飞'],
  ['02:48.1', 309, 36, 7735, 100, [309], '前冲击倒，滑移后躺地'],
  ['02:51.6', 572, 36, 7530, 47, [572, 572, 572, 572, 572, 573], '转动五击，落砍击飞'],
  [
    '02:56.0',
    310,
    36,
    6744,
    95,
    [310, 310, 312, 312, 312, 312, 313, 313, 313, 313, 331, 331],
    '站立受控，两轮翻倒，末击两次压地',
  ],
]
const terminal = {
  295: 8,
  296: 8,
  297: 113,
  338: 8,
  565: 112,
  299: 112,
  300: 8,
  301: 113,
  302: 112,
  298: 112,
  303: 112,
  304: 113,
  305: 113,
  306: 8,
  307: 113,
  374: 112,
  309: 113,
  572: 113,
  310: 113,
}
const key = {
  295: '',
  338: '',
  565: 'SSW',
  299: 'W',
  300: 'S',
  301: 'A',
  302: 'D',
  298: 'S',
  303: 'WW',
  305: 'SW',
  306: 'SS',
  374: 'AD',
  309: 'ADW',
  572: 'DA',
  310: 'ADS',
}
const fmt = (n) => (Math.abs(n) < 0.05 ? '0' : n.toFixed(1))
const disp = (from, to) => [to.x - from.x, to.y - from.y].map(fmt).join(' / ')
const rows = [],
  logs = []
let hp = 10000,
  ang = 0,
  total = 0
for (const [time, id, d, after, meter, expected, note] of cases) {
  const { a, b, step, end } = duel(0, 2, d, 18, 2)
  const startA = a.p.clone(),
    startB = b.p.clone(),
    hits = [],
    states = []
  assert.equal(a.name, '孟星魂')
  assert.equal(b.name, '孙玉伯')
  assert.equal(a.weapon.stats.attack, 130)
  assert.equal(b.weapon.stats.defense, 15)
  // The HUD shows two independent 60 ANG drops between these sequences.
  if ([298, 305].includes(id)) ang -= 60
  b.hpUnits = hp
  b.rage = ang
  a.rage = id === 310 || id === 572 || id === 565 ? 100 : 40
  const startRage = a.rage
  let frame = 0
  a.emit = (kind, e) => {
    if (kind !== 'hit') return
    hits.push({
      frame,
      pose: e.attackPose,
      window: e.window,
      loss: Math.round(e.amount * 10),
      hp: b.hpUnits,
      ang: b.rage,
      reaction: b.id,
      attacker: disp(startA, a.p),
      target: disp(startB, b.p),
    })
  }
  const tick = (cmd) => {
    step(cmd, b.ai(a, 0), false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    if (states.at(-1) !== b.id) states.push(b.id)
    // P08 frames 5173–5176 show the victim spending 60 AFTER the
    // fifth spin, before the slam. It is not a property of pose 572.
    if (id === 572 && hits.length === 5 && b.rage === 100) b.rage -= 60
    frame++
  }
  const air = id === 338 || id === 298
  if (air) {
    tick('jump')
    for (let n = 1; n < 27; n++) tick('')
  }
  tick(id in key ? press(2, key[id], 0, air) : '@' + id)
  assert.equal(a.id, id)
  let linked = false
  for (; frame < 600; ) {
    const send = id === 306 && expected.length === 2 && !linked && a.linkWindow
    tick(send ? press(2, 'SS', 306) : '')
    if (send) linked = true
    if (a.free && (b.free || b.prone)) break
  }
  assert.ok(frame < 600, time)
  assert.deepEqual(
    hits.map((h) => h.pose),
    expected,
    time,
  )
  assert.equal(b.hpUnits, after, time)
  assert.equal(b.rage, meter, time)
  assert.equal(a.damageUnits, hp - after, time)
  assert.equal(a.rage, startRage - (id === 310 ? 100 : [565, 572].includes(id) ? 60 : 0))
  assert.equal(b.id, terminal[expected.at(-1)] ?? terminal[id], time)
  if (id === 302)
    assert.deepEqual(
      hits.map((h) => h.window),
      d === 24 ? [0, 1] : [0],
    )
  if (id === 310) {
    assert.deepEqual(
      hits.map((h) => h.ang),
      [37, 27, 27, 27, 27, 27, 27, 27, 27, 27, 61, 95],
    )
    assert.deepEqual(
      hits.map((h) => h.hp),
      [7530, 7530, 7493, 7456, 7419, 7382, 7345, 7308, 7271, 7234, 6989, 6744],
    )
    assert.ok(states.includes(109) && states.includes(112) && states.includes(113))
  }
  if (id === 565)
    assert.deepEqual(
      hits.map((h) => h.hp),
      [9677, 9601, 9525, 9449],
    )
  // Test the reaction itself, in addition to the terminal stance and HUD.
  // Direction and type are visible in P08. The narrow distance bands are
  // regression checks for the local POS / AMB tracks, not pixel measurements.
  const travel = b.p.clone().sub(startB)
  const outcome = expected.at(-1)
  const forward = {
    295: [90, 20],
    296: [91, 25],
    297: [96, 34.29],
    338: [90, 25],
    565: [103, 170.3],
    299: [103, 102.71],
    300: [109, 0],
    298: [103, 34.24],
    303: [103, 61.62],
    304: [96, 17.14],
    305: [95, 72.73],
    306: [110, 0],
    307: [95, 27.27],
  }[outcome]
  if (forward) {
    assert.equal(hits.at(-1).reaction, forward[0], time)
    assert.ok(Math.abs(travel.y - forward[1]) < 0.15, time)
    if (id !== 565) assert.ok(Math.abs(travel.x) < 1, time)
  }
  if (id === 301) assert.ok(hits[0].reaction === 104 && travel.x > 165 && Math.abs(travel.y) < 2)
  if (id === 302)
    assert.ok(
      hits[0].reaction === 97 &&
        (d === 24 ? travel.x < -90 && hits[1].reaction === 105 : travel.x > 25),
    )
  if (id === 305) assert.ok(a.p.y - startA.y < -18 && b.p.distanceTo(a.p) > 126)
  if (id === 374) assert.ok(hits.at(-1).reaction === 105 && travel.x < -150)
  if (id === 309) assert.ok(hits[0].reaction === 95 && travel.y > 20 && travel.x < 0)
  if (id === 572) assert.ok(hits.at(-1).reaction === 106 && travel.y < -130)
  if (id === 310) assert.ok(hits.at(-1).reaction === 115 && travel.x < -60 && travel.y > 30)

  const title = names[id] + (linked ? ' → ' + names[307] : '')
  const shifts = hits
    .map((h) => h.loss)
    .reduce((a, n) => {
      if (a.at(-1)?.[0] === n) a.at(-1)[1]++
      else a.push([n, 1])
      return a
    }, [])
    .map(([n, c]) => n + (c > 1 ? '×' + c : ''))
    .join(' + ')
  rows.push(
    '| ' +
      [
        time,
        title,
        d,
        shifts,
        hp + ' → ' + after,
        ang + ' → ' + meter,
        note,
        states.slice(1).join(' → '),
        disp(startA, a.p),
        disp(startB, b.p),
      ].join(' | ') +
      ' |',
  )
  hits.forEach((h, j) =>
    logs.push(
      '| ' +
        [
          time,
          title,
          j + 1,
          (h.frame / 60).toFixed(3),
          h.pose,
          h.window + 1,
          h.hp,
          h.ang,
          h.reaction,
          h.attacker,
          h.target,
        ].join(' | ') +
        ' |',
    ),
  )
  total += hits.length
  hp = after
  ang = meter
  end()
}
assert.equal(hp, 6744)
assert.equal(ang, 95)
assert.equal(total, 48)
// Exercise the continuations from their real openers, without moving the
// defender or recharging either fighter between commands.
for (const [seq, expected] of [
  ['WW', [303, 304]],
  ['SS', [306, 307]],
  ['', [295, 296, 297]],
]) {
  const { a, b, step, end } = duel(0, 2, 36, 18, 2)
  const hits = []
  a.emit = (kind, e) => {
    if (kind === 'hit') hits.push(e.attackPose)
  }
  const sent = new Set()
  for (let n = 0; n < 420; n++) {
    const chain =
      a.linkWindow && !sent.has(a.id) && expected.includes(a.id) && a.id !== expected.at(-1)
    const cmd = !n ? press(2, seq) : chain ? press(2, seq, a.id) : ''
    if (chain) sent.add(a.id)
    step(cmd, b.ai(a, 0), false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
    if (n && a.free) break
  }
  assert.deepEqual(hits, expected)
  end()
}
// Replay a clean sweep and verify that a target who escapes doesn't receive scheduled damage.
for (const id of [565, 572, 310]) {
  const { a, b, step, end } = duel(0, 2, 36, 18, 2)
  a.rage = 100
  b.rage = 47
  for (let n = 0; n < 450; n++) {
    step(n ? '' : '@' + id, idle, false)
    if (a.strikes === 1 && b.p.x < 300) b.move(new V(420, 0, 0))
  }
  assert.equal(a.strikes, 1)
  end()
}
// Test both phases of the same input, plus the actual inversion of the 157 rig.
for (let actor = 0; actor < 20; actor++) {
  const { a, b, end } = duel(actor, 2, 120)
  const dir = new Directions(),
    move = new V(0, -1, 0)
  dir.push('S', 0)
  dir.release('S')
  dir.push('S', 120)
  a.tick({ ...idle, hop: dir.takeHop(), aim: 0 }, b)
  for (let k = 1; k <= 24; k++) {
    a.tick(idle, b)
    a.sync()
    if (k <= 6) assert.ok(Math.abs(a.p.y) < 1e-5)
    assert.equal(a.id, k === 24 ? 8 : 174)
  }
  assert.ok(Math.abs(a.p.y + 63.31) < 0.02)
  for (const high of [false, true]) {
    a.reset(0, 0, 0)
    const air = [],
      back = []
    for (let k = 0; k < 65; k++) {
      a.tick({ move, aim: 0, moveYaw: 0, command: k ? '' : 'jump', jumpHeld: high }, b)
      a.sync()
      if (a.jumps) {
        air.push(a.id)
        const z = (i) => a.rig.bones[i].matrixWorld.elements[14]
        back.push(Math.min(z(5), z(9)) - z(13))
      } else if (air.length) break
    }
    assert.deepEqual([...new Set(air)], [157, 158])
    assert.equal(air.length, high ? 49 : 36)
    if (actor === 0) assert.ok(Math.max(...back) > 15)
    assert.ok(high ? a.p.y < -85 && a.p.y > -90 : a.p.y < -53 && a.p.y > -58)
  }
  end()
}
assert.equal(scene.children.length, 0)
console.log(
  cases.length,
  'blade examples,',
  total,
  'hits, raw damage',
  10000 - hp,
  'final ANG',
  ang,
  '20 backsteps and 40 backward jumps',
)
if (process.argv.includes('--report'))
  fs.writeFileSync(
    '大刀视频核对.md',
    [
      '# 9.07 大刀逐招核对',
      '',
      '依据用户提供的[古扬州城第 8 集](https://www.bilibili.com/video/BV1MJ411D7Ut/?p=8)，1920 × 1080，30 帧每秒。按左上角 HP、ANG 与黄色招式名整理 ' +
        cases.length +
        ' 段，合计 ' +
        total +
        ' 次命中，含两次只扣怒的起手。孙玉伯气血从 10000 降至 6744，最后怒气 95。表中扣血与怒气均已通过网页引擎断言。',
      '',
      '## 怎样看这张表',
      '',
      '孟星魂与孙玉伯均持大刀，攻击 130、防御 15。伤害采用录像内部单位，除以 10 即网页显示值。表中时码用于定位动作。气血与怒气延续上一段，孙玉伯的怒气在落崖险前、伯乐难寻前及狂风第五转与落砍之间各降了 60。测试显式复现这三次外部变化，不把它们算成刀招的扣怒效果。腥风起手对手 47 → 37 → 27，接着两轮各四击，每击先加 5 怒再扣 5 怒，最后两击各扣 245 血。',
      '',
      '动作表现一栏来自画面。姿势编号和位移来自网页 60 Hz 实测。右移 / 前移相对开招时的朝向，负值表示反向，均为场景单位。每段单独从表列间距、正面相对开始，段内不改站位。对手按实战规则受击，不反击，记录到双方完成动作或倒地。录像镜头会转动，无法直接读出世界坐标，测试间距与位移不代表原片量尺。',
      '',
      '普通招式经方向键解析。吞日斩、殒星斩、人仰马翻及单独命中的赤兔穷追按动作编号隔离测试。项背汗血接赤兔穷追为连续输入。空中动作先起跳，27 步后攻击。另在起距 36 下测试平攻三连、前前攻接前前攻和后后攻接后后攻，保留前招造成的位移与受击姿势。视频全程没有提供原始按键时间。',
      '',
      '| 视频定位 | 招式 | 起距 | 各击扣血 | HP | 怒气 | 画面中的对手 | 网页受击姿势 | 我方右 / 前 | 对方右 / 前 |',
      '|---|---|---:|---|---|---|---|---|---|---|',
      ...rows,
      '',
      '8 为持刀站立，90、91 为退步，109、110 为站立硬直，95–99 为跌倒，103–106 为各向击飞，114、115 为倒地受击，112、113 为两种躺地姿势。',
      '',
      '## 平攻、后前攻和防御时的推挤',
      '',
      '[查看半速演示](大刀受击与推挤.mp4)。从训练逻辑逐帧读取场景坐标、骨骼和刀的位置，再用固定侧面视角单独渲染。黄线起点为对手的初始位置。演示省略舞台和特效。',
      '',
      '同一组输入通过页面按键和鼠标事件执行，比较仍固定陪练的旧版与本次构建。每段从训练场默认站位重新开局，段内没有复位。测试使用本地 DOM 模拟环境，记录主循环和模型位置，未启动浏览器 WebGL。表中位移为冷燕离开起点的最大水平距离。',
      '',
      '| 操作 | 旧版 | 修复版 | 冷燕剩余气血 |',
      '|---|---:|---:|---:|',
      '| 连续三次左键 | 0 | 79.29 | 182.3 |',
      '| S → W → 左键 | 0 | 72.73 | 191.7 |',
      '| G 打开陪练格挡，按 W 跑 1.5 秒 | 0 | 29.90 | 200 |',
      '',
      '第 8 集在 00:52.8、00:55.6、01:00.5 分开演示前三刀，期间有走位。第一刀退步，第二刀受击弯腰，第三刀仰倒。02:18.3 的伯乐难寻命中后，双方迅速拉开，孙玉伯在远处躺倒，约 02:19.4 开始起身。不能把两人间距的增量全部算作受击位移。',
      '',
      '用 154 份 9.07 MRC 筛选附近出招与正面受击同步出现的片段。下表列受击前一包至下一动作首包的水平距离中位数，以及受击首包至下一动作首包的时差中位数。前两刀单击时长剔除了中途再受击的片段。网络采样有时差，双方原有速度、朝向、其他人的碰撞也会影响结果。附近同时出现的两种姿势不能单独证明一次命中。',
      '',
      '| 对手动作 | 回放候选段 | 回放位移 | 网页单招位移 | 回放时长 | 网页动作时长（从可见动作计） |',
      '|---|---:|---:|---:|---:|---:|',
      '| 蚀月斩退步 90 | 44 | 19.54 | 20.00 | 549 毫秒 | 550 毫秒 |',
      '| 吞日斩退步 91 | 61 | 24.15 | 25.00 | 548 毫秒 | 550 毫秒 |',
      '| 殒星斩跌倒 96 → 113 | 25 | 33.24 | 34.29 | 656 毫秒 | 667 毫秒 |',
      '| 伯乐难寻翻倒 95 → 113 | 13 | 71.28 | 72.73 | 697 毫秒 | 700 毫秒 |',
      '',
      '从实际扣血计时，9.07 网页的 96 和 95 到倒地分别为 800 和 833 毫秒，包含受击过渡。默认训练对手冷燕，起距 36，连续输入平攻，双方不复位。第一刀退 20，第二刀再退 25，第三刀再退 34.3，倒地后距起点 79.3。回放中另有 35 段 90 直接转 91，间隔中位数 504 毫秒，网页该场景约 533 毫秒。后前攻单独命中时，对手退 72.7，自己后撤 18.5，最终相距约 127。守住时改走对应武器格挡动作。',
      '',
      '推进按双方身体接触处理，和武器命中的格挡退步分开计算。长按前进顶住防御姿势的候选样本只有 3 段，来自 rec154-06-002 的 4333.8 秒、4335.5 秒和 rec999-048 的 1381.5 秒。间距中位数 6.87，守方平移速度中位数 22.84 单位每秒。网页取 7 为最小间距，前倾时根据骨盆、脊柱和头部的位置扩大身体碰撞范围。顶住对手后每秒最多推行约 23 个单位。武器命中后按受击动作移动，避免同时重复施加推力。这些估算仍有误差。',
      '',
      'tools/contact907.py 可重算回放统计。tools/contact.mjs 用 20 组角色朝向、4 个起距分别测平攻和后前攻。起距 54 有两组后前攻没有接触模型，保留落空结果。另测默认出场点、三种防御武器、交换攻守、双方对冲和场地边界。',
      '',
      '## 后跳与受击时间',
      '',
      '00:58.2–00:58.8 可见后仰、脚越过头部、收腿和落地。网页 S 加空格走 157 → 158，点按腾空约 0.60 秒，长按约 0.82 秒。双点 S 单独走 174，起步约 0.1 秒，整段约 0.4 秒，AMB 位移 63.31。20 个角色均检查了动作与距离，另检查孟星魂翻身时脚高于头。',
      '',
      '横移和后退速度取自 9.07 MRC 朝向稳定片段，右移 689 段、左移 703 段、后退 1178 段，速度中位数约 42.8、42.8、42.7。从静止后跳的水平初速取 143 接 157 的 2545 段稳定样本估值 58.47。先走再跳的侧向和后退初速参考四方阵实测作近似。短跳、高跳和重力来自本地程序。',
      '',
      '持续攻击按 30 帧中的约 6 帧重新验碰撞。第 8 集雷斩在第 2074、2080、2086、2093 帧扣血。9.07 回放 cup-006 的 137.944 秒起，受击事件相对时刻为 0、201、412、614 毫秒，气血 534 → 458 → 382 → 306 → 230。网页按 60 Hz 离散采样，允许不同站位和闪避改变命中次数。未设置跨招的全局伤害间隔。',
      '',
      '雷斩的四次击飞会改变后续追击距离，详见[追地复核](追地复核.md)。[另见所有武器原包参数](全武器核对.html)。',
      '',
      '## 网页逐击记录',
      '',
      '段内时间从各自测试起点计，空中招式从起跳算。位置为该次命中时的累计位移。',
      '',
      '| 视频定位 | 招式 | 击次 | 段内秒 | 动作 | 攻击窗 | HP | 怒气 | 受击姿势 | 我方右 / 前 | 对方右 / 前 |',
      '|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|',
      ...logs,
      '',
    ].join('\n'),
  )
