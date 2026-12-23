import * as T from 'three'
const headless = typeof document === 'undefined'
export const data = headless
  ? (globalThis as any).testAssets
  : JSON.parse(document.querySelector('#data')!.textContent!)
export const V = T.Vector3
T.Object3D.DEFAULT_UP.set(0, 0, 1)
export const tex: Record<string, T.Texture> = {}
const loader = new T.TextureLoader()
export const ready = Promise.all(
  Object.entries(headless ? {} : data.textures).map(async ([name, url]) => {
    const t = await loader.loadAsync(String(url))
    t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 8
    tex[name] = t
  }),
)
// The POS source field selects a character's own AMB or the shared clip.
export function clipFor(actor: number, id: number) {
  return data.people[actor].walk[id] ?? data.moves[id]
}
for (const clip of [
  ...Object.values<any>(data.moves),
  ...data.people.flatMap((person) => Object.values(person.walk)),
]) {
  const buf = Uint8Array.from(atob(clip.frames), (c) => c.charCodeAt(0))
  clip.frames = new Float32Array(buf.buffer)
}
export const weapons = [
  {
    name: '长剑',
    id: 0,
    reach: 20,
    range: 44,
    light: [262, 263, 264],
    heavy: 266,
    thrust: 275,
    air: 260,
    ult: 368,
    names: ['追击', '冲刺', '凤凰羽'],
    stats: data.weapons[0].stats,
    guard: data.rules.guards[0],
  },
  {
    name: '长枪',
    id: 7,
    reach: 32,
    range: 55,
    light: [279, 280, 281],
    heavy: 284,
    thrust: 285,
    air: 282,
    ult: 293,
    names: ['下压', '上挑', '万圣龙王破'],
    stats: data.weapons[1].stats,
    guard: data.rules.guards[1],
  },
  {
    name: '大刀',
    id: 5,
    reach: 23,
    range: 45,
    light: [295, 296, 297],
    heavy: 303,
    thrust: 300,
    air: 298,
    ult: 310,
    names: ['前劈', '冲锋', '腥风'],
    stats: data.weapons[2].stats,
    guard: data.rules.guards[2],
  },
]
const cache = new Map()
export function geometry(m, skin = false, ground = false) {
  if (cache.has(m)) return cache.get(m)
  const g = new T.BufferGeometry(),
    materials = [],
    idx = []
  const attr = (name, start, size, ArrayType = T.Float32BufferAttribute) =>
    g.setAttribute(
      name,
      new ArrayType(
        m.v.flatMap((v) => v.slice(start, start + size)),
        size,
      ),
    )
  attr('position', 0, 3)
  attr('uv', 3, 2)
  if (skin) {
    attr('skinIndex', 5, 4, T.Uint16BufferAttribute)
    attr('skinWeight', 9, 4)
  }
  for (const [name, ii] of Object.entries<number[]>(m.groups)) {
    const map = tex[name] || null
    const mat = new T.MeshStandardMaterial({
      map,
      side: T.DoubleSide,
      roughness: skin ? 0.82 : ground ? 0.68 : 0.35,
      metalness: !skin && !ground ? 0.27 : 0,
      color: !map ? 0x435661 : ground ? 0xa2b6c7 : 0xffffff,
      emissive: map ? 0xffffff : 0,
      emissiveMap: map,
      emissiveIntensity: ground ? 0.07 : skin ? 0.36 : 0.48,
    })
    g.addGroup(idx.length, ii.length, materials.length)
    materials.push(mat)
    idx.push(...ii)
  }
  g.setIndex(idx)
  g.computeVertexNormals()
  cache.set(m, [g, materials])
  return [g, materials]
}
export function flat(size: number, color: string, add = false) {
  if (headless)
    return new T.Mesh(new T.PlaneGeometry(), new T.MeshBasicMaterial({ map: new T.Texture() }))
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!,
    grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 64)
  grad.addColorStop(0, color)
  grad.addColorStop(1, 'transparent')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  return new T.Mesh(
    new T.PlaneGeometry(size, size),
    new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      blending: add ? T.AdditiveBlending : T.NormalBlending,
    }),
  )
}
const q = new T.Quaternion(),
  r = q.clone(),
  p = new V(),
  v = p.clone()
function rotation(target, f, i) {
  return target.set(f[i + 1], f[i + 2], f[i + 3], f[i]).normalize()
}
export class Rig {
  group = new T.Group()
  bones: T.Bone[] = []
  mesh: T.SkinnedMesh
  socket = new T.Group()
  blade = new T.Group()
  tip = new T.Group()
  // Boot vertices are weighted to either foot or toe. Measure their skinned
  // local height so a tucked foot never counts as lifting both feet.
  private soles: number[] = []
  get soleHeight() {
    let z = Infinity
    for (const i of this.soles) z = Math.min(z, this.mesh.getVertexPosition(i, p).z)
    return Number.isFinite(z) ? Math.max(0, z) : 0
  }
  weapon = 0
  revision = 0
  last = -1
  blend = 1
  constructor(public id: number) {
    const m = data.people[id]
    const [geometry0, materials] = geometry(m, true)
    this.mesh = new T.SkinnedMesh(geometry0, materials)
    for (let i = 0; i < m.v.length; i++) if ([5, 6, 9, 10].includes(m.v[i][5])) this.soles.push(i)
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.group.add(this.mesh)
    for (const [name, parent, t] of m.b.slice(0, 30)) {
      const b = new T.Bone()
      b.name = name
      b.position.fromArray(t)
      rotation(b.quaternion, t, 3)
      ;(this.bones[parent] || this.mesh).add(b)
      this.bones.push(b)
    }
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new T.Skeleton(this.bones))
    this.bones[25].add(this.socket)
    this.socket.add(this.blade)
    this.equip(0)
  }
  equip(i) {
    this.weapon = i
    this.blade.clear()
    const [g, m] = geometry(data.weapons[i])
    const mesh = new T.Mesh(g, m)
    mesh.castShadow = true
    this.blade.add(mesh, this.tip)
    this.tip.position.set(i === 1 ? 3.676 : 0, i === 1 ? -31.95 : -weapons[i].reach, 0)
  }
  // Store the displayed pose once, including the two animated weapon transforms.
  // Restoring this snapshot keeps the blend independent of previous render samples.
  capturePose() {
    const rotations = [...this.bones, this.socket, this.blade].map((node) => node.quaternion.clone())
    const root = this.bones[0].position.clone()
    const socket = this.socket.position.clone()
    const blade = this.blade.position.clone()
    return () => {
      this.bones[0].position.copy(root)
      this.socket.position.copy(socket)
      this.blade.position.copy(blade)
      this.bones.forEach((node, i) => node.quaternion.copy(rotations[i]))
      this.socket.quaternion.copy(rotations[this.bones.length])
      this.blade.quaternion.copy(rotations[this.bones.length + 1])
    }
  }
  pose(id: number, frame: number, dt: number, instant = false, weight?: number) {
    this.revision++
    const clip = clipFor(this.id, id),
      a = clip.frames,
      t = Math.min(clip.end - clip.start, Math.max(0, frame))
    const k = Math.floor(t),
      u = k * 140,
      w = Math.min(k + 1, clip.end - clip.start) * 140,
      h = t - k
    if (this.last !== id) {
      this.blend = this.last < 0 ? 1 : 0
      this.last = id
    }
    this.blend = instant ? 1 : Math.min(1, this.blend + dt * 13)
    const b = weight ?? this.blend
    const move = (node, j) => node.position.lerp(p.fromArray(a, u + j).lerp(v.fromArray(a, w + j), h), b)
    const turn = (node, j) =>
      node.quaternion.slerp(rotation(q, a, u + j).slerp(rotation(r, a, w + j), h), b)
    move(this.bones[0], 0)
    for (let i = 0; i < 30; i++) turn(this.bones[i], 3 + i * 4)
    move(this.socket, 123)
    turn(this.socket, 126)
    move(this.blade, 130)
    turn(this.blade, 133)
    this.group.updateMatrixWorld(true)
  }
  dispose() {
    this.group.removeFromParent()
    this.mesh.skeleton.dispose()
  }
}
