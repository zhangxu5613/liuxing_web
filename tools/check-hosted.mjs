import { gameAssets } from './game-assets.mjs'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { Script } from 'node:vm'
import { isDeepStrictEqual } from 'node:util'

const dir = 'dist/liuxing/'
const html = readFileSync(dir + 'index.html', 'utf8')
const manifest = JSON.parse(html.match(/<script id="packs" type="application\/json">(.*?)<\/script>/)[1])
new Script(html.match(/<script>([\s\S]+?)<\/script>/)[1])
const files = dir + 'files/'
for (const key of readdirSync(files)) {
  const buf = readFileSync(files + key)
  if (key.endsWith('.gz')) assert.ok(gunzipSync(buf).equals(readFileSync(files + key.slice(0, -3))), key)
  else assert.equal(createHash('sha256').update(buf).digest('hex'), key.split('.')[0])
}
function load(ref) {
  const buf = readFileSync(files + ref.key)
  assert.equal(buf.length, ref.size)
  return buf
}
new Script(load(manifest.code).toString())
const source = gameAssets()
assert.deepEqual(load(manifest.editions), readFileSync('assets/editions.json'))
const expected = JSON.parse(load(manifest.menu))
const decoder = await build({
  entryPoints: ['src/unpack.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { unpackBattle } = await import(
  'data:text/javascript;base64,' + Buffer.from(decoder.outputFiles[0].contents).toString('base64')
)
const pack = unpackBattle(JSON.parse(load(manifest.battle)), manifest.chunks.map(load))
Object.assign(expected.moves, JSON.parse(load(manifest.stances)), pack.moves)
Object.assign(expected.textures, pack.textures)
expected.people = manifest.actors.map((ref, i) => {
  const { actor, textures } = JSON.parse(load(ref))
  Object.assign(expected.textures, textures)
  return { ...actor, walk: pack.walks[i] }
})
for (const [key, url] of Object.entries(expected.textures)) {
  if (!url.startsWith('/liuxing/files/')) continue
  const bytes = readFileSync(dir + url.slice('/liuxing/'.length))
  expected.textures[key] = 'data:image/webp;base64,' + bytes.toString('base64')
}
for (const [key, url] of Object.entries(expected.sounds)) {
  assert.ok(url.startsWith('/liuxing/files/'))
  const bytes = readFileSync(dir + url.slice('/liuxing/'.length))
  const kind = url.endsWith('.mp3') ? 'mpeg' : 'wav'
  expected.sounds[key] = 'data:audio/' + kind + ';base64,' + bytes.toString('base64')
}
let tracks = 0
for (const clip of [
  ...Object.values(expected.moves),
  ...expected.people.flatMap((p) => Object.values(p.walk)),
]) {
  for (const k of ['frames', 'left']) {
    if (clip[k] instanceof Float32Array) clip[k] = Buffer.from(clip[k].buffer).toString('base64')
  }
  tracks++
}
for (const key of Object.keys(source))
  assert.ok(isDeepStrictEqual(expected[key], source[key]), 'Resource mismatch: ' + key)
console.log(
  'Hosted data round-trip passed:',
  tracks,
  'clips,',
  manifest.actors.length,
  'actors,',
  Object.keys(expected.sounds).length,
  'sounds',
)
