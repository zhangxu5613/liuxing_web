import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { weapons, scene, edition } from './harness.mjs'
import {
  records,
  exceptions,
  openers,
  label,
  style,
  fmtSeq,
  attempt,
  failed,
  resolveLabel,
} from './combo-lab.mjs'

const quick = process.argv.includes('--quick')
const selected = process.argv.find((x) => x.startsWith('--weapon='))?.split('=')[1]
const subset = (xs) => xs.filter((row) => !selected || selected.split(',').includes(String(row.w)))
const settings = [24, 36, 54].flatMap((distance) => [0, 0.5, 0.8].map((phase) => [distance, phase]))
const summary = []
const cases = []
for (let w = 0; w < weapons.length; w++) {
  const edges = subset(records).filter((r) => r.w === w)
  if (!edges.length) continue
  const before = failed.length
  for (const edge of edges) {
    const full = !edge.limited && !quick
    const normal = (full ? settings : settings.slice(0, 1)).map(([d, p]) =>
      attempt(edge, d, p, false),
    )
    const guards = full ? settings.map(([d, p]) => attempt(edge, d, p, true)) : []
    cases.push({ edge, normal, guards })
  }
  const live = cases.filter((x) => x.edge.w === w && !x.edge.limited)
  const matched = live.filter((x) => x.normal.some((r) => r.first > 0 && r.second > 0)).length
  const landed = live.filter((x) => x.normal.some((r) => r.second > 0)).length
  const blocked = live.filter((x) => x.guards[0]?.hitGuard).length
  const early = live.filter((x) =>
    x.guards.some(
      (g) =>
        g.first > 0 && g.second > 0 && !g.hitGuard && g.interval != null && g.interval < g.guardAt,
    ),
  ).length
  const stats = [
    weapons[w].name,
    edges.length,
    edges.length - live.length,
    live.length,
    matched,
    landed,
    blocked,
    early,
  ]
  console.log(stats.join(' '), 'errors', failed.length - before)
  summary.push(stats)
}
// In continuous play 430 displaces the target before the kick. Retain
// this miss separately from a kick that starts at the specified range.
for (const row of subset(openers).filter((r) => r.w === 6 && r.air && !r.seq && r.f)) {
  const result = attempt({ ...row, route: [row] }, 24, 0, false)
  if (row.f === 1) assert.equal(result.first, 0)
}
const starters = subset(openers).map((row) => {
  const results = [attempt(row, 24, 0, false), attempt(row, 24, 0, true)]
  if (row.air && !row.seq) {
    for (const delay of [6, 20, 31, 35]) results.push(attempt(row, 24, 0, false, delay))
    // The two suspended cuts pass overhead at frame 27. Check the
    // miss as well as the late hit, keeping the standard run unchanged.
    if (row.id === 245 || row.id === 478) {
      assert.equal(results[0].first, 0, 'early air A ' + resolveLabel(row))
      assert.equal(results[5].first, row.id === 245 ? 30 : 40, resolveLabel(row))
    } else assert.ok(results[0].first > 0, 'air A did not hit on descent ' + resolveLabel(row))
    console.log(
      'air A',
      row.w,
      row.f,
      row.id,
      'frames 27 / 35',
      results[0].first / 10,
      results[5].first / 10,
    )
  }
  return { row, results }
})
if (!selected) {
  assert.equal(records.length, edition === '1.07' ? 764 : 1436)
  assert.equal(records.filter((r) => r.limited).length, edition === '1.07' ? 24 : 50)
  assert.equal(starters.length, 146)
}
const output = process.argv.find((s) => s.startsWith('--output='))?.slice(9)
if (output && !failed.length)
  writeFileSync(output, JSON.stringify({ edition, settings, summary, starters, cases }))
if (
  edition === '9.07' &&
  process.argv.includes('--report') &&
  !failed.length &&
  !quick &&
  !selected
) {
  const previous = new Map(
    JSON.parse(readFileSync(new URL('pending907.json', import.meta.url))).map(([a, b, mask]) => [
      a + '-' + b,
      mask,
    ]),
  )
  const gained = [],
    lost = [],
    newBlocks = [],
    cleared = []
  for (const { edge, normal, guards } of cases) {
    if (edge.limited) continue
    const key = edge.id + '-' + edge.next.id
    const old = previous.get(key) ?? 0
    const dual = normal.some((r) => r.first > 0 && r.second > 0)
    if (dual && old & 1) gained.push(key)
    if (!dual && !(old & 1)) lost.push(key)
    if (guards[0].hitGuard && !(old & 2)) newBlocks.push(key)
    if (!guards[0].hitGuard && old & 2) cleared.push(key)
  }
  const describe = (rows) =>
    rows.length + ' 组' + (rows.length ? '（' + rows.join('、') + '）' : '')
  const lines = [
    '# 9.07 九武器连招与防御测试',
    '',
    '依据本机 Common/character.act 的目标和动作分组、P0.POS 的 NextPose 窗口及 Attack 参数。按键另参考[9.07 出招表](https://www.962.net/gl/31187_2.html)。逐段验证直接转招，循环连招按每条边统计。自动接段跟随实际动画，连招测试中乾坤刀经切换动作进入相应形态，保留切换时的伤害和推挤。',
    '',
    '共 1661 条 ACT 原始记录。指虎左右打虎中有 220 个其他武器或不可由指虎指令选择的表项，另有 3 条重复、2 条共用相同指令。可区分 1436 组，开局 100 怒下可执行 1386 组，另 50 组验证怒气不足会拒绝。',
    '',
    '孟星魂对持长枪的冷燕，双方初始 200 血。对手正常受击、移动、倒地，招式之间不重置位置、姿势、气血或怒气。用每个动作的一条起手路径测试，不穷举无限多的前缀。方向按 WASD 书写，攻指左键或 J。',
    '',
    '每组可执行衔接从正面 24、36、54 单位开始，每个距离都在窗口开始、50%、80% 处输入。每种条件各测不防御、从前招首次命中后的下一帧起持续防御，共 24,948 局。剑与指虎的空中平攻连招在短跳第 13 个模拟帧后输入，其他空中起手在第 27 帧后输入。汇总中的双中和后招扣血取不防御组。',
    '',
    '| 武器 | 指令组合 | 怒气不足 | 成功转招 | 至少一次前后都扣血 | 至少一次后招扣血 | 24 距离最早输入后招首触被挡 | 至少一次转防前命中 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...summary.map((row) => '| ' + row.join(' | ') + ' |'),
    '| 合计 | ' +
      summary[0]
        .slice(1)
        .map((_, i) => summary.reduce((s, r) => s + r[i + 1], 0))
        .join(' | ') +
      ' |',
    '',
    '后招无伤害包括位移、变式、增益和未碰到目标等情况。被挡列只计前招已命中、后招第一次接触被正常格挡的案例。破防招可在对方已防御时继续扣血。测试结果描述网页在这些条件下的行为，不能据此认定原版每个组合都能或都不能防御。',
    '',
    '与 1372a5b 相比，双中新增 ' +
      describe(gained) +
      '，减少 ' +
      describe(lost) +
      '。24 单位最早接招时，首触被挡新增 ' +
      describe(newBlocks) +
      '，减少 ' +
      describe(cleared) +
      '。',
    '',
    '522-456 和 522-523 原先将切招当帧的伤害算进了上一招，这两项修正了统计。299 和 470 击飞对手后不再额外推挤，473 按连续三次范围命中核对。更多起距和原版采样见[连招位移复测](连招位移复测.md)。',
    '',
    '## 空中 A',
    '',
    '单招测试从对应形态、距离 24 开始，每列按跳起后不同模拟帧数点击攻击。另测了乾坤刀从持刀切至持枪再跳起，切换动作会将目标推远，该次空踢落空。格内为该招连同自动段的总伤害。另以鼠标和 J 测试所有兵器的短跳、高跳、空中再次按跳及空中多段平攻，共 108 条输入路径。',
    '',
    '| 武器 | 空中平攻 | 6 帧 | 20 帧 | 27 帧 | 31 帧 | 35 帧 |',
    '|---|---|---:|---:|---:|---:|---:|',
    ...starters
      .filter((x) => x.row.air && !x.row.seq)
      .map(
        ({ row: r, results: v }) =>
          '| ' +
          [
            weapons[r.w].name + style(r.w, r.f),
            label(r.id),
            ...[2, 3, 0, 4, 5].map((j) => v[j].first / 10),
          ].join(' | ') +
          ' |',
      ),
    '',
    '## 逐招受击',
    '',
    '下表列出所有起手，含切换形态、空中方向攻击、自动段。第一列伤害为距离 24 无防御，后面两列来自受击后持续防御的独立对局。无接触、无硬直或已经死亡时没有转防数据。时间采用每秒 60 个模拟帧。全部方向的硬直见[受击时间](受击时间.md)。',
    '',
    '| 武器 | 输入 | 动作 | 伤害 | 受击后按防御的姿势编号 | 最后受击至防御帧数 |',
    '|---|---|---|---:|---|---:|',
    ...starters.map(
      ({ row: r, results: [u, g] }) =>
        '| ' +
        [
          weapons[r.w].name + style(r.w, r.f),
          fmtSeq(r),
          label(r.id),
          u.first / 10,
          g.responses.join('→'),
          g.guardAt ?? '—',
        ].join(' | ') +
        ' |',
    ),
    '',
    '## 逐组衔接',
    '',
    '每个距离列出三种输入时机下的前招 → 后招伤害，按窗口起点、50%、80% 排列，相同的三项合并。后招包含自动段。首触间隔、转防情况和防御伤害单列起距 24 最早输入的一局，间隔从前招最后一次未被挡的命中算到后招第一次接触，单位为帧。末列按起距分组，组内从左至右对应三种输入时机。中表示转防前命中，挡表示首触被挡，破表示转防后命中，空表示一段或两段没有命中。未发生有效前招命中、没有接触、或未转防的部分用横线表示。',
    '',
  ]
  for (const [wi, w] of weapons.entries()) {
    lines.push(
      '### ' + w.name,
      '',
      '| 前招 → 后招 | 全部输入顺序 | 24 | 36 | 54 | 首触间隔 | 转防情况 | 防御对局后招伤害 | 持续防御 24 / 36 / 54 |',
      '|---|---|---|---|---|---:|---|---:|---|',
    )
    for (const { edge: r, normal, guards } of cases.filter((x) => x.edge.w === wi)) {
      const row = [
        label(r.id) + ' → ' + label(r.next.id),
        style(wi, r.route[0].start) + [...r.route, r.next].map(fmtSeq).join(' → '),
      ]
      const [g] = guards
      const groups = [0, 3, 6]
      if (r.limited) row.push('怒气不足', '—', '—', '—', '—', '—', '—')
      else
        row.push(
          ...groups.map((i) => {
            const hp = normal.slice(i, i + 3).map((v) => v.first / 10 + ' → ' + v.second / 10)
            return new Set(hp).size === 1 ? hp[0] : hp.join(' / ')
          }),
          g.interval ?? '—',
          !g.first
            ? '前招未扣血'
            : g.interval === null
              ? '后招未接触'
              : g.hitGuard
                ? '被挡'
                : g.guardAt !== null && g.guardAt <= g.interval
                  ? '已防御后命中'
                  : '转防前命中',
          g.second / 10,
          groups
            .map((i) =>
              guards
                .slice(i, i + 3)
                .map((v) =>
                  v.hitGuard
                    ? '挡'
                    : !v.first || !v.second || v.interval == null
                      ? '空'
                      : v.interval < v.guardAt
                        ? '中'
                        : '破',
                )
                .join(''),
            )
            .join(' / '),
        )
      lines.push('| ' + row.join(' | ') + ' |')
    }
    lines.push('')
  }
  lines.push(
    '### 共用输入或重复项',
    '',
    ...exceptions
      .filter((x) => ![412, 413].includes(x.id))
      .map((x) => '- ' + x.id + ' → ' + x.target + '　' + x.why),
    '',
  )
  writeFileSync('九武器连招验证.md', lines.join('\n'))
}
assert.equal(scene.children.length, 0)
if (failed.length) {
  console.log(failed.slice(0, 16).join('\n'))
  console.log(
    'errors by source',
    [...new Set(failed.map((e) => e.split('/')[2]))].join(','),
    failed.length,
  )
  process.exitCode = 1
}
