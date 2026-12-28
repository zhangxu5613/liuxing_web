import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

// The local build stays a portable, self-contained HTML file. The website
// serves immutable files independently so an interrupted transfer can resume.
export function hostedPage({ template, style, js, boot, data, editions, font }) {
  const root = 'dist/liuxing'
  const dir = root + '/files/'
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  function file(value, ext = 'json') {
    const bytes = Buffer.isBuffer(value)
      ? value
      : Buffer.from(
          typeof value === 'string'
            ? value
            : JSON.stringify(value, (_, v) => (Object.is(v, -0) ? JSON.rawJSON('-0') : v)),
        )
    const key = createHash('sha256').update(bytes).digest('hex') + '.' + ext
    fs.writeFileSync(dir + key, bytes)
    const gzip = gzipSync(bytes, { level: 9 })
    if (gzip.length < bytes.length && ext !== 'mp3' && ext !== 'wav' && ext !== 'ttf')
      fs.writeFileSync(dir + key + '.gz', gzip)
    return { key, size: bytes.length, wire: Math.min(gzip.length, bytes.length) }
  }
  const path = (ref) => '/liuxing/files/' + ref.key
  for (const [id, uri] of Object.entries(data.sounds)) {
    const [media, b64] = uri.split(',')
    data.sounds[id] = path(file(Buffer.from(b64, 'base64'), media.includes('mpeg') ? 'mp3' : 'wav'))
  }
  const { people, moves, textures, ...base } = data
  // Both outfits share the head and ribbon atlas. Cache it once across
  // the two character packs, including on a first load with white selected.
  if (textures['nezha-satin.webp']) {
    const atlas = Buffer.from(textures['nezha.webp'].split(',')[1], 'base64')
    textures['nezha.webp'] = path(file(atlas, 'webp'))
  }
  const remaining = { ...textures }
  function take(model, chosen = {}) {
    const outfit = model.costume ? ['nezha.webp'] : []
    if (model.costume?.groups) outfit.push('nezha-satin.webp', 'nezha-trim.webp')
    for (const key of [...Object.keys(model.groups), ...outfit])
      if (textures[key]) {
        chosen[key] = textures[key]
        delete remaining[key]
      }
    if (model.left) take(model.left, chosen)
    for (const m of model.forms ?? []) take(m, chosen)
    return chosen
  }
  const menuTextures = take(data.stage)
  for (const w of data.weapons) take(w, menuTextures)
  const actors = people.map(({ walk, ...actor }) => file({ actor, textures: take(actor) }))
  const idles = new Set([4, 5, 6, 7, 8, 9, 400, 401, 404])
  const menuMoves = {},
    stances = {},
    fightMoves = {}
  for (const [id, clip] of Object.entries(moves)) {
    if (idles.has(+id)) stances[id] = clip
    else {
      // FX anchors and the follow map are read during module initialization.
      menuMoves[id] = { follow: clip.follow, fx: clip.fx }
      fightMoves[id] = clip
    }
  }
  const menu = file({ ...base, moves: menuMoves, textures: menuTextures })
  const walks = people.map((p) => p.walk)
  // Column-wise byte storage groups like components of neighbouring frames.
  // No rounding or resampling: the decoder reconstructs the original float bits.
  const parts = [],
    ranges = new Map()
  let offset = 0
  for (const clip of [...Object.values(fightMoves), ...walks.flatMap(Object.values)]) {
    for (const field of ['frames', 'left']) {
      const raw = clip[field]
      if (!raw) continue
      if (!ranges.has(raw)) {
        const buf = Buffer.from(raw, 'base64')
        const width = field === 'frames' ? 560 : 56
        if (buf.length % width) throw Error('invalid frame length')
        const striped = Buffer.alloc(buf.length)
        let i = 0
        for (let c = 0; c < width; c++) for (let j = c; j < buf.length; j += width) striped[i++] = buf[j]
        parts.push(striped)
        ranges.set(raw, [offset, buf.length])
        offset += buf.length
      }
      clip[field] = ranges.get(raw)
    }
  }
  const frames = Buffer.concat(parts)
  const chunks = []
  const stride = 320 * 1024
  for (let n = 0; n < frames.length; n += stride)
    chunks.push(file(frames.subarray(n, n + stride), 'bin'))
  const manifest = {
    menu,
    stances: file(stances),
    actors,
    code: file(js, 'js'),
    battle: file({ moves: fightMoves, walks, textures: remaining }),
    editions: file(editions),
    chunks,
  }
  const css = style
    .replace('data:font/ttf;base64,BRUSHFONT', path(file(font, 'ttf')))
    .replace('@font-face {', '@font-face {font-display:swap;')
  const html = template
    .replace('<head>', '<head><meta name="meteor-tox" content="hosted">')
    .replace('/*CSS*/', () => css)
    .replace(
      /<script type="application\/json" id="data">[\s\S]*?<script>\/\*GAME\*\/<\/script>/,
      () =>
        '<script id="packs" type="application/json">' +
        JSON.stringify(manifest) +
        '</script>\n<script>' +
        boot.replace(/<\/script/gi, '<\\/script') +
        '</script>',
    )
  if (html.includes('/*GAME*/') || !html.includes('id="packs"')) throw Error('missing website bootstrap')
  const body = gzipSync(html, { level: 9 })
  fs.writeFileSync(root + '/index.html', html)
  fs.writeFileSync(root + '/index.html.gz', body)
  console.log(
    'Hosted bytes: page',
    body.length,
    'initial menu incl. first actor',
    body.length + menu.wire + manifest.stances.wire + actors[0].wire + manifest.code.wire + font.length,
    'animation blocks',
    chunks.length,
  )
}
