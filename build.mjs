import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
const base = path.resolve(process.env.BUILD_ROOT || '.')
const req = createRequire(path.join(base, 'package.json'))
const esbuild = req('esbuild')
const js = (
  await esbuild.build({
    entryPoints: ['src/main.ts'],
    nodePaths: [base + '/node_modules'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2020',
    legalComments: 'none',
  })
).outputFiles[0].text
const read = (f) => fs.readFileSync(f, 'utf8')
let page = read('src/page.html').replace('/*CSS*/', () =>
  read('src/style.css').replace('BRUSHFONT', () =>
    fs.readFileSync('vendor/brush.ttf').toString('base64'),
  ),
)
page = page
  .replace('/*GAME*/', () => js.replace(/<\/script/gi, '<\\/script'))
  .replace('/*DATA*/', () => read('assets/data.json').replaceAll('<', '\\u003c'))
page = page.replace('LICENSES', () => ['vendor/OFL.txt', 'vendor/three-LICENSE'].map(read).join('\n'))
if (process.argv.includes('--hosted')) {
  page = page.replace('<head>', '<head><meta name="meteor-tox" content="hosted">')
  fs.mkdirSync('dist/liuxing', { recursive: true })
  fs.writeFileSync('dist/liuxing/index.html', page)
  fs.writeFileSync('dist/liuxing/index.html.gz', gzipSync(page, { level: 9 }))
} else fs.writeFileSync('流星蝴蝶剑.html', page)
