import assert from 'node:assert/strict'
import fs from 'node:fs'
import { data, duel, idle, V, names, weapons, effects, separate, scene } from './harness.mjs'
import { owner, keysFor, press } from './inputs.mjs'
const { cases, files } = JSON.parse(fs.readFileSync(new URL('field.json', import.meta.url)))
const pairs = JSON.parse(fs.readFileSync(new URL('pairs45.json', import.meta.url)))
const nearest = (rows, t) => rows.reduce((a, b) => (Math.abs(a[0] - t) <= Math.abs(b[0] - t) ? a : b))
const rad = Math.PI / 128,
  ms = 1000 / 60
const heading = (row) => Math.PI / 2 - rad * row[4]
const dir = (p, q) => Math.atan2(q[1] - p[1], q[2] - p[2])
const gap = (p, q) => Math.hypot(q[1] - p[1], q[2] - p[2])
const fmt = (n) => (Number.isFinite(n) ? +n.toFixed(1) : '—')
const deg = (n) => fmt((450 - (n * 180) / Math.PI) % 360)
function sample(rows, t) {
  const j = rows.findIndex((r) => r[0] >= t)
  if (j <= 0) return j ? rows.at(-1) : rows[0]
  const a = rows[j - 1],
    b = rows[j],
    u = (t - a[0]) / (b[0] - a[0] || 1)
  return [t, ...a.slice(1, 4).map((x, i) => x + (b[i + 1] - x) * u), ...nearest([a, b], t).slice(4)]
}
// A pose change in a network snapshot alone cannot confirm a landed attack.
// Require the local victim's reaction parameters and the corresponding HP loss.
function match(r, i, requireDamage = true) {
  const k = r.pair[i],
    move = data.moves[k],
    w = weapons[owner(k)],
    [lo, hi] = i ? r.follow : r.hit
  const damage =
    w.stats.attack +
    Math.trunc(
      Math.fround(
        w.stats.attack * Math.fround(Math.fround(move.combat.attackPercent * data.rules.percent) - 1),
      ),
    ) -
    15
  return r.reactions.find(
    ([t, pose, push, stun, weapon]) =>
      weapon === w.id &&
      t >= lo - 85 &&
      t <= hi + 100 &&
      move.hits.some(
        (h) => h.slice(6, 10).includes(pose) && h[3] * 100 === push && h[5] * 100 === stun,
      ) &&
      (!requireDamage ||
        r.hp.some(([at, hp], j) => j && at >= t && at - t < 330 && r.hp[j - 1][1] - hp === damage)),
  )
}
function facing(pose, b, c) {
  const m = data.moves[pose],
    v = m.frames
  const x = v.at(-3) - v[137],
    y = v.at(-2) - v[138]
  return dir(b, c) + Math.atan2(y, x) + Math.PI / 2
}
function run(r, rows, local = false) {
  const [from, to] = r.pair,
    w = owner(from),
    first = match(r, 0, false),
    second = match(r, 1)
  const opening = r.motion.filter((x) => x[5] === from && x[6] === r.serial)
  const follow = r.motion.filter((x) => x[5] === to && x[6] === ((r.serial + 1) & 4095))
  if (
    !opening.length ||
    !follow.length ||
    !rows.length ||
    Math.abs(opening[0][0]) > 200 ||
    Math.abs(follow[0][0] - r.lag) > 200
  )
    return
  const origin = sample(r.motion, 0),
    start = sample(rows, 0),
    focus = local ? nearest(rows, first[0]) : null
  const face = local
    ? second
      ? facing(first[1], focus, nearest(rows, second[0]))
      : dir(focus, sample(r.motion, first[0]))
    : heading(start)
  const { a, b, end } = duel(0, w)
  a.reset(0, 0, heading(opening[0]))
  b.reset(start[1] - origin[1], start[2] - origin[2], face)
  if (!Number.isFinite(b.p.z)) {
    end()
    return
  }
  a.rage = 100
  a.locked = false
  if (r.intro && data.moves[r.parent]) {
    a.start('attack', r.parent)
    a.f = a.length
    a.sync(true)
  }
  a.attack('@' + from, b, heading(opening[0]), r.intro && data.moves[r.parent] ? from : undefined)
  const hits = []
  let n = 0,
    sent = false,
    linked,
    closest = Infinity,
    openingGap,
    poseBefore,
    actorDelta
  a.emit = (kind, e) => {
    if (kind === 'hit')
      hits.push({
        at: Math.round(n * ms),
        id: a.id,
        prev: e.previousPose,
        pose: b.id,
        units: Math.round(e.amount * 10),
        distance: fmt(a.p.distanceTo(b.p)),
      })
  }
  for (; n < 300 && n * ms < r.follow[1] + 240 && a.state === 'attack'; n++) {
    const time = ms * n
    const old = sample(rows, (n - 1) * ms),
      next = sample(rows, time)
    // Drive only pre-contact displacement. Never copy a recorded reaction,
    // force a hit, move either fighter back or correct their gap after a strike.
    if (!hits.length && (!local || time <= first[0])) {
      if (n) b.move(new V(next[1] - old[1], next[2] - old[2], 0))
      b.face = local ? face : heading(next)
      b.jump = Math.max(0, ((next[3] - origin[3] + 768) % 512) - 256)
      // Before contact only, use the visible pose when it exists in this pack.
      if (!local && (data.moves[next[5]] || data.people[b.actor].walk[next[5]])) {
        const id = next[5]
        const state = [112, 113].includes(id)
          ? 'down'
          : [119, 120].includes(id)
            ? 'rise'
            : weapons.some((w) => w.guard.stance === id)
              ? 'guard'
              : 'idle'
        if (b.id !== id) b.start(state, id)
        const start = rows.find((v) => v[5] === id && v[6] === next[6])[0]
        b.f = Math.max(0, Math.min(b.length, (time - start) * 0.03 * (b.clip.speed ?? 1)))
      }
      if (b.jump > 1 && time > 0) {
        b.jumps = 1
        b.vz = Math.min(data.rules.jump.high, (next[3] - old[3]) * 60)
        b.drift
          .set(next[1] - old[1], next[2] - old[2], 0)
          .multiplyScalar(60)
          .clampLength(0, data.rules.velocityCap)
      } else {
        b.jumps = b.vz = 0
        b.drift.set(0, 0, 0)
      }
    }
    let cmd = ''
    if (a.id === from && a.linkWindow && !sent) {
      const last = a.clip.start + a.f + 1 >= a.linkWindow[1]
      if (time >= r.lag - ms || last) {
        cmd = press(w, keysFor(w, to), from)
        sent = true
      }
    }
    // Use the observed attack axis. Displacement still comes from AMB.
    const aim = heading(nearest(follow, Math.max(r.lag, time)))
    if (a.id === from) a.face = heading(nearest(opening, time))
    else if (a.id === to) a.face = aim
    if (n) a.tick({ ...idle, command: cmd, aim }, b)
    if (a.id === to && linked === undefined) {
      linked = Math.round(time)
      actorDelta = fmt(Math.hypot(a.p.x, a.p.y))
    }
    if (hits.length) {
      const rise =
        local &&
        b.prone &&
        r.controls.some(
          ([t, k, v]) =>
            v && [32, 4096, 4608].includes(k) && t >= hits[0].at && t <= time && time - t < ms,
        )
      b.tick(rise ? { ...idle, command: 'light' } : idle, a)
    }
    separate(a, b)
    a.sync()
    b.sync()
    const active = a.clip.hits.some(
      ([x, y]) => x <= a.clip.start + a.f + 1e-6 && a.clip.start + a.f < y + 1 - 1e-6,
    )
    if (active && a.id === to && a.p.distanceTo(b.p) < closest) {
      closest = a.p.distanceTo(b.p)
      poseBefore = b.id
    }
    if (active && a.id === from && openingGap == null) openingGap = fmt(a.p.distanceTo(b.p))
    if (!local || hits.length || time <= first[0] + ms) a.check(b)
    effects(1 / 60)
  }
  end()
  return {
    file: r.file,
    at: r.at,
    pair: r.pair,
    d: fmt(gap(start, origin)),
    face: deg(face),
    yaw: deg(heading(opening[0])),
    nextYaw: deg(heading(follow[0])),
    lag: r.lag,
    linked,
    actorDelta,
    openingGap,
    closest: fmt(closest),
    poseBefore,
    hits,
  }
}
const verified = cases.filter((r) => match(r, 0) && match(r, 1) && match(r, 0)[5] === match(r, 1)[5])

// Start just before the recorded hit. Use the last pre-impact velocity if
// airborne. Resolve contact, movement, reaction and both HP changes locally.
function contact(r, bearing, lock = true) {
  const [from, to] = r.pair,
    w = owner(from),
    [t] = match(r, 0),
    victim = nearest(r.local, t)
  const origin = sample(r.motion, t)
  const { a, b, end } = duel(0, w)
  const base = dir(victim, origin)
  const axis = base + (bearing * Math.PI) / 180
  a.reset(0, 0, heading(origin))
  b.reset(victim[1] - origin[1], victim[2] - origin[2], axis)
  a.locked = false
  a.rage = 100
  if (data.moves[r.parent]) a.start('attack', r.parent)
  a.attack('@' + from, b, heading(origin), r.intro ? from : undefined)
  const ticks = Math.round(t / ms)
  // Initialize the first sampled attack frame, before collision detection.
  a.time = ticks / 60
  let seconds = a.clipTime()
  for (const [lo, hi, rate] of a.clip.rates) {
    const duration = (hi + 1 - lo) / (30 * rate)
    if (seconds < duration) {
      a.f = lo - a.clip.start + seconds * rate * 30
      break
    }
    seconds -= duration
  }
  a.sync(true)
  b.jump = Math.max(0, ((victim[3] - origin[3] + 768) % 512) - 256)
  if (b.jump > 1) {
    const prev = r.local.filter((x) => x[0] < t - 15).at(-1)
    // Two timestamps may be a millisecond apart even though the engine
    // advanced a full tick. Bound the estimate by the native takeoff speed.
    const secs = Math.max((t - prev[0]) / 1000, Math.abs(victim[3] - prev[3]) / data.rules.jump.high)
    b.jumps = 1
    b.start('air', 151)
    b.vz = Math.min(
      data.rules.jump.high,
      (victim[3] - prev[3]) / secs - 0.5 * data.rules.jump.gravity * secs,
    )
    b.drift.set(victim[1] - prev[1], victim[2] - prev[2], 0).divideScalar(secs)
  }
  b.sync(true)
  const hits = []
  let linked = 0,
    sent = false,
    closest = Infinity,
    n = ticks
  a.emit = (kind, e) => {
    if (kind === 'hit')
      hits.push([
        a.id,
        b.id,
        Math.round(n * ms),
        Math.round(e.amount * 10),
        e.previousPose,
        fmt(a.p.distanceTo(b.p)),
      ])
  }
  a.locked = lock
  for (; n * ms < r.follow[1] + 180 && a.state === 'attack'; n++) {
    const time = n * ms
    if (n > ticks) {
      const aim = lock
        ? Math.atan2(b.p.x - a.p.x, b.p.y - a.p.y)
        : heading(nearest(r.motion, Math.max(r.lag + r.blend * 10, time)))
      let cmd = ''
      if (!sent && a.linkWindow && (time >= r.lag - ms || a.clip.start + a.f + 1 >= a.linkWindow[1])) {
        cmd = press(w, keysFor(w, to), from)
        sent = true
      }
      a.tick({ ...idle, command: cmd, aim }, b)
      if (a.id === to && !linked) linked = Math.round(time)
      const rise =
        b.prone &&
        r.controls.some(
          ([at, k, v]) => v && [32, 4096, 4608].includes(k) && at <= time && time - at < ms,
        )
      b.tick(rise ? { ...idle, command: 'light' } : idle, a)
      separate(a, b)
      a.sync()
      b.sync()
    }
    if (
      a.id === to &&
      a.clip.hits.some(([x, y]) => x <= a.clip.start + a.f + 1e-6 && a.clip.start + a.f < y + 1 - 1e-6)
    )
      closest = Math.min(closest, a.p.distanceTo(b.p))
    a.check(b)
    effects(1 / 60)
  }
  end()
  return {
    file: r.file,
    bearing,
    face: deg(axis),
    lock,
    linked,
    attack: deg(heading(origin)),
    initial: fmt(gap(origin, victim)),
    closest: fmt(closest),
    hits,
  }
}
const groups = [...pairs, [305, 297]].map((pair) => {
  const rows = cases.filter((r) => String(r.pair) === String(pair))
  const simulated = [],
    confirmed = []
  for (const r of rows) {
    const nearby = r.others.filter(
      ([, track]) =>
        track.at(-1)[0] >= r.follow[0] && track.every((m, j) => !j || m[0] - track[j - 1][0] <= 200),
    )
    for (const [other, track] of nearby) {
      const result = run(r, track)
      if (result) simulated.push({ ...result, other })
    }
    if (match(r, 0, false) && r.local.length) {
      const result = run(r, r.local, true)
      if (result) simulated.push({ ...result, other: 'local' })
    }
    if (!verified.includes(r)) continue
    const candidates = []
    const events = [match(r, 0), match(r, 1)]
    // Camera direction is not a character heading. Scan the uncertainty,
    // and report the range of plausible outcomes rather than a known yaw.
    for (const lock of [false, true])
      for (let phi = -180; phi < 180; phi += 5) {
        const u = contact(r, phi, lock)
        if (u.hits.length === 2 && u.hits.every((v, i) => v[0] === pair[i] && v[1] === events[i][1]))
          candidates.push(u)
      }
    candidates.sort(
      (x, y) =>
        Number(x.lock) - Number(y.lock) ||
        Math.abs(x.hits[1][2] - events[1][0]) - Math.abs(y.hits[1][2] - events[1][0]) ||
        Math.abs(x.bearing) - Math.abs(y.bearing),
    )
    const result = candidates[0]
    confirmed.push({ file: r.file, at: r.at, events, lag: r.lag, count: candidates.length, result })
  }
  const both = simulated.filter((x) => pair.every((id) => x.hits.some((h) => h.id === id)))
  const linked = simulated.filter((x) => x.linked != null)
  return { pair, rows, simulated, linked, both, confirmed }
})
const main = groups.slice(0, -1)
const sum = (f) => main.reduce((s, g) => s + f(g), 0)
assert.equal(pairs.length, 45)
assert.equal(scene.children.length, 0)
for (const g of groups.filter((g) => g.rows.length))
  console.log(
    g.pair,
    g.rows.length,
    g.simulated.length,
    g.linked.length,
    g.both.length,
    g.confirmed.length,
  )
console.log({
  files: Object.keys(files).length,
  observed: main.filter((g) => g.rows.length).length,
  links: sum((g) => g.rows.length),
  tested: sum((g) => g.simulated.length),
  connected: sum((g) => g.both.length),
  confirmed: sum((g) => g.confirmed.length),
})
for (const g of main.filter((g) => g.confirmed.length)) console.log(JSON.stringify(g.confirmed))
const neutral = groups.at(-1)
const complete = neutral.rows
  .map((r) => {
    const motion = r.motion.filter((v) => v[5] === 297 && v[6] === ((r.serial + 1) & 4095))
    if (!motion.length || motion.at(-1)[0] < r.follow[1]) return null
    return gap(motion[0], nearest(motion, r.lag + r.blend * 10))
  })
  .filter((x) => x !== null)
  .sort((a, b) => a - b)
assert.equal(complete.length, 18)
assert.equal(complete[9], 0)
assert.ok(neutral.rows.every((r) => r.blend === 35))
const label = ([a, b]) => a + ' ' + names[a] + ' → ' + b + ' ' + names[b]
const report = [
  '# 9.07 实战复现',
  '',
  '## 后前攻接平攻',
  '',
  '用大刀按 S、W、左键，出现「可接」后再按一次左键。305 接 297 的过渡是 0.35 秒。网页保存前招最后显示的姿势，身体、双手、刀柄、刀尖和朝向一起过渡到平攻的第一个 Action。平攻不再重复单独起手时的后退。判伤仍从原始第 5894 帧开始。',
  '',
  '本次从 154 份不同的 9.07 回放中检出 24 次这种转招，4 次两段受击和扣血都符合。另用首击帧和朝向枚举检查伤害，4 段中有 ' +
    neutral.confirmed.filter((c) => c.count).length +
    ' 段能重现两次扣血。其余片段的对手动作、距离或朝向仍有差异，姿势测试只验证动作连续性。18 条采样覆盖至平攻攻击段结束，过渡期间水平位移的中位数为 0。测试 20 个角色，在窗口开头与末端各接一次，检查切换帧、过渡末帧、站位和中断。回放不含逐帧骨骼旋转，过渡曲线采用平滑插值。',
  '',
  '## 之前未复现的 45 组',
  '',
  '以 [45 组清单](tools/pairs45.json) 固定复测范围。检出 ' +
    main.filter((g) => g.rows.length).length +
    ' 组、' +
    sum((g) => g.rows.length) +
    ' 次有效转招事件。源文件按 SHA-256 去重，MRC 版本字段必须为 9、7。星梦杯的嵌套压缩包新增 13 份比赛回放，另补 5 份教学回放。回放来自[星梦杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/999.html)、[水区杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/1164.html)、[蝶众杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/154.html)、[展望杯](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/906.html)、[9.07 单场](https://www.lxres.com/YingYinLuXiang/MRCLuXiang/107.html)、[大刀教学](https://www.lxres.com/ZiLiaoJiaoCheng/DuiZhanJiaoXue/1374.html)和[剑扫地教程](https://www.lxres.com/ZiLiaoJiaoCheng/DuiZhanJiaoXue/389.html)等。',
  '',
  '按双方运动样本做了 ' +
    sum((g) => g.simulated.length) +
    ' 次候选配对测试。多人场次会有多个相邻角色，不能直接断定哪一个挨打。另找到了 3 组共 4 段两次受击参数和血量变化都吻合的片段。没有相同转招记录的 28 组仍待核实，未把一次落空当作原版无法连中。',
  '',
  '## 两段都扣血的实战样本',
  '',
  '时间单位为毫秒，均相对于前招开始。以录像方的两条受击记录核对动作、击退倍率、硬直、武器和同一角色编号，并要求随后 330 毫秒内血量差符合本地装备的伤害。网络采样存在延迟。多人同武器交战时仍可能出现误配。',
  '',
  '接触复测从首击时的相对位置、攻击朝向和动作帧初始化，受击方腾空时根据最近位置估算初速。录像方视角不能确定角色面朝方向，按 5° 枚举，分别测锁定与回放中的出招朝向。每个片段 144 次。仅保留恰好两次受击、动作和扣血都一致的候选，优先列出回放朝向和后招时差最小的一次。命中后由网页自行处理位移与碰撞。候选不能证明角度或完整轨迹完全相同。',
  '',
  '| 招式 | 回放及秒数 | 原受击动作 | 原两次受击时间 | 转招原 / 网 | 网页两次受击时间 | 网页扣血 | 首击距离 | 攻方 / 推测守方朝向 | 通过次数 |',
  '|---|---|---|---|---|---|---|---|---|---|',
]
const row = (v) => '| ' + v.join(' | ') + ' |'
for (const g of main)
  for (const c of g.confirmed) {
    const u = c.result
    report.push(
      row([
        label(g.pair),
        c.file + ' @ ' + c.at,
        c.events.map((v) => v[1]).join(' → '),
        c.events.map((v) => v[0]).join(' / '),
        c.lag + ' / ' + (u?.linked ?? '—'),
        u?.hits.map((h) => h[2]).join(' / ') ?? '未复现',
        u?.hits.map((h) => h[3] / 10).join(' + ') ?? '—',
        u?.initial ?? '—',
        u ? u.attack + '° / ' + u.face + '° ' + (u.lock ? '锁定' : '回放朝向') : '—',
        c.count,
      ]),
    )
  }
report.push(
  '',
  '第二段星梦杯 571 → 285 对朝向和初速度尤其敏感。位置样本在十几毫秒内急变，按起跳速度上限限制估算值。滞空时受击动作放完也要等落地才能转入 112，不能提前恢复站立。部分朝向仍会发生额外接触，未算作复现。没有设置统一伤害间隔，也没有提高兵器攻击范围。',
  '',
  '## 从普通输入开始的独立回归',
  '',
  '这些测试用网页按键解析与 60 Hz 战斗循环。开局后双方位置、血量、怒气和姿势连续演算。下列起距与按键是可复现的测试条件，和上面的回放测量分开统计。',
  '',
  '| 输入 | 条件 | 网页受击动作 | 网页扣血 |',
  '|---|---|---|---|',
  '| 刀 左攻 → 左右前攻 | 起距 36，前招偏左 5°，守方初始朝向 120°，后招锁定，对方起身 | 106 → 99 | 14.7 + 7.6 |',
  '| 枪 空中后攻再后攻 → 左右攻 | 起距 19，前招朝左 100°，守方初始朝向 165°，后招锁定，对方起身 | 97 → 97 | 8.3 + 8.9 |',
  '| 枪 平攻 → 前前前攻 → 前攻 | 起距 130，守方从第 40 步前跑，第 52 步跳，落地后起身 | 103 → 100 | 27.2 + 6 |',
  '| 刀 后后前攻 → 平攻 | 起距 19，后招击中倒地的 112 | 103 → 96（方向随身位变化） | 7.6 + 7.6 |',
  '',
  '上述角度以初始前方为 0°，顺时针为正。上表回放的角度以地图 X 正向为 0°，逆时针为正。前两组的侧向条件在修订前也能连中。后两组分别涉及空中惯性和殒星斩回退。地面站立、起身和翻滚的独立对照见[追地复核](追地复核.md)。',
  '',
  '## 逐组记录',
  '',
  '轨迹复测按转招序号和时间找出攻方，选取起距 350 以内且采样连续的远端角色，或有匹配受击参数的录像方。按回放采样朝向出招，前招起点只设置一次。守方按位置差移动至首次命中，随后由战斗逻辑控制。录像方位置稀疏时用线性插值，远端缺失的姿态用网页可用姿态近似。未还原原地图地形及所有人物外观。网页双中只统计模拟中两招对同一角色扣血，不能代替录像受击证据。',
  '',
  '| 组合 | 回放转招次数 | 受击和扣血均吻合 | 候选配对测试 | 网页双中 | 一例文件及秒数 | 起距 | 攻 / 守朝向 | 转招原 / 网（毫秒） |',
  '|---|---:|---:|---:|---:|---|---:|---|---|',
)
for (const g of main) {
  const v = g.both[0] ?? g.linked[0]
  report.push(
    row([
      label(g.pair),
      g.rows.length,
      g.confirmed.length,
      g.simulated.length,
      g.both.length,
      v ? v.file + ' @ ' + v.at : '未找到同招',
      v?.d ?? '—',
      v ? v.yaw + '° / ' + v.face + '°' : '—',
      v ? v.lag + ' / ' + v.linked : '—',
    ]),
  )
}
report.push(
  '',
  '录像采样见 [field.json](tools/field.json)，复测脚本为 [field.mjs](tools/field.mjs)、[duels.mjs](tools/duels.mjs) 和 [transitions.mjs](tools/transitions.mjs)。安装项目依赖后，执行 npm run report 重测。',
)
assert.equal(verified.length, 8)
assert.equal(
  sum((g) => g.confirmed.length),
  4,
)
assert.ok(main.filter((g) => g.rows.length).every((g) => g.linked.length))
assert.equal(
  sum((g) => g.confirmed.filter((c) => c.count > 0).length),
  4,
)
assert.ok(main.filter((g) => g.confirmed.some((c) => c.count)).length >= 3)
if (process.argv.includes('--report')) fs.writeFileSync('实战复现.md', report.join('\n') + '\n')
