import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { data, names, weapons, duel, idle, scene } from './harness.mjs'
import { owner, poses } from './inputs.mjs'

const fixture = JSON.parse(readFileSync('tools/guard907.json'))
const impact = JSON.parse(readFileSync('tools/impact907.json'))
const { a, b, end } = duel(0, 0, 200)
const pressed = { ...idle, guard: true, aim: Math.PI }
const ms = (n) => Math.round((n * 1000) / 60)
const stance = (id) => (id >= 103 && id <= 106 ? 'launch' : id >= 95 && id <= 99 ? 'down' : 'hurt')
// This is a timing unit test, independent of contact geometry. Actual
// hit, displacement, rage and transition tests run in all-combos.mjs.
function duration(pose, value, window) {
  b.reset(0, 200, Math.PI)
  if (window == null) b.start(stance(pose), pose, 30, 0, value)
  else a.applyHitReaction(b, window, pose, 1)
  let prone, land, rise, suspended
  for (let t = 1; t < 600; t++) {
    b.tick(pressed, a)
    assert.ok(Number.isFinite(b.f + b.p.y + b.jump))
    if (b.prone && !prone) {
      prone = t
      suspended = b.time
    }
    if (b.id === 118) land ??= t
    if (b.state === 'rise') rise ??= t
    if (b.state === 'guard') {
      if (prone) {
        assert.ok(rise && rise > prone)
        // A launch may have spent part of the hold suspended in the air.
        const remaining = Math.ceil((value - suspended) * 60 - 1e-6) + 9
        assert.equal(rise - prone, Math.max(1, remaining))
      }
      assert.ok(!b.jumps)
      return { ticks: t, prone, land, rise }
    }
    assert.notEqual(b.state, 'attack')
  }
  assert.fail('No guard after ' + pose + ' ' + value)
}
const details = [],
  rows = [],
  lights = [],
  compare = [],
  observed = new Set()
let windows = 0,
  directions = 0
for (const pose of poses) {
  const c = data.moves[pose]
  if (!c.hits.length) continue
  if (a.wi !== owner(pose)) {
    a.wi = owner(pose)
    a.rig.equip(a.wi)
  }
  a.reset(0, 0, 0)
  a.start('attack', pose)
  for (const [i, hit] of c.hits.entries()) {
    const value = hit[5]
    const row = [
      pose === 338 ? '长枪 / 大刀 / 重锤' : weapons[owner(pose)].name,
      (names[pose] || c.combat.sourceName || '动作') + ' ' + pose,
      hit[0] + '–' + hit[1],
      value,
      hit[11],
    ]
    const record = [...row]
    windows++
    for (const raw of hit.slice(6, 10)) {
      const id = raw || hit[2]
      const { ticks, prone, land, rise } = duration(id, value, i)
      if (land) assert.ok(ticks > land)
      if (prone) assert.ok(ticks > rise)
      if (id <= 94) assert.ok(ticks >= 23)
      if (id === 109 && value === 3) assert.ok(ticks >= 210)
      observed.add(id)
      directions++
      row.push(id + ' / ' + ms(ticks) + ' / ' + ticks)
      record.push(id, ms(ticks), ticks)
    }
    rows.push(record)
    details.push('| ' + row.join(' | ') + ' |')
  }
}
assert.equal(directions, 1072)
assert.equal(windows, 268)
a.reset(0, 0, 0)
for (const [type, id, value, n, mid] of fixture.rows) {
  const { ticks, prone, rise, land } = duration(type === 'rise' ? 103 : id, value)
  const elapsed = ms(type === 'rise' ? rise - prone : type === 'land' ? ticks - land : ticks)
  const diff = elapsed - mid
  // One MRC snapshot interval. Do not fit individual records or outliers.
  if (n >= 5) assert.ok(Math.abs(diff) <= 50, [type, id, value, n, mid, elapsed].join('/'))
  compare.push(
    '| ' +
      [
        type === 'rise'
          ? '112、113 → 起身或滚动'
          : type === 'land'
            ? '118 → 防御'
            : (id === 90 ? '90–94' : id) + ' → 防御',
        value,
        n,
        mid,
        elapsed,
        diff,
      ].join(' | ') +
      ' |',
  )
}
// A new hit during the grounded hold replaces the old recovery, never
// inheriting a nearly-expired timer, and a single early roll isn't queued.
b.reset(0, 200, Math.PI)
b.start('launch', 103, 30, 0, 1)
for (let t = 0; t < 80 && !b.prone; t++) b.tick(pressed, a)
assert.ok(b.prone)
for (let t = 0; t < 68; t++) b.tick(pressed, a)
assert.ok(b.prone)
b.start('hurt', 114, 30, 0, 0.5)
for (let t = 0; t < 80 && !b.prone; t++) b.tick(pressed, a)
assert.ok(b.prone)
b.tick({ ...idle, command: 'dodge' }, a)
for (let t = 0; t < 38; t++) b.tick(idle, a)
assert.ok(b.prone)
b.tick(pressed, a)
assert.equal(b.state, 'rise')
end()

// From the first HP decrease, hold guard until it takes effect. A
// second contact resets the clock, so measure from the last HP change.
const short = []
for (const [w, weapon] of weapons.entries()) {
  const { a, b, step, end } = duel(0, w, 24)
  let last, count = 0, guard
  for (let frame = 0; frame < 180; frame++) {
    const hp = b.hpUnits
    step(frame ? '' : 'light', last == null ? idle : pressed, false)
    if (b.hpUnits < hp) {
      last = frame
      count++
    }
    if (b.state === 'guard') {
      guard = frame
      break
    }
  }
  const ticks = guard - last
  assert.equal(ticks, [31, 31, 40, 31, 31, 46, 31, 31, 31][w], weapon.name)
  if (ticks === 31) short.push(ms(ticks))
  lights.push([weapon.name, weapon.light[0], count, ms(ticks), ticks])
  end()
}
// Keep both clocks. Snapshots start on a visible pose, live play on
// the HP debit. Exclude sparse samples when checking the guard median.
const dense = impact.guard.filter(([attack, id, value, total, , n, last]) => {
  assert.ok(data.moves[attack].hits.some((h) => h[5] === value && h.slice(6, 10).includes(id)))
  return total <= 65 * n && last <= 65
})
const times = dense.map((r) => r[3]).sort((a, b) => a - b)
const median = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2
assert.ok(times.length >= 20 && short.length === 7)
for (const t of short) {
  assert.ok(Math.abs(t - median) <= ms(1))
  assert.ok(Math.abs(t - impact.idle.median) <= ms(1))
}

// Early links beat a held guard. Later links in the same legal input
// window can still be blocked without changing either attack's speed.
for (const w of [1, 2, 3, 4, 7, 8]) {
  for (const phase of [0, 0.8, 1]) {
    const { a, b, step, end } = duel(0, w, 24)
    let sent = false,
      guardAt,
      frame = 0
    const contacts = []
    a.emit = (event, e) => {
      if (event === 'hit') contacts.push({ frame, id: e.attackPose, blocked: e.blocked })
    }
    for (; frame < 150 && contacts.length < 2; frame++) {
      let button = frame === 0 ? 'light' : ''
      if (!sent && a.linkWindow) {
        const [lo, hi] = a.linkWindow
        if (a.clip.start + a.f + 1e-6 >= lo + Math.floor((hi - lo) * phase)) {
          sent = true
          button = 'light'
        }
      }
      step(button, contacts.length ? pressed : idle, false, Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y))
      if (b.state === 'guard') guardAt ??= frame
    }
    assert.deepEqual(
      contacts.map((x) => x.id),
      weapons[w].light.slice(0, 2),
    )
    assert.equal(contacts[0].blocked, false)
    assert.equal(contacts[1].blocked, phase === 1 || (phase === 0.8 && w !== 8))
    if (contacts[1].blocked) {
      assert.equal(guardAt - contacts[0].frame, w === 2 ? 40 : 31)
      assert.ok(guardAt <= contacts[1].frame)
    } else assert.equal(guardAt, undefined)
    if (w === 8) {
      const ref = fixture.blocked.find(([i, j]) => i === 461 && j === 462)
      if (phase === 0) {
        assert.ok(Math.abs(ms(duration(90, 0).ticks) - ref[3]) <= 50)
        assert.ok(Math.abs(ms(contacts[1].frame - contacts[0].frame) - ref[4]) <= 50)
      }
      if (phase === 1)
        assert.ok(Math.abs(ms(contacts[1].frame - guardAt) - (ref[4] - ref[3])) <= 50)
    }
    end()
  }
}
assert.equal(scene.children.length, 0)
console.log(
  windows,
  'Attack windows,',
  directions,
  'directional cases,',
  observed.size,
  'target poses,',
  compare.length,
  'replay groups',
)
console.log(lights.length, 'light attacks, 18 link timings, native guard median', median, 'ms')
const csv = process.argv.find((x) => x.startsWith('--csv='))
if (csv) {
  const header = ['武器', '动作及编号', '原始攻击帧', 'TargetValue', 'DefenseValue',
    ...['正面', '背面', '左侧', '右侧'].flatMap((d) =>
      [d + '受击动作', d + '可防御毫秒', d + '可防御帧数'])]
  const quote = (v) => '"' + String(v).replaceAll('"', '""') + '"'
  writeFileSync(csv.slice(6), '\ufeff' + [header, ...rows].map((r) => r.map(quote).join(',')).join('\r\n'))
}
if (process.argv.includes('--report')) {
  const report = [
    '# 9.07 受击到防御的时间',
    '',
    '## 从扣血到可以防御',
    '',
    '从原版 PModel/P0.POS 的 Attack 段读取 TargetValue 和前后左右四个 TargetPose。TargetValue 是受击动作的计时参数，取 0 仍要播放受击动作。DefenseValue 用于已经成功格挡时的恢复。实际可防御时间还受动作速度、循环、过渡、落地和起身影响。',
    '',
    '以下为网页版 9.07 的模拟结果。双方初距 24，第一击前不防御，扣血后的下一帧开始持续按防御。每次重新受击都会重置计时，表中从最后一次扣血算到首次防御。训练模式电脑的按键反应时间另计。',
    '',
    '| 武器 | 平 A 起手编号 | 扣血次数 | 最早可防御（毫秒） | 帧数（60 Hz） |',
    '|---|---:|---:|---:|---:|',
    ...lights.map((r) => '| ' + r.join(' | ') + ' |'),
    '',
    '## 原版 9.07.16 对照',
    '',
    '受击动作 90–94、TargetValue 不超过 0.2 时，历史 ' + impact.idle.count +
      ' 段未再次中招的记录，从扣血到待机的中位数为 ' + impact.idle.median +
      ' 毫秒。本次扣血后 50 毫秒内按防御且中途未再受击的 ' + impact.guard.length +
      ' 段中，取平均采样间隔和末次间隔都不超过 65 毫秒的 ' + dense.length +
      ' 段，从扣血到防御的中位数为 ' + median + ' 毫秒。见 [实测记录](tools/impact907.json)。',
    '',
    '按上述数据估算，网页版在 90–94 受击动作的基础上保留约 100 毫秒过渡。该估算也用于同组较长的受击动作。相同动作受出招时机和采样误差影响，表内数值不能视作原版逐招固定时长。',
    '',
    '9.07 的倒地反应按扣血到首次进入 112 或 113 的实测中位时间校准。起身动作 119、120 另计约 320 毫秒，倒地期间的 TargetValue 等待独立计算。109、110 在真实命中后加上约 133 毫秒的过渡。训练电脑 B 的反应延迟不计入玩家硬直。详见[原版格挡复测](格挡234组.md)。',
    '',
    '## 从可见受击动作开始的回放对照',
    '',
    'tools/guard907.py 从 ' +
      fixture.files +
      ' 份去重的 9.07 MRC 中筛得 ' +
      fixture.rows.reduce((n, r) => n + r[3], 0) +
      ' 个间隔。保留前后采样连续且附近仅有一组相符攻击和 TargetValue 的记录。按受击动作与参数分组，表中为毫秒。',
    '',
    '录像中的动作切换存在网络采样误差，且对手未必第一时间按键。筛选无法证明攻击归属，也无法覆盖所有招式。以至少 5 段样本的组别做回归检查，容差为一个约 50 毫秒的采样间隔。倒地计时从进入 112 或 113 算起，挑空回落计时从 118 算起。',
    '',
    '| 受击动作与终点 | TargetValue | 样本 | 录像中位数 | 网页 | 差值 |',
    '|---|---:|---:|---:|---:|---:|',
    ...compare,
    '',
    '## 实战中受击后转防的相邻招式',
    '',
    '第一击后，受击者从退步转入防御，接着出现格挡受击动作。要求同一名附近攻击者的动作序号连续，后招在前招的 ACT 列表中。两列时间都从首次观察到受击算起，单位为毫秒。仅表示录像中存在这样的片段，不能推出每次都可以挡住。',
    '',
    '| 前招 → 后招 | 样本 | 转防中位数 | 格挡接触中位数 |',
    '|---|---:|---:|---:|',
    ...fixture.blocked.map(
      ([i, j, n, guard, hit]) =>
        '| ' +
        (names[i] || i) +
        ' → ' +
        (names[j] || j) +
        ' | ' +
        n +
        ' | ' +
        guard +
        ' | ' +
        hit +
        ' |',
    ),
    '',
    '## 每个攻击窗口的最早防御帧',
    '',
    '每格为 **受击动作编号 / 毫秒 / 帧数**。逐个触发攻击窗口对应的受击逻辑，受击者从站立状态扣血，下一帧起持续按防御。时间含击飞、倒地和起身。单独计算每次接触，不含后续命中、预先格挡、空中受击、死亡和特定距离的额外效果。连续碰撞另见[连招验证](九武器连招验证.md)。',
    '',
    '| 武器 | 动作 | 原始攻击帧 | TargetValue | DefenseValue | 正面 | 背面 | 左侧 | 右侧 |',
    '|---|---|---|---:|---:|---|---|---|---|',
    ...details,
    '',
  ]
  writeFileSync('受击时间.md', report.join('\n'))
}
