import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { data, names, weapons, duel, idle, scene } from './harness.mjs'
import { owner, poses } from './inputs.mjs'

const fixture = JSON.parse(readFileSync('tools/guard907.json'))
const { a, b, end } = duel(0, 0, 200)
const pressed = { ...idle, guard: true, aim: Math.PI }
const ms = (n) => Math.round((n * 1000) / 60)
const stance = (id) => (id >= 103 && id <= 106 ? 'launch' : id >= 95 && id <= 99 ? 'down' : 'hurt')
// This is a timing unit test, independent of contact geometry. Actual
// hit, displacement, rage and transition tests run in all-combos.mjs.
function duration(pose, value) {
  b.reset(0, 200, Math.PI)
  b.start(stance(pose), pose, 30, 0, value)
  let prone, land, rise
  for (let t = 1; t < 600; t++) {
    b.tick(pressed, a)
    assert.ok(Number.isFinite(b.f + b.p.y + b.jump))
    if (b.prone) prone ??= t
    if (b.id === 118) land ??= t
    if (b.state === 'rise') rise ??= t
    if (b.state === 'guard') {
      if (prone) {
        assert.ok(rise && rise > prone)
        assert.equal(rise - prone, Math.round(value * 60) + 9)
      }
      assert.ok(!b.jumps)
      return { ticks: t, prone, land, rise }
    }
    assert.notEqual(b.state, 'attack')
  }
  assert.fail('No guard after ' + pose + ' ' + value)
}
const details = [],
  compare = [],
  observed = new Set()
let windows = 0,
  directions = 0
for (const pose of poses) {
  const c = data.moves[pose]
  for (const [i, hit] of c.hits.entries()) {
    const value = hit[5]
    const row = [
      pose === 338 ? '长枪 / 大刀 / 重锤' : weapons[owner(pose)].name,
      (names[pose] || c.combat.sourceName || '动作') + ' ' + pose,
      hit[0] + '–' + hit[1],
      value,
    ]
    windows++
    for (const id of hit.slice(6, 10)) {
      const { ticks, prone, land, rise } = duration(id, value)
      if (land) assert.ok(ticks > land)
      if (prone) assert.ok(ticks > rise)
      if (id <= 94) assert.ok(ticks >= 23)
      if (id === 109 && value === 3) assert.ok(ticks >= 210)
      observed.add(id)
      directions++
      row.push(id + ' / ' + ticks)
    }
    details.push('| ' + row.join(' | ') + ' |')
  }
}
assert.equal(directions, 1072)
assert.equal(windows, 268)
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

// A hit at the last locked tick must resolve before held guard. The
// same move later in its legal window can be blocked at the same range.
for (const [w, earlyBlocked] of [
  [1, true],
  [2, false],
  [3, false],
  [4, false],
  [7, true],
  [8, true],
]) {
  for (const phase of [0, 0.8]) {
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
    assert.equal(contacts[1].blocked, earlyBlocked || phase > 0)
    if (contacts[1].blocked) assert.ok(guardAt <= contacts[1].frame)
    else assert.equal(guardAt, undefined)
    if (w === 8 && phase === 0) {
      const ref = fixture.blocked.find(([i, j]) => i === 461 && j === 462)
      assert.ok(Math.abs(ms(guardAt - contacts[0].frame) - ref[3]) <= 50)
      assert.ok(Math.abs(ms(contacts[1].frame - contacts[0].frame) - ref[4]) <= 50)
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
if (process.argv.includes('--report')) {
  const report = [
    '# 9.07 受击到防御的时间',
    '',
    '## 回放对照',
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
    '逐个读取 P0.POS 的攻击窗口，独立触发正常受击状态，从下一帧持续按防御。每格为受击动作编号 / 首次进入防御的模拟帧数，每秒 60 帧，含击飞、倒地等待和起身时间。表中假设受击后未再次中招，不含格挡、死亡、大招霸体、空中受击或特效额外悬停。TargetValue 为原包参数，单位秒。实际出招与连续碰撞另见[连招验证](九武器连招验证.md)。',
    '',
    '| 武器 | 动作 | 原始攻击帧 | TargetValue | 正面 | 背面 | 左侧 | 右侧 |',
    '|---|---|---|---:|---|---|---|---|',
    ...details,
    '',
  ]
  writeFileSync('受击时间.md', report.join('\n'))
}
