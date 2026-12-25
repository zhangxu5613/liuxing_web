import { gameAssets } from './game-assets.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const base = path.resolve(process.env.BUILD_ROOT || '.')
const req = createRequire(path.join(base, 'package.json'))
const esbuild = req('esbuild')
// Seed before importing the game: combat captures Math.random at module load.
let seed = 985
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
globalThis.testAssets = gameAssets()
globalThis.testAssets.editions = JSON.parse(fs.readFileSync('assets/editions.json'))
globalThis.testEdition = process.env.METEOR_EDITION
const bundle = await esbuild.build({
  stdin: {
    contents:
      'export * from "./src/commands";export * from "./src/combat";export * from "./src/terrain"; export * from "./src/grounding"; export * from "./src/assets"; export * from "./src/drops"',
    resolveDir: process.cwd(),
  },
  platform: 'node',
  nodePaths: [base + '/node_modules'],
  bundle: true,
  write: false,
  format: 'esm',
})
export const {
  chainTarget,
  selectEdition,
  edition,
  entry,
  tex,
  follow,
  weapons,
  names,
  costs,
  settleHit,
  books,
  forms,
  skies,
  airPose,
  listFor,
  formLight,
  Directions,
  stations,
  DroppedWeapons,
  data,
  Fighter,
  PracticeGuard,
  effects,
  endingDuration,
  tickEnding,
  separate,
  V,
  Rig,
  clipFor,
  groundLift,
  groundMargin,
  drawGrounded,
  surfaceHeight,
  floor,
  scene,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
export const idle = { move: new V() }
export function duel(i, w, d = 36, rival = (i + 1) % 20, arm = 1) {
  const a = new Fighter(i, w, false, () => {}),
    b = new Fighter(rival, arm, true, () => {})
  const origin = Number.isFinite(floor(0, d)) ? 0 : -d / 2
  a.reset(0, origin, 0)
  b.reset(0, origin + d, Math.PI)
  if (!Number.isFinite(a.p.z + b.p.z)) throw Error('invalid arena position ' + d)
  function step(command, target = idle, fixed = true, aim = 0) {
    a.tick({ ...idle, command, aim }, b)
    b.tick(target, a)
    const probe = fixed ? 'stationary-test-target' : undefined
    separate(a, b, probe)
    a.sync()
    b.sync()
    a.check(b, probe)
    b.check(a)
    effects(1 / 60)
  }
  function end() {
    a.dispose()
    b.dispose()
    effects(0, true)
  }
  return { a, b, step, end }
}
