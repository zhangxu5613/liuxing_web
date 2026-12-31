import { data } from './assets'

export type TaskFile = {
  path: string
  size: number
  sha256: string
}

export type StoryTask = {
  id: string
  level: number
  title: string
  version: string
  source: string
  resourceBase: string
  files: TaskFile[]
  bytes: number
  lighting?: string | null
  status: string
}

export type TaskLoad = {
  task: StoryTask
  files: number
  bytes: number
}

const catalog = ((data as any).tasks?.tasks || []) as StoryTask[]
const jobs = new Map<string, Promise<TaskLoad>>()

export function storyTasks() {
  return catalog
}

function url(task: StoryTask, path: string) {
  const base = task.resourceBase || '/liuxing/tasks/' + task.id + '/'
  return base + path.split('/').map(encodeURIComponent).join('/')
}

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
}

async function readFile(task: StoryTask, file: TaskFile, store: Cache | undefined) {
  const target = url(task, file.path)
  let response = store && (await store.match(target))
  if (!response) {
    response = await fetch(target, { cache: 'no-cache' })
    if (!response.ok) throw Error('任务资源 ' + file.path + ' HTTP ' + response.status)
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== file.size) throw Error('任务资源长度错误 ' + file.path)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    if (hex(digest) !== file.sha256) throw Error('任务资源校验失败 ' + file.path)
    // Keep a browser cache copy, but do not retain the binary in the game
    // heap. The current renderer consumes the parsed task index and can
    // release the download immediately.
    if (store) await store.put(target, new Response(bytes))
    return bytes.byteLength
  }
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length !== file.size)
    throw Error('缓存任务资源长度错误 ' + file.path)
  return file.size
}

export function loadStoryTask(id: string, progress?: (loaded: number, total: number) => void) {
  const task = catalog.find((item) => item.id === id)
  if (!task) return Promise.reject(Error('没有找到单机任务 ' + id))
  const previous = jobs.get(id)
  if (previous) return previous
  const job = (async () => {
    const store = typeof caches === 'undefined' ? undefined : await caches.open('meteor-story-9.07-v1')
    let loaded = 0
    progress?.(0, task.bytes)
    for (const file of task.files) {
      loaded += await readFile(task, file, store)
      progress?.(loaded, task.bytes)
    }
    return { task, files: task.files.length, bytes: task.bytes }
  })().catch((error) => {
    jobs.delete(id)
    throw error
  })
  jobs.set(id, job)
  return job
}

