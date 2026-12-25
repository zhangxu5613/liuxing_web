import fs from 'node:fs'
import path from 'node:path'
import { hostedPage } from './tools/hosted.mjs'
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
const template = read('src/page.html').replace('LICENSES', () =>
  ['vendor/OFL.txt', 'vendor/three-LICENSE'].map(read).join('\n'),
)
const style = read('src/style.css')
const font = fs.readFileSync('vendor/brush.ttf')
import { gameAssets } from './tools/game-assets.mjs'
const source = gameAssets()
const editions = read('assets/editions.json')
if (process.argv.includes('--hosted')) {
  const { outputFiles } = await esbuild.build({
    entryPoints: ['src/bootstrap.ts'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2020',
    legalComments: 'none',
  })
  hostedPage({ template, style, js, boot: outputFiles[0].text, data: source, editions, font })
} else {
  const data = JSON.stringify(source, (_, v) => Object.is(v, -0) ? JSON.rawJSON('-0') : v).slice(0, -1) + ',"editions":' + editions + '}'
  const page = template
    .replace('/*CSS*/', () => style.replace('BRUSHFONT', () => font.toString('base64')))
    .replace('/*GAME*/', () => js.replace(/<\/script/gi, '<\\/script'))
    .replace('/*DATA*/', () => data.replaceAll('<', '\\u003c'))
  fs.writeFileSync('流星蝴蝶剑.html', page)
}
