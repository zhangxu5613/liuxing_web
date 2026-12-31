import { data } from './assets'

export type TaskFile = {
  path: string
  size: number
  sha256: string
}

export type StoryNpc = {
  id: string
  name: string
  model: number
  weaponCode: number
  weapon2Code: number
  weaponRaw: number
  weapon2Raw: number
  weapon: number
  spare: number
  team: number
  think: number
  attack: number[]
  guard: number
  dodge: number
  jump: number
  aim: number
  spawn: number
  hp: number
}

export type StoryTaskRuntime = {
  map: string
  rule: number
  roundTime: number
  player: {
    spawn: number
    dir: number
    weaponCode: number
    spareCode: number
    weaponRaw: number
    spareRaw: number
    hp: number
  }
  onStart: string[]
  npcs: StoryNpc[]
  objective: { type: string; target: number; text: string }
  script: {
    source: string
    bytes: number
    triggers: number
    say: number
    pause: number
    behaviors: string[]
    conditions: string[]
    sourceScript: string
  }
  level: {
    waypoints: number[][]
    links: number[][]
    objects: { name: string; position: number[] }[]
    geometry: string
    collision: string
    visibility: string
  }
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
  story?: StoryTaskRuntime
}

export type TaskLoad = {
  task: StoryTask
  files: number
  bytes: number
  scene?: StoryScene
}

export type StoryScene = {
  vertices: number[][]
  uv: number[][]
  indices: number[]
  materials: { texture?: string; sequence?: string[]; start: number; count: number }[]
  resourceBase: string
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
  const cached = !!response
  if (!response) {
    response = await fetch(target, { cache: 'no-cache' })
    if (!response.ok) throw Error('任务资源 ' + file.path + ' HTTP ' + response.status)
  }
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== file.size) throw Error('任务资源长度错误 ' + file.path)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  if (hex(digest) !== file.sha256) throw Error('任务资源校验失败 ' + file.path)
  // Keep a browser cache copy, but do not retain the binary in the game heap.
  // Cached responses are hashed again so a partial or corrupt browser cache
  // can never silently become a playable task.
  if (store && !cached) await store.put(target, new Response(bytes))
  return {
    size: bytes.byteLength,
    bytes:
      file.path.endsWith('.gmb') || file.path.endsWith('.des') || file.path.endsWith('.ifl')
        ? bytes
        : undefined,
  }
}

function rotate(point: number[], q: number[]) {
  const [x, y, z] = point
  // Meteor's DES exporter writes quaternions as w, x, y, z.  Treating the
  // first value as x flips most props 180 degrees around X and makes a level
  // look like a set of floating slabs.
  const [qw, qx, qy, qz] = q
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [
    x + qw * tx + qy * tz - qz * ty,
    y + qw * ty + qz * tx - qx * tz,
    z + qw * tz + qx * ty - qy * tx,
  ]
}

function parseGmb(
  raw: ArrayBuffer,
  description?: ArrayBuffer,
  resourceBase = '',
  sequences: Map<string, string[]> = new Map(),
): StoryScene | undefined {
  const bytes = new Uint8Array(raw)
  const view = new DataView(raw)
  let at = 0
  const i32 = () => {
    const value = view.getInt32(at, true)
    at += 4
    return value
  }
  const f32 = () => {
    const value = view.getFloat32(at, true)
    at += 4
    return value
  }
  const text = () => {
    const length = i32()
    const value = new TextDecoder('latin1').decode(bytes.subarray(at, at + Math.max(0, length)))
    at += Math.max(0, length)
    return value
  }
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 10)) !== 'GMDL V1.00') return undefined
  at = 10
  const textures = i32()
  const textureNames = Array.from({ length: textures }, () => text().split(/[\\/]/).pop()!.toLowerCase())
  const materials = i32()
  const materialTextures: number[] = []
  for (let n = 0; n < materials; n++) {
    materialTextures.push(i32())
    text()
    at += 1
    text()
    at += 4
  }
  const objects = i32()
  i32()
  i32()
  i32()
  const transforms = description
    ? Array.from(
        new TextDecoder('latin1').decode(new Uint8Array(description)).matchAll(
          /Object\s+[^\r\n]+[\s\S]*?Position:\s*([^\r\n]+)[\s\S]*?Quaternion:\s*([^\r\n]+)/g,
        ),
        (match) => ({
          position: match[1].trim().split(/\s+/).map(Number).slice(0, 3),
          quaternion: match[2].trim().split(/\s+/).map(Number).slice(0, 4),
        }),
      )
    : []
  const allVertices: number[][] = []
  const allUv: number[][] = []
  const grouped = new Map<number, number[]>()
  for (let object = 0; object < objects; object++) {
    text()
    const vertexCount = i32()
    const faceCount = i32()
    const vertices: number[][] = []
    const uv: number[][] = []
    for (let n = 0; n < vertexCount; n++) {
      vertices.push([f32(), f32(), f32()])
      f32(); f32(); f32()
      at += 4
      uv.push([f32(), f32()])
    }
    const faces: { material: number; indices: number[] }[] = []
    for (let n = 0; n < faceCount; n++) {
      const material = i32()
      faces.push({ material, indices: [i32(), i32(), i32()] })
      at += 12
    }
    const transform = transforms[object]
    const offset = allVertices.length
    for (const point of vertices) {
      const position = transform ? rotate(point, transform.quaternion) : point
      allVertices.push(
        transform ? position.map((value, axis) => value + transform.position[axis]) : position,
      )
    }
    allUv.push(...uv)
    for (const face of faces) {
      const target = grouped.get(face.material) || []
      target.push(...face.indices.map((index) => index + offset))
      grouped.set(face.material, target)
    }
  }
  const allIndices: number[] = []
  const groupedMaterials: { texture?: string; sequence?: string[]; start: number; count: number }[] = []
  for (const [material, indices] of grouped) {
    const start = allIndices.length
    allIndices.push(...indices)
    // The original converter uses Python's negative indexing for material
    // -1, which is the final material slot in several scene GMBs.
    const materialSlot = material < 0 ? materialTextures.length + material : material
    const textureIndex = materialTextures[materialSlot]
    const texture = textureNames[textureIndex]
    const sequence = texture ? sequences.get(texture) : undefined
    groupedMaterials.push({
      texture: sequence?.[0] || texture,
      sequence,
      start,
      count: indices.length,
    })
  }
  return allVertices.length
    ? { vertices: allVertices, uv: allUv, indices: allIndices, materials: groupedMaterials, resourceBase }
    : undefined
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
    let gmb: ArrayBuffer | undefined
    let description: ArrayBuffer | undefined
    const sequences = new Map<string, string[]>()
    for (const file of task.files) {
      const result = await readFile(task, file, store)
      loaded += result.size
      if (result.bytes && file.path.endsWith('.gmb')) gmb = result.bytes
      if (result.bytes && file.path.endsWith('.des')) description = result.bytes
      if (result.bytes && file.path.endsWith('.ifl')) {
        const name = file.path.split('/').pop()!.toLowerCase()
        const frames = new TextDecoder('latin1')
          .decode(new Uint8Array(result.bytes))
          .split(/\r?\n/)
          .map((line) => line.trim().toLowerCase())
          .filter(Boolean)
        sequences.set(name, frames)
      }
      progress?.(loaded, task.bytes)
    }
    const scene = gmb ? parseGmb(gmb, description, task.resourceBase, sequences) : undefined
    return { task, files: task.files.length, bytes: task.bytes, scene }
  })().catch((error) => {
    jobs.delete(id)
    throw error
  })
  jobs.set(id, job)
  return job
}

