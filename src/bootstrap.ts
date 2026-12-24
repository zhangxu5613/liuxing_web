import { unpackBattle } from './unpack'

type FileRef = { key: string; size: number; wire: number }
type PackList = {
  menu: FileRef
  stances: FileRef
  code: FileRef
  actors: FileRef[]
  battle: FileRef
  editions: FileRef
  chunks: FileRef[]
}
type Textures = (values: Record<string, string>) => Promise<unknown>
type Action = () => void
const el = (id: string) => document.getElementById(id)!
const manifest: PackList = JSON.parse(el('packs').textContent!)
const screen = el('load')
screen.innerHTML =
  '<svg><use href="#butterfly"/></svg><strong id="phase"></strong><progress max="100" id="meter"></progress><small id="amount"></small><div><button id="retry" hidden>重试</button><button id="cancel" hidden>返回</button></div>'
const status = document.createElement('button')
status.id = 'transfer'
status.hidden = true
document.body.append(status)
let actor = 0
try {
  const index = JSON.parse(localStorage.getItem('meteor-web-1') || '{}').id
  if (Number.isInteger(index) && manifest.actors[index]) actor = index
} catch {}
const initial = [manifest.code, manifest.menu, manifest.stances, manifest.actors[actor]]
const rest = [
  manifest.battle,
  manifest.editions,
  ...manifest.chunks,
  ...manifest.actors.filter((_, i) => i !== actor),
]
const progress = new Map<string, number>()
let inMenu = false,
  done = false,
  error = '',
  waiting: Action | undefined
let data: any, loadTextures: Textures, applyEdition: Action
let running = false
function display() {
  const list = inMenu ? rest : initial
  const total = list.reduce((n, r) => n + r.wire, 0)
  const got = list.reduce((n, r) => n + r.wire * (progress.get(r.key) || 0), 0)
  const pct = Math.min(99, Math.floor((100 * got) / total))
  const title = inMenu ? '准备对战资源' : '正在载入四方阵'
  el('phase').textContent = error || title
  const meter = el('meter') as HTMLProgressElement
  meter.value = pct
  const label =
    pct + '%　' + (got / 1048576).toFixed(2) + ' / ' + (total / 1048576).toFixed(2) + ' MB'
  el('amount').textContent = error ? '请检查网络连接后重试' : label
  el('cancel').hidden = !waiting
  el('retry').hidden = !error
  screen.hidden = inMenu && !waiting
  status.hidden = !inMenu || !!waiting || done
  status.textContent = error ? '对战资源中断 · 点击重试' : title + '　' + pct + '%'
}
function cancel() {
  waiting = undefined
  display()
}
el('cancel').onclick = cancel
window.addEventListener(
  'keydown',
  (e) => {
    if (!screen.hidden) {
      if (e.code === 'Escape' && waiting) cancel()
      e.stopImmediatePropagation()
    }
  },
  true,
)

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const tasks = new Map<string, Promise<Uint8Array>>()
function get(ref: FileRef) {
  let job = tasks.get(ref.key)
  if (!job) {
    job = download(ref).catch((e) => {
      tasks.delete(ref.key)
      throw e
    })
    tasks.set(ref.key, job)
  }
  return job
}
async function download(ref: FileRef) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController()
    let timer: number
    const reset = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => controller.abort(), 18000)
    }
    try {
      reset()
      const response = await fetch('/liuxing/files/' + ref.key, {
        signal: controller.signal,
        cache: attempt ? 'reload' : 'default',
      })
      if (!response.ok || !response.body) throw Error('HTTP ' + response.status)
      const reader = response.body.getReader(),
        bytes = new Uint8Array(ref.size)
      let at = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        reset()
        bytes.set(value, at)
        at += value.length
        progress.set(ref.key, at / ref.size)
        display()
      }
      if (at !== ref.size) throw Error('文件长度错误')
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      if (!ref.key.startsWith(Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')))
        throw Error('文件校验失败')
      return bytes
    } catch (e) {
      controller.abort()
      if (attempt >= 2) throw e
      await pause(600 * (attempt + 1))
    } finally {
      clearTimeout(timer)
    }
  }
}
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))
const fetching = new Map<number, Promise<void>>()
function person(i: number): Promise<void> {
  if (data.people[i]) return Promise.resolve()
  let job = fetching.get(i)
  if (!job) {
    job = get(manifest.actors[i])
      .then(async (bytes) => {
        const pack = json(bytes)
        await loadTextures(pack.textures)
        data.people[i] = { ...pack.actor, walk: {} }
      })
      .finally(() => fetching.delete(i))
    fetching.set(i, job)
  }
  return job
}
function failure(e: unknown) {
  console.error('四方阵资源加载失败', e)
  error = '资源加载中断'
  display()
}
async function battle() {
  if (running || done) return
  running = true
  error = ''
  display()
  try {
    const jobs: Array<() => Promise<unknown>> = [
      () => get(manifest.battle),
      () => get(manifest.editions),
      ...manifest.actors.map((_, i) => () => person(i)),
      ...manifest.chunks.map((ref) => () => get(ref)),
    ]
    async function worker() {
      while (jobs.length) await jobs.shift()!()
    }
    await Promise.all(Array.from({ length: 5 }, worker))
    const pack = unpackBattle(
      json(await get(manifest.battle)),
      await Promise.all(manifest.chunks.map(get)),
    )
    await loadTextures(pack.textures)
    Object.assign(data.moves, pack.moves)
    data.people.forEach((p, i) => (p.walk = pack.walks[i]))
    data.editions = json(await get(manifest.editions))
    applyEdition()
    tasks.clear()
    done = true
  } catch (e) {
    failure(e)
  } finally {
    running = false
  }
  if (done) {
    const go = waiting
    cancel()
    go?.()
  }
}
function retry() {
  if (inMenu) void battle()
  else location.reload()
}
el('retry').onclick = retry
status.onclick = () => {
  if (error) retry()
  else {
    waiting = () => {}
    display()
  }
}
async function boot() {
  display()
  const [code, menu, stances, profile] = await Promise.all(initial.map(get))
  data = json(menu)
  Object.assign(data.moves, json(stances))
  const selected = json(profile)
  data.people = new Array(manifest.actors.length)
  data.people[actor] = { ...selected.actor, walk: {} }
  Object.assign(data.textures, selected.textures)
  ;(globalThis as any).meteorPage = {
    data,
    actor,
    fail(e: unknown) {
      error = '游戏初始化失败'
      display()
      el('amount').textContent = e instanceof Error ? e.message : '请重试'
    },
    start(textures: Textures, apply: Action) {
      applyEdition = apply
      loadTextures = textures
      inMenu = true
      void battle()
    },
    preview(i: number, run: Action) {
      void person(i).then(run).catch(failure)
    },
    wait(run: Action) {
      if (done) return false
      waiting = run
      display()
      return true
    },
  }
  const script = document.createElement('script')
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  script.src = url
  script.onload = () => URL.revokeObjectURL(url)
  script.onerror = () => {
    URL.revokeObjectURL(url)
    failure('脚本启动失败')
  }
  window.addEventListener('error', (e) => {
    if (!inMenu) {
      error = /WebGL/i.test(e.message) ? '无法启用 WebGL 2' : '游戏启动失败'
      display()
      el('amount').textContent = e.message
    }
  })
  setTimeout(() => {
    if (!inMenu && !error) {
      error = '游戏初始化超时'
      display()
    }
  }, 45000)
  document.body.append(script)
}
void boot().catch(failure)
