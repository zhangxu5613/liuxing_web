// Bootstrap once from the game already installed on this server.
// Git tracks the required content hash, never the local game pack.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const expected = readFileSync('deploy/assets.sha256', 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(expected)) throw Error('资源版本格式有误')
const dir = join(homedir(), '.local/share/liuxing')
const cache = join(dir, expected + '.json')
const page = '/srv/liuxing/current/index.html'
const missing = '需要匹配的本地资源文件 ' + cache
let data
if (existsSync(cache)) {
  data = readFileSync(cache)
} else {
  if (!existsSync(page)) throw Error(missing)
  const html = readFileSync(page)
  const tag = '<script type="application/json" id="data">'
  const start = html.indexOf(tag)
  const end = html.indexOf('</script>', start + tag.length)
  if (start < 0 || end === -1) throw Error(missing)
  data = html.subarray(start + tag.length, end)
}
if (createHash('sha256').update(data).digest('hex') !== expected) throw Error(missing)
JSON.parse(data.toString('utf8'))
if (!existsSync(cache)) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(cache, data, { flag: 'wx', mode: 0o600 })
}
mkdirSync('assets', { recursive: true })
writeFileSync('assets/data.json', data, { mode: 0o600 })
console.log('资源校验通过', expected)

const versions = readFileSync('deploy/editions.sha256', 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(versions)) throw Error('版本差异文件校验值格式有误')
const file = join(dir, versions + '.json')
const delta = readFileSync(file)
if (createHash('sha256').update(delta).digest('hex') !== versions)
  throw Error('版本差异文件校验失败 ' + file)
writeFileSync('assets/editions.json', delta, { mode: 0o600 })
console.log('版本差异校验通过', versions)

// Keep locally supplied costume and animation data out of source control.
// Check all additions before the release script can switch the live build.
const extras = JSON.parse(readFileSync('deploy/extra-assets.json', 'utf8'))
for (const name of ['burst', 'rest', 'nezha', 'nezha-white']) {
  const hash = extras[name]
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error(name + ' 资源校验值格式有误')
  const local = join(dir, hash + '.json')
  if (!existsSync(local)) throw Error('缺少 ' + name + ' 资源，请准备 ' + local)
  const bytes = readFileSync(local)
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('资源文件校验失败 ' + local)
  writeFileSync('assets/' + name + '.json', bytes, { mode: 0o600 })
  console.log(name, '资源校验通过', hash)
}
