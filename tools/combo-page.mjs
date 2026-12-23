import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const cells = (line) =>
  line
    .split('|')
    .slice(1, -1)
    .map((s) => s.trim())
const timings = new Map(
  read('../连招时机复测.md')
    .split('## 换前置')[0]
    .split('\n')
    .filter((line) => line.startsWith('| ') && /\d+ → /.test(line))
    .map((line) => {
      const [, name, ...times] = cells(line)
      return [name, times]
    }),
)
const cases = []
let weapon
for (const line of read('../九武器连招验证.md').split('## 逐组衔接')[1].split('\n')) {
  if (line.startsWith('### ')) weapon = line.slice(4)
  if (!line.startsWith('| ') || line.startsWith('| 前招')) continue
  const [name, keys, ...values] = cells(line)
  const times = timings.get(name)
  const limited = values[0] === '怒气不足'
  assert.equal(limited, !times, name)
  let hits = [],
    guards = []
  if (!limited) {
    hits = values.slice(0, 3).map((c) => {
      const list = c.split(' / ')
      return list.length === 1 ? Array(3).fill(c) : list
    })
    guards = values[6].split(' / ')
    assert.ok(
      hits.every((x) => x.length === 3) &&
        guards.length === 3 &&
        guards.every((x) => x.length === 3),
    )
  }
  cases.push({
    weapon,
    name,
    keys,
    times,
    hits,
    guards,
    interval: values[3],
    status: limited ? '怒气不足' : values[4],
    damage: values[5],
  })
}
assert.equal(cases.length, 1436)
assert.equal(timings.size, 1386)
const page = read('./combo-page.html').replace('/*CASES*/', () =>
  JSON.stringify(cases).replaceAll('<', '\\u003c'),
)
writeFileSync(process.argv[2] || '../九武器连招实测.html', page)
console.log('Searchable report', cases.length, 'routes')
