import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import vm from 'node:vm'
import { build } from 'esbuild'
import { parseHTML } from 'linkedom'
import WebSocket from 'ws'

// This test uses two separate copies of the game. Only rendering, audio and
// local storage are stubbed. Both sides communicate through the native Tox DHT.
const port = process.env.TEST_TOX_PORT || '15297'
const host = '127.0.0.1:' + port
const origin = 'http://' + host
const binary = process.platform === 'win32' ? 'meteor-tox.exe' : 'meteor-tox'
const server = process.env.TEST_TOX_PORT
  ? null
  : spawn(resolve(binary), ['-local', '-port', port], { stdio: 'inherit' })
const file = (f) => readFileSync(f, 'utf8')
const wait = async (fn, ms = 5000) => {
  const until = Date.now() + ms
  while (!(await fn())) {
    if (Date.now() > until) throw Error('timeout: ' + String(fn))
    await sleep(25)
  }
}
async function createClient(actor, wi) {
  const { window, document } = parseHTML(
    file('src/page.html').replace('<head>', '<head><meta name="meteor-tox" content="1">'),
  )
  const bundle = await build({
    entryPoints: ['src/main.ts'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    plugins: [
      {
        name: 'match-test',
        setup(b) {
          b.onLoad({ filter: /src[\\/]world\.ts$/ }, () => ({
            contents: `import * as T from 'three';export {scene,floor} from './terrain'; export const camera=new T.PerspectiveCamera(),renderer={domElement:document.createElement('canvas')},resize=()=>{},render=()=>{},initWorld=()=>{}`,
            loader: 'ts',
          }))
          b.onLoad({ filter: /src[\\/]assets\.ts$/ }, (e) => ({
            contents: file(e.path).replace("typeof document === 'undefined'", 'true'),
            loader: 'ts',
          }))
          b.onLoad({ filter: /src[\\/]main\.ts$/ }, (e) => ({
            contents:
              file(e.path).split('main().catch')[0] +
              `\nopt.id=${actor}; opt.weapon=${wi};opt.mute=true;events();home(); globalThis.game={tick,view,hud,leaveRoom,get a(){return player},get b(){return rival},get net(){return match},get time(){return clock},get mode(){return mode},get count(){return countdown},get panel(){return panel}}`,
            loader: 'ts',
          }))
        },
      },
    ],
  })
  const ctx = {
    console,
    Math,
    performance,
    window,
    document,
    atob,
    TextEncoder,
    TextDecoder,
    location: { host },
    innerWidth: 1280,
    innerHeight: 720,
    localStorage: { getItem: () => null, setItem: () => {} },
    Audio: class {
      play() {
        return Promise.resolve()
      }
      pause() {}
    },
    WebSocket: class extends WebSocket {
      constructor(url) {
        super(url, { origin })
      }
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    testAssets: JSON.parse(file('assets/data.json')),
  }
  vm.runInNewContext(bundle.outputFiles[0].text, ctx)
  const el = (id) => document.getElementById(id)
  el('flash').animate = () => {}
  const key = (code, down = true) => {
    const e = new window.Event(down ? 'keydown' : 'keyup', { cancelable: true })
    Object.assign(e, { code, key: code })
    window.dispatchEvent(e)
  }
  const press = (k) => {
    key(k)
    key(k, false)
  }
  const g = ctx.game
  function turn() {
    if (g.mode !== 'play') return
    g.tick()
    if (g.b) {
      g.view(1 / 60)
      g.hud()
    }
  }
  return { g, el, key, press, turn }
}
let a, b
try {
  await wait(async () => {
    try {
      return (await (await fetch(origin + '/ready')).text()) === 'meteor-tox-1'
    } catch {
      return false
    }
  })
  assert.equal((await fetch(origin + '/net/go.mod')).status, 404)
  assert.ok((await (await fetch(origin + '/')).text()).includes('name="meteor-tox"'))
  a = await createClient(0, 2)
  b = await createClient(1, 1)
  a.el('online').onclick()
  b.el('online').onclick()
  b.el('roomInput').value = 'bad'
  b.el('btn1').onclick()
  assert.ok(!b.g.net && b.el('roomHint').textContent.includes('MJ1-'))
  a.el('seconds').oninput({ target: { value: 60 } })
  a.el('btn0').onclick()
  await wait(() => a.el('roomCode')?.value)
  const code = a.el('roomCode').value
  assert.match(code, /^MJ1-[a-zA-Z0-9_-]{67}$/)
  b.el('roomInput').value = code
  b.el('btn1').onclick()
  await wait(() => a.g.net?.playing && b.g.net?.playing, 75000)
  console.log('Both clients joined', a.g.net.link, b.g.net.link)
  assert.equal(a.g.time, 60)
  assert.equal(b.g.time, 60)
  assert.equal(a.g.a.wi, b.g.b.wi)
  assert.equal(a.g.b.wi, b.g.a.wi)
  assert.equal(a.g.a.actor, b.g.b.actor)
  assert.equal(a.g.b.actor, b.g.a.actor)
  assert.ok(b.g.a.p.y > a.g.a.p.y)
  const snapshots = [new Map(), new Map()]
  const presses = new Set()
  let checks = 0,
    didHit = false
  const until = Date.now() + 23000
  while (Math.min(a.g.net?.frame || 0, b.g.net?.frame || 0) < 430) {
    if (!a.g.net || !b.g.net || Date.now() > until)
      throw Error(
        'match interrupted ' +
          [a, b].map(({ g, el }) => [g.net?.frame, g.panel, el('reason')?.textContent]),
      )
    for (const [i, c] of [a, b].entries()) {
      const n = c.g.net.frame
      if (!c.g.count && !presses.has(i + '-' + n)) {
        presses.add(i + '-' + n)
        if (!i && n === 124) c.key('KeyW')
        if (!i && n === 151) c.key('KeyW', false)
        if (!i && n === 155) c.press('KeyS')
        if (!i && n === 158) c.press('KeyW')
        if (!i && n === 160) c.press('KeyJ')
        if (i && n === 298) c.press('KeyJ')
        if (i && n === 358) c.press('KeyE')
      }
      c.turn()
      if (!c.g.net || c.g.net.frame === n) continue
      const list = i ? [c.g.b, c.g.a] : [c.g.a, c.g.b]
      if (list[0].id === 305 && list[1].hp < 200) didHit = true
      const state = list.map((f) => [f.id, f.wi, f.hpUnits, f.rage, f.p.x, f.p.y, f.jump, f.face])
      snapshots[i].set(n, state)
      const other = snapshots[1 - i].get(n)
      if (other) {
        assert.deepEqual(state, other)
        checks++
      }
    }
    await sleep(16)
  }
  assert.ok(checks >= 430)
  assert.ok(didHit, 'guest must take damage from SW')
  assert.ok(b.g.a.rage > 0)
  assert.equal(b.g.a.wi, 2)
  console.log(checks, 'matched frames, guest HP', b.g.a.hp, 'rage', b.g.a.rage)
  a.press('Escape')
  a.press('Escape')
  await wait(() => !b.g.net)
  assert.ok(b.el('reason').textContent.includes('离开'))
  assert.equal(a.g.mode, 'home')
  b.el('btn1').onclick()
  b.el('train').onclick()
  assert.equal(b.g.mode, 'play')
  assert.equal(b.g.a.hp, 200)
  console.log('Exit notification and return to training passed')
} finally {
  a?.g.leaveRoom()
  b?.g.leaveRoom()
  server?.kill()
}
