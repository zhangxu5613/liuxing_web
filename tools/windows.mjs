import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { records, run, label } from './combo-lab.mjs'
import { blendMs, sameEntry } from './replay-blend.mjs'
import { data, weapons, scene } from './harness.mjs'
const { pairs, files } = JSON.parse(readFileSync(new URL('replay_chains.json', import.meta.url)))
const ms = (n) => Math.round((n * 1000) / 60)
const blocked = new Set(
  JSON.parse(readFileSync(new URL('blocked301.json', import.meta.url))).map((p) => p.join('-')),
)
// These 9.07 wall-clock references are independent of the combat runtime.
// POS data keeps the authored blend even when handoff takes extra ticks.
const taiChi = [50, 72, 114, 157, 203, 236, 264, 294, 326, 383, 427, 475, 522, 561, 611]
// Invert the native POS intervals independently of Fighter.f and linkWindow.
// Sum through End, then exclude its upper time boundary. An exact multiple
// of the fixed step must never admit the first tick of the following action.
function checkWindow(id, entry, win) {
  const m = data.moves[id]
  assert.equal(m.chain.length, 1)
  const [[lo, hi]] = m.chain
  const tick = (frame) => {
    const sec = m.rates.reduce(
      (t, [l, r, speed]) => t + Math.max(0, Math.min(frame, r + 1) - l) / (30 * speed),
      0,
    )
    const intro = entry ? m.intro : 0
    const duration = m.rates.reduce((s, [l, r, v]) => s + (r + 1 - l) / (30 * v), 0)
    const span = id === 522 ? duration * 45 / 32 :
      id >= 350 && id < 364 ? (taiChi[id - 349] - taiChi[id - 350]) / 60 :
      duration - intro + entry
    const local = sec < intro ? (sec * entry) / intro :
      entry + (sec - intro) * (span - entry) / (duration - intro)
    // The airborne ninja dash omits the trailing half-speed hold key.
    // In the 9.07.16 SSW trace, the linked cut accepts the tick
    // reaching Start. End remains inclusive with its original limit.
    const delay = id === 304 && entry && frame === lo ? -1 :
      id === 375 && entry ? 2 :
      frame <= m.end ? 0 : id === 412 || id === 413 ? 1 :
      id >= 530 && id <= 533 ? -4 : 0
    return Math.max(0, Math.ceil(local * 60 - 1e-7) + delay)
  }
  assert.deepEqual(
    [win.first, win.last],
    [tick(Math.max(lo, m.start)), tick(Math.min(hi, m.end) + 1) - 1],
    'raw window ' + id + ' ' + entry,
  )
}
const rows = [],
  extra = [],
  unavailable = []
const failed = []
for (const row of records.filter((r) => !r.limited)) {
  const key = row.id + '-' + row.next.id
  try {
    const win = run(row, 24, 'scan', false)
    const early = run(row, 24, 0, false)
    checkWindow(row.id, early.sourceBlend, win)
    const late = run(row, 24, { tick: win.last }, false)
    if (key === '304-565') {
      assert.equal(Math.round(early.nextBlend * 1000), 317)
      assert.equal(Math.round(late.nextBlend * 1000), 350)
      const during = run(row, 24, { tick: win.first + 9 }, false)
      assert.equal(Math.round(during.nextBlend * 1000), 333)
    }
    if (key === '442-443') {
      // The standing draw overlaps seven ticks only after planting.
      // The earlier input must keep its normal window into 443.
      const planted = run(row, 24, { tick: 10 }, false)
      assert.equal(Math.round(early.nextBlend * 1000), 367)
      assert.equal(Math.round(planted.nextBlend * 1000), 250)
    }
    if (key === '321-566') {
      const planted = data.moves[row.id].transition + 10 / 60
      assert.ok(Math.abs(early.nextBlend - planted) < 1e-8)
      assert.ok(Math.abs(late.nextBlend - planted) < 1e-8)
    }
    const lag = (r) => ms(r.changeFrame - r.sourceFrame)
    const min = lag(early),
      max = lag(late)
    assert.ok(min <= max, key)
    const [entries = []] = pairs[key] ?? []
    const intro = Math.round(early.sourceBlend * 1000)
    const sample = sameEntry(row, early.sourceBlend, entries)
    const n = entries.reduce((s, x) => s + x[1], 0)
    const blend = Math.round(early.nextBlend * 1000)
    let delta, observed
    if (sample) {
      assert.equal(blend, Math.round(blendMs(row.id, row.next.id, sample[3])), key)
      const tick = Math.min(win.last, Math.max(win.first, Math.round(sample[2] * 0.06) - 1))
      const actual =
        tick === win.first ? early : tick === win.last ? late : run(row, 24, { tick }, false)
      observed = lag(actual)
      delta = observed - sample[2]
    }
    // Repeat with each other observed incoming blend, using a legal
    // prefix with the correct weapon, form and affordable total cost.
    for (const [entry, count, recorded, transition] of entries) {
      if (entry === sample?.[0]) continue
      const prior = records.find(
        (r) =>
          r.w === row.w &&
          r.next.id === row.id &&
          r.cost + r.next.cost + row.next.cost <= data.rules.rageLimit &&
          Math.round(data.moves[r.id].transition * 1000) === entry,
      )
      if (!prior) {
        unavailable.push([key, entry, count])
        continue
      }
      const route = [...prior.route, prior.next]
      const test = { ...row, route }
      const limits = run(test, 24, 'scan', false)
      const incoming = blendMs(prior.id, row.id, entry)
      checkWindow(row.id, incoming / 1000, limits)
      const tick = Math.min(limits.last, Math.max(limits.first, Math.round(recorded * 0.06) - 1))
      const result = run(test, 24, { tick }, false)
      assert.equal(Math.round(result.sourceBlend * 1000), Math.round(incoming))
      const afterIntro = tick / 60 - incoming / 1000
      assert.equal(Math.round(result.nextBlend * 1000),
        Math.round(blendMs(row.id, row.next.id, transition, afterIntro)), key)
      const actual = lag(result)
      extra.push({
        key,
        delta: actual - recorded,
        table: [
          weapons[row.w].name,
          key,
          route.map((r) => r.id).join(' → '),
          entry,
          count,
          recorded,
          actual,
          actual - recorded,
        ],
      })
    }
    rows.push({
      key,
      win,
      n,
      delta,
      sample,
      table: [
        weapons[row.w].name,
        label(row.id) + ' → ' + label(row.next.id),
        win.first + '–' + win.last,
        win.early,
        win.late,
        min + '–' + max,
        intro,
        blend,
        n,
        sample?.[1] ?? 0,
        sample?.[2] ?? '—',
        observed ?? '—',
        delta ?? '—',
      ],
    })
  } catch (e) {
    failed.push([key, e.message.slice(0, 180)])
    if (failed.length <= 10) console.log(failed.at(-1))
  }
  if ((rows.length + failed.length) % 300 === 0)
    console.log('window sweep', rows.length, failed.length)
}
assert.equal(scene.children.length, 0)
console.log('failures', failed.length)
assert.equal(failed.length, 0)
assert.equal(rows.length, 1386)
function stats(set) {
  return {
    total: set.length,
    early: set.filter((r) => r.win.early).length,
    late: set.filter((r) => r.win.late).length,
    matched: set.filter((r) => r.n).length,
    same: set.filter((r) => r.sample).length,
    close: set.filter((r) => Math.abs(r.delta) <= 50).length,
    slower: set.filter((r) => r.delta > 50).map((r) => r.key),
    faster: set.filter((r) => r.delta < -50).map((r) => r.key),
  }
}
const all = stats(rows),
  old = stats(rows.filter((r) => blocked.has(r.key)))
const covered = new Set([...rows.filter((r) => r.sample), ...extra].map((r) => r.key))
const oldMatched = [...covered].filter((k) => blocked.has(k)).length
const otherClose = extra.filter((r) => Math.abs(r.delta) <= 50).length
console.log(all, old, {
  covered: covered.size,
  oldMatched,
  extra: extra.length,
  otherClose,
  unavailable: unavailable.length,
})
if (process.argv.includes('--report')) {
  const lines = [
    '# 九武器连招输入窗口与实战转招时间',
    '',
    '原始窗口取自 P0.POS 的 NextPose.Start 和 End，包含末帧。独立按 Action、Blend 的 Speed 分段积分，并按前置过渡替换起手 Blend 时长，检查首末模拟帧。NextPose.Time 是转入下一招的过渡时间。9.07 实测中，大刀转入 304 时跨越起始键的那一帧可接招，结束键不变。',
    '',
    '每组从完整起手路径连续出招。先在输入窗口以外的每个模拟帧尝试后招，检查不会出招或排队。独立对局分别只在首帧、末帧输入，验证两端均可衔接。',
    '',
    '共 ' +
      all.total +
      ' 组可执行衔接。' +
      all.early +
      ' 组有窗口之前的可测试帧，' +
      all.late +
      ' 组有窗口之后的可测试帧。其余从动作第一帧开放或开放至收招，新起手不算连招。怒气不足的 50 组见[连招验证](九武器连招验证.md)。',
    '',
    '在 ' +
      Object.keys(files).length +
      ' 份 9.07 MRC 中找到 ' +
      all.matched +
      ' 组相同动作，' +
      all.same +
      ' 组的前招进入过渡与测试路径相同。按实战转招时间中位数，在网页输入窗口内选择最接近的按键帧后实际重打，' +
      all.close +
      ' 组转招时间差在 50 毫秒以内。之前首触被挡的 301 组中，' +
      old.same +
      ' 组可比，' +
      old.close +
      ' 组在 50 毫秒以内。回放中没有相同过渡时不做时间比较。',
    '',
    '另从可用指令中选取其他前置动作，复测 ' +
      extra.length +
      ' 条不同的起手过渡，其中 ' +
      otherClose +
      ' 条转招时间差在 50 毫秒以内。合计覆盖 ' +
      covered.size +
      ' 组不同衔接，包括原 301 组中的 ' +
      oldMatched +
      ' 组。原始回放中的前置动作和测试路径可能不同，补测表列出实际使用的路径。',
    '',
    '开窗帧以开始前招为第 0 帧，每秒 60 帧。过早、过晚为当次检查的窗口外输入帧数。转招和过渡按毫秒计，转招从前招开始算起。差值为网页实测减回放中位数。录像提供动作切换时刻，不能推断玩家实际何时按键。命中与格挡结果另见[后招格挡复测](后招格挡复测.md)。',
    '',
    '| 兵器 | 前招 → 后招 | 开窗帧 | 过早 | 过晚 | 网页转招范围 | 前招过渡 | 后招过渡 | 回放段数 | 相同前招过渡 | 原转招 | 网转招 | 差值 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map((r) => '| ' + r.table.join(' | ') + ' |'),
    '',
    '## 换前置动作后的补测',
    '',
    '| 兵器 | 前招-后招 | 至前招的动作编号 | 前招过渡 | 回放段数 | 原转招 | 网转招 | 差值 |',
    '|---|---|---|---:|---:|---:|---:|---:|',
    ...extra.map((r) => '| ' + r.table.join(' | ') + ' |'),
    '',
    '## 未找到相同前置过渡',
    '',
    '| 前招-后招 | 前招过渡 | 回放段数 |',
    '|---|---:|---:|',
    ...unavailable.map((r) => '| ' + r.join(' | ') + ' |'),
    '',
  ]
  writeFileSync('连招时机复测.md', lines.join('\n'))
}
