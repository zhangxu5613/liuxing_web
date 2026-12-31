import { gameAssets } from './game-assets.mjs'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { build } from 'esbuild'
import { parseHTML } from 'linkedom'
import WebSocket from 'ws'

const file = (f) => readFileSync(f, 'utf8')
export async function createClient(
  actor,
  wi,
  host = 'localhost',
  hosted = false,
  storage = new Map(),
  socket,
  clock = performance,
) {
  const protocol = hosted ? 'https:' : 'http:'
  const origin = protocol + '//' + host
  const { window, document } = parseHTML(
    file('src/page.html').replace(
      '<head>',
      `<head><meta name="meteor-tox" content="${hosted ? 'hosted' : '1'}">`,
    ),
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
            contents: `import * as T from 'three';export {scene,floor} from './terrain'; export const camera=new T.PerspectiveCamera(),renderer={domElement:document.getElementById('scene')},resize=()=>{},render=()=>{},initWorld=()=>{},applyLighting=()=>{},applyStoryScene=()=>{}`,
            loader: 'ts',
          }))
          b.onLoad({ filter: /src[\\/]assets\.ts$/ }, (e) => ({
            contents: file(e.path).replace("typeof document === 'undefined'", 'true'),
            loader: 'ts',
          }))
          b.onLoad({ filter: /src[\\/]main\.ts$/ }, (e) => ({
            contents:
              file(e.path).split('main().catch')[0] +
              `\nopt.id=${actor}; opt.weapon=${wi};opt.mute=true;events();home(); globalThis.game={tick,advanceCombat,alignCamera:()=>{yaw=player.face},drops,view,hud,leaveRoom,control,telemetry,setClock:(n)=>{clock=n},eye:camera,get camera(){return [cameraYaw,cameraPitch]},get isLocked(){return locked},get a(){return player},get b(){return rival},get net(){return match},get time(){return clock},get mode(){return mode},get count(){return countdown},get panel(){return panel}}`,
            loader: 'ts',
          }))
        },
      },
    ],
  })
  const ctx = {
    console,
    Math,
    performance: clock,
    AbortController,
    fetch: (path, options) => fetch(new URL(path, origin), options),
    window,
    document,
    atob,
    TextEncoder,
    TextDecoder,
    location: { host, protocol },
    innerWidth: 1280,
    innerHeight: 720,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    Audio: class {
      play() {
        return Promise.resolve()
      }
      pause() {}
    },
    WebSocket:
      socket ??
      class extends WebSocket {
        constructor(url) {
          super(url, { origin })
        }
      },
    setTimeout: () => 0,
    clearTimeout: () => {},
    testAssets: {
      ...gameAssets(),
      editions: JSON.parse(file('assets/editions.json')),
    },
    testEdition: process.env.METEOR_EDITION,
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
  // Model both browser-initiated release (Escape) and game-initiated exits.
  const canvas = el('scene')
  document.hasFocus = () => true
  const pointer = (element) => {
    document.pointerLockElement = element
    document.dispatchEvent(new window.Event('pointerlockchange'))
  }
  document.exitPointerLock = () => pointer(null)
  canvas.requestPointerLock = () => pointer(canvas)
  return { g, el, key, press, turn, document, window, canvas, pointer }
}
