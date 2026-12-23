import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Texture } from 'three'
import { data, duel, idle, names, tex, scene, V } from './harness.mjs'
import { press, keysFor } from './inputs.mjs'

// BV1MJ411D7Ut P07. Zero-based HUD frames at 30 Hz. Read the two
// independent meter rows. No source frame number is used to schedule a hit.
// [pose, distance, video frames, HP after, ANG after, web victim states, observed outcome, options]
const cases = [
  [338, 22, [1707], 9940, 8, [90, 7], '空踢后退步，站稳'],
  [279, 36, [1826], 9903, 13, [90, 7], '胸口受击，后退站稳'],
  [280, 36, [1935], 9854, 19, [91, 7], '被刺退，仍站立'],
  [281, 36, [2179], 9794, 27, [91, 7], '受击弯身，退开站稳'],
  [285, 36, [2303], 9734, 35, [100, 118, 7], '挑起后垂直落下，近处站稳'],
  [284, 36, [2396], 9668, 44, [91, 7], '打退，保持站立'],
  [282, 22, [2496], 9596, 54, [114, 112], '空中下插，近处倒地'],
  [286, 24, [2750, 2756, 2762], 9485, 69, [91, 103, 112], '连续受击，末段击飞倒地'],
  [286, 33, [2905, 2914], 9411, 79, [91, 7], '只中前段两下，退步后站稳'],
  [286, 29, [3006, 3013, 3019], 9300, 94, [91, 103, 112], '转枪三击，墙边倒地'],
  [286, 12, [3187, 3194, 3210], 9189, 100, [91, 103, 112], '先退步再翻倒'],
  [286, 10, [3261, 3267, 3274, 3280], 9041, 100, [91, 103, 112], '再转四击，倒地后起身', { angle: 130 }],
  [289, 60, [3457], 8941, 100, [103, 112], '后段扫到，飞出倒地', { angle: -20, defender: -90 }],
  [289, 36, [3534], 8841, 100, [100, 118, 7], '近身上挑，腾空再落下'],
  [288, 36, [3722, 3729], 8755, 100, [98, 99, 112], '旋转打飞，滑出后倒地'],
  [288, 24, [3802, 3809], 8669, 100, [98, 99, 112], '再中两次，侧翻倒地'],
  [288, 20, [3869, 3875, 3888], 8540, 100, [98, 110, 7], '旋转两击后补刺，弯身再站稳', { angle: -80 }],
  [287, 21, [4031], 8480, 100, [97, 112], '回身一击，侧倒'],
  [287, 26, [4097], 8420, 100, [97, 112], '俯视角一击，击退倒地'],
  [
    287,
    20,
    [4193, 4202],
    8300,
    100,
    [95, 98, 112],
    '两次命中，翻倒后滑远',
    { angle: -100, defender: 90 },
  ],
  [283, 36, [4362], 8217, 100, [97, 112], '撑枪旋踢，翻出后倒地'],
  [290, 36, [4670], 8128, 52, [96, 113], '横扫一击，仰倒滑移', { spend: 60 }],
  [291, 36, [4782], 8006, 69, [103, 112], '下劈击飞，远处倒地'],
  [292, 65, [5600], 7929, 19, [103, 112], '撑杆前翻，目标被踢飞倒地', { spend: 60 }],
  [571, 36, [5842], 7657, 57, [103, 112], '前冲一击，对手撞向墙边倒地'],
  [562, 36, [5961, 5966, 5972, 5997], 7411, 89, [100, 95, 113, 103, 112], '旋风抬起、摔落，重击再飞出'],
  [
    293,
    24,
    [6676, 6682, 6688, 6694, 6775, 6790, 6796, 6802, 6808],
    6758,
    93,
    [103, 112, 176, 103, 112],
    '气罩四击倒地，起身前滚再中气罩，冲击四次飞远',
    { spend: 60, roll: 176, spin: 5 },
  ],
  [
    293,
    36,
    [
      7295, 7307, 7313, 7322, 7328, 7334, 7340, 7346, 7352, 7359, 7365, 7371, 7377, 7383, 7389, 7396,
      7403, 7409, 7415, 7421, 7427, 7433, 7439,
    ],
    5267,
    100,
    [103, 112],
    '墙边气罩十五击，冲击八击，沿墙落地',
    { wall: 495, spin: 15 },
  ],
]
const loss = {
  338: 60,
  279: 37,
  280: 49,
  281: 60,
  282: 72,
  283: 83,
  284: 66,
  285: 60,
  286: 37,
  287: 60,
  288: 43,
  289: 100,
  290: 89,
  291: 122,
  292: 77,
  293: 37,
  294: 117,
  562: 20,
  563: 186,
  571: 272,
}
const gain = {
  338: 8,
  279: 5,
  280: 6,
  281: 8,
  282: 10,
  283: 11,
  284: 9,
  285: 8,
  286: 5,
  287: 8,
  288: 6,
  289: 14,
  290: 12,
  291: 17,
  292: 10,
  293: 0,
  294: 16,
  562: 2,
  563: 26,
  571: 38,
}
// A texture object per exported file exercises material creation, the
// particle tracks and cleanup without a GPU or fetching remote assets.
for (const name in data.textures) tex[name] = new Texture()
const stamp = (i) =>
  String(Math.floor(i / 1800)).padStart(2, '0') + ':' + ((i / 30) % 60).toFixed(2).padStart(5, '0')
const fmt = (n) => (Math.abs(n) < 0.05 ? '0' : n.toFixed(1))
const shift = (a, b) => [b.x - a.x, b.y - a.y].map(fmt).join(' / ')
const rows = [],
  logs = [],
  seen = new Set(),
  sounds = new Set()
let hp = 10000,
  ang = 0
for (const [id, d, frames, after, meter, expected, note, opt = {}] of cases) {
  const { a, b, step, end } = duel(0, 1, d, 17, 1)
  assert.equal(a.name, '孟星魂')
  assert.equal(b.name, '高寄萍')
  assert.equal(a.weapon.stats.attack, 115)
  assert.equal(b.weapon.stats.defense, 15)
  if (opt.wall) {
    a.reset(0, opt.wall - d, 0)
    b.reset(0, opt.wall, Math.PI)
  }
  if (opt.angle != null) a.locked = false
  b.face += ((opt.defender ?? 0) * Math.PI) / 180
  const startA = a.p.clone(),
    startB = b.p.clone()
  const name = names[id],
    time = stamp(frames[0]),
    which = time + ' ' + name
  const hits = [],
    states = [],
    colors = new Set()
  let frame = 0,
    peak = 0,
    lift = 0,
    linked = false,
    sound = '',
    smoke = false
  // Opponent spends separately between takes. Attacker is refilled by
  // the video operator before each special, and earns nothing on hit.
  ang -= opt.spend || 0
  b.hpUnits = hp
  b.rage = ang
  const cost = id === 293 ? 100 : [562, 571].includes(id) ? 60 : 0
  a.rage = cost ? 100 : 0
  a.emit = (kind, e) => {
    if (kind === 'sound' && /^w07hit/.test(e)) sound = e
    if (kind !== 'hit') return
    const j = hits.length
    const pose = id === 293 && j >= opt.spin ? 294 : id === 562 && j === 3 ? 563 : id
    assert.equal(e.attackPose, pose, which)
    seen.add(pose)
    assert.equal(e.amount * 10, loss[pose], which)
    assert.equal(b.hpUnits, (hits.at(-1)?.hp ?? hp) - loss[pose], which)
    assert.equal(b.rage, Math.min(100, (hits.at(-1)?.ang ?? ang) + gain[pose]), which)
    const effect = data.fx.spearImpacts[b.id]
    assert.equal(sound, effect.sound)
    sounds.add(sound)
    assert.equal(b.poseFx.layers.length, effect.layers.length)
    assert.ok(b.poseFx.layers.some((l) => l.mesh && l.track.kind === 'BILLBOARD' && l.track.texture))
    if (id === 562 && j === 2) assert.ok(b.jump > 35 && b.jumps === 1)
    if (id === 562 && j === 3) assert.equal(b.jump, 0)
    hits.push({
      pose,
      frame,
      hp: b.hpUnits,
      ang: b.rage,
      window: e.window,
      react: b.id,
      sound,
      attacker: shift(startA, a.p),
      target: shift(startB, b.p),
    })
  }
  const tick = (command) => {
    let target = opt.angle != null ? idle : b.ai(a, 0)
    if (frame === opt.roll) {
      assert.ok(b.prone)
      target.move = new V(0, -1, 0)
      target.aim = Math.PI
    }
    step(
      command,
      target,
      false,
      opt.angle != null ? (opt.angle * Math.PI) / 180 : Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y),
    )
    if (states.at(-1) !== b.id) states.push(b.id)
    if (a.id === 293 && a.spear.sphere.visible) {
      const { r, g, b: blue } = a.spear.sphere.material.color
      if (r > 0.9 && blue > 0.9) colors.add('white')
      if (g > 0.9 && blue < 0.1) colors.add('yellow')
      if (g < 0.1 && blue < 0.1) colors.add('red')
    }
    if (a.id === 294 && a.spear.wake.visible) smoke = true
    if (a.state === 'attack') assert.equal(a.rage, cost ? 100 - cost : 0, which)
    peak = Math.max(peak, b.jump)
    lift = Math.max(lift, a.jump)
    frame++
  }
  const air = [338, 282, 283].includes(id)
  if (air) {
    tick('jump')
    while (frame < 27) tick('')
  }
  const opener = id === 283 ? 282 : id
  tick([280, 281].includes(id) ? '@' + id : press(1, keysFor(1, opener), 0, air))
  assert.equal(a.id, opener, which)
  while (frame < 520) {
    const link = id === 283 && !linked && a.linkWindow
    tick(link ? press(1, 'S', 282) : '')
    if (link) linked = true
    if (a.free && (b.free || b.prone)) break
  }
  assert.ok(frame < 520, which)
  assert.equal(hits.length, frames.length, which)
  assert.equal(b.hpUnits, after, which)
  assert.equal(b.rage, meter, which)
  assert.equal(a.damageUnits, hp - after, which)
  assert.equal(a.rage, cost ? 100 - cost : 0)
  assert.deepEqual(states.slice(1), expected, which)
  const dx = b.p.x - startB.x,
    dy = b.p.y - startB.y
  const distance = Math.hypot(dx, dy)
  const bands = {
    338: 25,
    279: 25,
    280: 30,
    281: 40,
    284: 40,
    282: 0,
    283: 74.3,
    290: 51.4,
    291: 136.94,
    292: 178.5,
    571: 85.6,
    562: 95.7,
  }
  if (id in bands) assert.ok(Math.abs(distance - bands[id]) < 0.25, which + ' ' + distance)
  if ([338, 279, 280, 281, 284, 290, 291, 292, 571, 562].includes(id))
    assert.ok(dy > 0 && Math.abs(dx) < 5, which)
  // The two lifts have different TargetMove and measured peak heights.
  if (id === 285 || (id === 289 && !opt.angle)) {
    assert.equal(peak, id === 285 ? 30 : 66.5, which)
    assert.ok(distance < 1, which)
  }
  if (id === 289 && opt.angle) assert.ok(hits[0].window === 1 && distance > 65)
  if (id === 286) assert.ok(frames.length === 2 ? dy === 20 : dy > 75)
  if (id === 288) assert.ok(distance > 70 && dx < 0)
  if (id === 287) assert.ok(distance > 70 && a.p.y < startA.y)
  if (id === 292) assert.ok(a.p.y - startA.y > 180)
  if (id === 562) assert.ok(peak > 40 && lift > 70)
  if (id === 293) {
    assert.deepEqual([...colors], ['white', 'yellow', 'red'])
    assert.ok(smoke && !a.spear.root.visible)
    assert.ok(opt.wall ? distance < 12 : dy > 400)
    assert.deepEqual(
      hits
        .filter((h) => h.pose === 294)
        .slice(1)
        .map((h, i) => h.frame - hits[opt.spin + i].frame),
      Array(frames.length - opt.spin - 1).fill(12),
    )
  }
  const parts = []
  for (const [i, h] of hits.entries()) {
    const n = loss[h.pose]
    if (parts.at(-1)?.[0] === n) parts.at(-1)[1]++
    else parts.push([n, 1])
    logs.push(
      '| ' +
        [
          time,
          name,
          i + 1,
          frames[i],
          (h.frame / 60).toFixed(3),
          h.pose,
          h.window + 1,
          h.hp,
          h.ang,
          h.react,
          h.sound,
          h.attacker,
          h.target,
        ].join(' | ') +
        ' |',
    )
  }
  const moves = parts.map(([v, n]) => v + (n > 1 ? '×' + n : '')).join(' + ')
  const detail = opt.wall
    ? '，墙边'
    : opt.angle != null
      ? '，转向 ' + opt.angle + '°，对手 ' + (opt.defender || 0) + '°'
      : ''
  rows.push(
    '| ' +
      [
        time,
        name,
        d + detail,
        moves,
        hp + ' → ' + after,
        ang + ' → ' + meter,
        note,
        expected.join(' → '),
        shift(startA, a.p),
        shift(startB, b.p),
      ].join(' | ') +
      ' |',
  )
  hp = after
  ang = meter
  end()
}
assert.equal(hp, 5267)
assert.equal(ang, 100)
assert.equal(logs.length, 76)
assert.equal(seen.size, Object.keys(loss).length)
assert.equal(sounds.size, 3)
console.log(
  cases.length,
  'P07 demonstrations,',
  logs.length,
  'impacts,',
  seen.size,
  'attack poses,',
  10000 - hp,
  'raw damage, final ANG',
  ang,
)

// Continuous inputs with the defence, displacement and resulting hit pose intact.
for (const [opener, sequence] of [
  [279, [279, 280, 281]],
  [282, [282, 283]],
]) {
  const { a, b, step, end } = duel(0, 1, opener === 282 ? 19 : 36, 17, 1)
  const strikes = [],
    sent = new Set()
  a.emit = (kind, e) => {
    if (kind === 'hit') strikes.push(e.attackPose)
  }
  const start = opener === 282 ? 27 : 0
  for (let t = 0; t < 300; t++) {
    const link = a.linkWindow && !sent.has(a.id) && a.id !== sequence.at(-1)
    const seq = opener === 282 ? 'S' : ''
    const action =
      t < start
        ? t
          ? ''
          : 'jump'
        : t === start
          ? press(1, seq, 0, start > 0)
          : link
            ? press(1, seq, a.id)
            : ''
    if (link) sent.add(a.id)
    step(action, b.ai(a, 0), false)
    if (t > start && a.free && (b.free || b.prone)) break
  }
  assert.deepEqual(strikes, sequence)
  if (opener === 279) {
    assert.ok(Math.abs(b.p.y - 36 - 95) < 0.01)
    assert.equal(a.damageUnits, 146)
    assert.equal(b.rage, 19)
  }
  end()
}
// Negative control only. Leaving the volume must stop the attack even
// with a long active window and even after the beam has started.
for (const id of [286, 288, 562, 293, 294]) {
  const { a, b, step, end } = duel(0, 1, id === 294 ? 220 : 22, 17, 1)
  a.rage = 100
  let hpAtExit
  for (let t = 0; t < 380; t++) {
    step(t ? '' : press(1, keysFor(1, id === 294 ? 293 : id)), idle, false)
    if (a.strikes && !hpAtExit) {
      assert.equal(a.id, id)
      hpAtExit = b.hpUnits
      b.move(new V(310, 0, 0))
    }
  }
  assert.equal(a.strikes, 1, 'escape from ' + id)
  assert.equal(b.hpUnits, hpAtExit)
  end()
}
assert.equal(scene.children.length, 0)
for (const t of Object.values(tex)) t.dispose()

if (process.argv.includes('--report'))
  fs.writeFileSync(
    '长枪视频核对.md',
    [
      '# 9.07 长枪逐招核对',
      '',
      '用户提供的[夜洛阳城第 7 集](https://www.bilibili.com/video/BV1MJ411D7Ut/?p=7)为 1920 × 1080、30 帧每秒。按黄色招式名及左上角第二行 HP、ANG 分出 28 段，合计 76 次命中。孟星魂与高寄萍都持长枪，攻击 115、防御 15。视频内部气血 10000 → 5267，最终怒气 100。网页常规血量显示为内部数除以 10。',
      '',
      '本地生成的[受击与位移半速演示](长枪受击与位移.mp4)取自训练场真实按键、骨骼与武器轨迹，省略场景、特效和声音。五段统一使用训练场起距 36。该站位下河东狮吼两击，万圣龙王破五击。下表另测录像中的站位变化。',
      '',
      '## 对照方法',
      '',
      '按首次扣血标出视频时间，逐击帧号从零开始，取读数附近清晰的一帧。视频提供命中数、读数和受击表现。网页 60 Hz 的测试坐标、操作时机与姿势编号另列。位移用场景单位，按初始两人连线计算右移 / 前移，负值为反向。时间、角度和距离是便于复测的网页设置，原片没有世界坐标或按键日志。',
      '',
      '每段独立开局，承接上一段的 HP 和怒气。第 4550、4888、6116 帧附近，受击方在两段演示之间另减 60 怒，分别为 100 → 40、69 → 9、89 → 29。测试单独处理这三次变化。视频中攻击方另有补满怒气的操作，网页普通攻击不回怒。狂龙穿心破和伏龙翔天破各耗 60，万圣龙王破起手耗 100。',
      '',
      '默认正面锁定。表中转向表示解除锁定后的攻击朝向与双方连线的夹角，对手角度以正对出招者为零。开局指定相对站位后，段内只走游戏逻辑。进、挑按动作号隔离检查，其他段通过方向指令。跋扈飞扬从空中坠接出，前招落空。另测平攻三连和坠接跋扈飞扬的连续命中。',
      '',
      '| 视频定位 | 招式 | 起距与转向 | 各击扣血 | HP | 怒气 | 画面中的对手 | 网页受击姿势 | 我方右 / 前 | 对方右 / 前 |',
      '|---|---|---|---|---|---|---|---|---|---|',
      ...rows,
      '',
      '7 为持枪站立，90、91 为退步，95–99 为翻倒，100 → 118 为上挑后回落，103 为击飞，110 为弯身硬直，112、113 为倒地，114 为压倒，176 为前滚。',
      '',
      '## 位移和多段命中',
      '',
      '起距 36 连续平攻，三下分别推退 25、30、40，气血共扣 146。9.07 实战回放中以附近出招和受击姿势同时出现为筛选条件，刺接 90 后恢复行动有 181 段，时长中位数 396 毫秒，位移中位数 24.04。打接 91 有 157 段，398 毫秒、37.88。虬龙扫暴阵接 103 再到 112 有 80 段，645 毫秒、137.02。应龙空翔蹴对应 47 段，646 毫秒、179.85。回放网络采样有间隔，临近动作只能用来估计，不能逐次证明命中。',
      '',
      '河东狮吼的两击只打退，三击和四击样例进入击飞段。力拔河山的前段上挑和后段击飞分别测试。第 7 集的伏龙翔天破在倒三角气罩内三击各扣 20，第三击时对手仍在空中，落地后重击再扣 186。虬龙扫暴阵 8128 → 8006，使用原包单精度百分比常量计算 120% 修正，取整后加 22，扣防后为 122。',
      '',
      '另查 9.07 回放中受击消息后的气血记录。rec1164-000 的 705.908 秒和 874.216 秒分别为 1632 → 1510、1462 → 1340，均扣 122。相同取整规则也修正了轻剑血残气丧，rec20-000 的 117.530 秒和 117.873 秒对应 366 → 239 → 112，每击扣 127。大刀腥风最后落砸每击仍扣 245。',
      '',
      '万圣龙王破空地样例从相距 24 开始。气罩四击后目标倒地，第 176 个模拟步输入前滚，再中气罩一次与冲击四次。墙边样例从相距 36、对手纵坐标 495 开始，靠四方阵边界限制击飞，气罩十五击、冲击八击。末段保留近身兵器、身体、收缩球和两层远程冲击。持续接触间隔取自本机程序的 0.2 秒，每次重新检测碰撞。额外离场测试验证脱离范围会停伤。命中数随距离、角度和对手动作变化。',
      '',
      '第 7 集与网页逐击时刻仍有差异。例如墙边气罩第一击至第二击，视频约 0.40 秒，网页约 0.62 秒。气罩受击起步时间、转招混合及墙边的替代场地按录像估计。单次末段正面击飞完整位移约 136.94，连击会打断上一段，边界也会截断位移。',
      '',
      '气罩颜色、枪刃拖尾、命中闪光与落地烟尘沿用 POS 和 EF 轨迹，按受击姿势选用 W07BL 对应的三种击中音。精简包中部分透明或纯黑贴图使用同包亮斑替代，冲击尾雾仍用蓝色模拟。测试检查纹理引用、颜色、声音选择、特效生命周期及碰撞，未验证浏览器逐像素渲染或音频输出。',
      '',
      '## 逐击明细',
      '',
      '网页秒数自该段测试起点计算，空中招式从起跳计时。姿势、音效、位移均为网页结果。每一击都检查等量扣血、受击怒气及对应动作，逐段校验末尾读数。',
      '',
      '| 视频定位 | 招式 | 击次 | 视频帧 | 网页秒 | 动作 | 攻击窗 | HP | 怒气 | 受击姿势 | 击中音 | 我方右 / 前 | 对方右 / 前 |',
      '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|',
      ...logs,
      '',
    ].join('\n'),
  )
