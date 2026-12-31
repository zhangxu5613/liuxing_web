import { CostumeMotion } from './costume'
import { refineSkin, curvedSkin } from './refine'
import * as T from 'three'
const headless = typeof document === 'undefined'
export const page = (globalThis as any).meteorPage
export const data = headless
  ? (globalThis as any).testAssets
  : (page?.data ?? JSON.parse(document.querySelector('#data')!.textContent!))
export const V = T.Vector3
T.Object3D.DEFAULT_UP.set(0, 0, 1)
export const tex: Record<string, T.Texture> = {}
const loader = new T.TextureLoader()
const loading = new Map<string, Promise<T.Texture>>()
export const loadTextures = (bank: Record<string, string>) =>
  Promise.all(
    Object.entries(bank).map(async ([name, url]) => {
      // The two costumes may be requested by different download workers.
      // Keep just one copy of their shared atlas on the GPU.
      if (tex[name]) return
      let pending = loading.get(name)
      if (!pending) {
        pending = loader.loadAsync(String(url)).finally(() => loading.delete(name))
        loading.set(name, pending)
      }
      const t = await pending
      if (name.startsWith('nezha') && name.endsWith('.webp')) t.flipY = false
      t.colorSpace = T.SRGBColorSpace
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 8
      tex[name] = t
    }),
  )
export const ready = loadTextures(headless ? {} : data.textures)
// The POS source field selects a character's own AMB or the shared clip.
export function clipFor(actor: number, id: number) {
  return data.people[actor].walk[id] ?? data.moves[id]
}
for (const clip of [
  ...Object.values<any>(data.moves),
  ...data.people.flatMap((person) => Object.values(person.walk)),
]) {
  if (clip.frames) decodeClip(clip)
}
function decodeClip(clip) {
  const buf = Uint8Array.from(atob(clip.frames), (c) => c.charCodeAt(0))
  clip.frames = new Float32Array(buf.buffer)
  if (clip.left)
    clip.left = new Float32Array(Uint8Array.from(atob(clip.left), (c) => c.charCodeAt(0)).buffer)
}
export type Edition = '9.07' | '1.07'
export let edition: Edition
export let protocol: string
const profiles = new Map<Edition, typeof data.moves>()
let original: typeof data.moves
function extendTrack(track: Float32Array, [prefix, suffix]: string[]) {
  const start = atob(prefix),
    end = atob(suffix)
  const bytes = new Uint8Array(start.length + track.byteLength + end.length)
  bytes.set(Uint8Array.from(start, (c) => c.charCodeAt(0)))
  bytes.set(new Uint8Array(track.buffer, track.byteOffset, track.byteLength), start.length)
  bytes.set(
    Uint8Array.from(end, (c) => c.charCodeAt(0)),
    start.length + track.byteLength,
  )
  return new Float32Array(bytes.buffer)
}
// Build each profile from the unmodified tracks, even when the first game
// starts in 1.07. The hosted menu can change selection while loading.
export function selectEdition(next: Edition) {
  edition = next
  protocol = next === '9.07' ? '907-duel-39' : '107-duel-33'
  if (!data.editions) return
  if (!original) {
    original = data.moves
    for (const [pose, raw] of Object.entries<any>(data.editions.switches ?? {})) {
      original[pose] = { ...raw }
      decodeClip(original[pose])
    }
    for (const [actor, raw] of Object.entries<any>(data.editions.feign ?? {})) {
      const clip = { ...raw }
      decodeClip(clip)
      if (actor === '0') original[117] = clip
      else data.people[actor].walk[117] = clip
    }
    // Personal POS 35 can reuse the last part of the face-down recovery.
    data.editions.feignRise?.forEach(([, start, end], actor) => {
      if (start === original[35].start) return
      const clip = original[119]
      const offset = start - clip.start
      data.people[actor].walk[35] = {
        ...clip,
        start,
        end,
        speed: 1,
        frames: clip.frames.subarray(offset * 140),
        left: clip.left.subarray(offset * 14),
      }
    })
  }
  const profile = data.editions[next]
  if (!profiles.has(next)) {
    const moves = { ...original }
    for (const [id, patch] of Object.entries<any>(profile.moves)) {
      const { extend, ...fields } = patch
      const clip = { ...original[id], ...fields }
      if (extend) {
        clip.frames = extendTrack(clip.frames, extend.frames)
        clip.left = extendTrack(clip.left, extend.left)
      }
      moves[id] = clip
    }
    profiles.set(next, moves)
  }
  data.moves = profiles.get(next)
  data.blendEnds = profile.blendEnds
  data.fx.spearImpacts = data.editions.impacts
}
selectEdition((globalThis as any).testEdition === '1.07' ? '1.07' : '9.07')
export const stances = [6, 7, 8, 4, 5, 9, 401, 400, 404]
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
  ...(
    [
      ['双刺', 8, 14, 36, [230, 231, 232], 243, 240, 226, 244, ['十字鞭', '玉女穿梭', '合太极']],
      ['匕首', 1, 16, 35, [248, 249], 253, 250, 245, 259, ['曹沫举鼎', '夜叉', '阎罗']],
      ['重锤', 4, 28, 46, [315], 320, 319, 338, 325, ['墨云鹤游空', '下山虎', '俯爆压头灯']],
      ['乾坤刀', 9, 23, 43, [432, 433, 434], 438, 430, 458, 451, ['邪蛇', '持枪式', '死斗']],
      ['指虎', 10, 4, 30, [407, 408, 409], 418, 415, 405, 421, ['虎王崩击', '奔虎箭疾', '虎王虐袭杀']],
      ['忍刀', 11, 20, 42, [461, 462], 464, 463, 478, 473, ['忍横斩', '忍跃斩', '忍暴怒爆弹']],
    ] as [string, number, number, number, number[], number, number, number, number, string[]][]
  ).map(([name, id, reach, range, light, heavy, thrust, air, ult, names], i) => ({
    name,
    id,
    reach,
    range,
    light,
    heavy,
    thrust,
    air,
    ult,
    names,
    stats: data.weapons[i + 3].stats,
    guard: data.rules.guards[i + 3],
  })),
]
export const defaultSpare = (weapon: number) => weapon === 4 ? 2 : 4
export function nextWeapon(current: number, other: number) {
  const next = (current + 1) % weapons.length
  return next === other ? (next + 1) % weapons.length : next
}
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
      emissiveIntensity: ground ? 0.07 : skin ? 0.23 : 0.48,
    })
    if (skin) mat.onBeforeCompile = curvedSkin
    g.addGroup(idx.length, ii.length, materials.length)
    materials.push(mat)
    idx.push(...ii)
  }
  g.setIndex(idx)
  g.computeVertexNormals()
  if (skin) refineSkin(g)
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
// The extra costume is already a high-resolution mesh. It shares the
// gameplay skeleton and never participates in hit detection.
const hiddenSkin = new T.MeshBasicMaterial({ visible: false })
type CostumeSkin = [T.BufferGeometry, T.MeshStandardMaterial | T.MeshStandardMaterial[]]
const costumes = new WeakMap<object, CostumeSkin>()
// White uses a retained head and a separately skinned dress. Refit the
// face and hair around the head joint once, before computing normals.
// The first draw group also contains ribbons and the spring-driven
// flower. Keep those at their original bind positions and height.
function fitWhiteHead(g: T.BufferGeometry, pack, pivot: T.Vector3) {
  const { position, skinIndex } = g.attributes
  const seen = new Uint8Array(position.count)
  const point = new T.Vector3()
  for (let k = 0; k < pack.groups[0]; k++) {
    const vertex = g.index!.getX(k)
    if (seen[vertex] || skinIndex.getX(vertex) !== 13) continue
    seen[vertex] = 1
    point.fromBufferAttribute(position, vertex).sub(pivot)
    // Keep the lower ends of the braids clear of the shoulder blades.
    const falloff = T.MathUtils.smoothstep(point.z, -7, -1)
    point.multiplyScalar(1 + 0.21 * falloff).add(pivot)
    position.setXYZ(vertex, point.x, point.y, point.z)
  }
}
function costumeSkin(pack, head: T.Bone) {
  const cached = costumes.get(pack)
  if (cached) return cached
  const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
  const g = new T.BufferGeometry()
  g.setIndex(new T.BufferAttribute(new Uint32Array(bytes(pack.index).buffer), 1))
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(bytes(pack.position).buffer), 3))
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(bytes(pack.uv).buffer), 2))
  g.setAttribute('skinIndex', new T.BufferAttribute(bytes(pack.bones), 4))
  g.setAttribute('skinWeight', new T.BufferAttribute(bytes(pack.weights), 4, true))
  if (pack.neck && pack.groups) fitWhiteHead(g, pack, head.getWorldPosition(new T.Vector3()))
  // The source costume contains a separate four-point head ornament on
  // spring joint 161. Keep the hair and ribbons, but omit only triangles
  // that are weighted to that joint. Rebuild material ranges after filtering
  // so the remaining costume groups retain their original materials.
  let groupCounts: number[] | undefined
  const hiddenBones: number[] = pack.hiddenBones?.length
    ? pack.hiddenBones
    // The Nezha packs generated before the metadata field was added still
    // expose the source spring id. Its skin slot is the 61st costume joint.
    : pack.springs?.some((joint: number[]) => joint[0] === 161) ? [61] : []
  if (hiddenBones.length && g.index) {
    // The ornament is part of the costume pack rather than the body. Mark
    // the filtered mesh so its remaining clothing can keep the same visible
    // boot-to-head height after the ornament is removed.
    g.userData.removeHeadOrnament = true
    g.userData.whiteCostume = !!pack.neck
    const blocked = new Uint8Array(g.attributes.position.count)
    const skinIndex = g.attributes.skinIndex
    for (let vertex = 0; vertex < blocked.length; vertex++) {
      for (let slot = 0; slot < 4; slot++) {
        if (hiddenBones.includes(skinIndex.getComponent(vertex, slot) as number)) {
          blocked[vertex] = 1
          break
        }
      }
    }
    const source = Array.from(g.index.array as ArrayLike<number>)
    const keep: number[] = []
    const ranges = pack.groups ? pack.groups : [source.length]
    groupCounts = []
    let start = 0
    for (const count of ranges) {
      const end = start + count
      const before = keep.length
      for (let at = start; at + 2 < end; at += 3) {
        const a = source[at], b = source[at + 1], c = source[at + 2]
        if (!blocked[a] && !blocked[b] && !blocked[c]) keep.push(a, b, c)
      }
      groupCounts.push(keep.length - before)
      start = end
    }
    g.setIndex(keep)
  }
  g.computeVertexNormals()
  const cloth = (name: string) => new T.MeshStandardMaterial({
    map: tex[name] ?? null, side: T.DoubleSide, roughness: 0.78, alphaTest: 0.45,
  })
  const materials = [cloth('nezha.webp')]
  if (pack.groups) {
    // The retained face has baked shading. Fade the same shadow under
    // the jaw on the untextured neck, in bind space so it turns with it.
    if (pack.neck) {
      const [start, width, rings] = pack.neck
      const shade = new Uint8Array(g.attributes.position.count * 3).fill(255)
      for (let i = 0; i < rings; i++) {
        const t = T.MathUtils.smoothstep(i / (rings - 1), 0.29, 0.68)
        shade.fill(Math.round(255 - 118 * t), (start + i * width) * 3, (start + (i + 1) * width) * 3)
      }
      g.setAttribute('color', new T.BufferAttribute(shade, 3, true))
    }
    materials.push(
      new T.MeshStandardMaterial({
        color: 0xe5bbb0, vertexColors: !!pack.neck, roughness: 0.8, side: T.DoubleSide,
      }),
      cloth('nezha-satin.webp'), cloth('nezha-trim.webp'),
    )
    let start = 0
    pack.groups.forEach((count: number, id: number) => {
      const kept = groupCounts?.[id] ?? count
      if (kept) g.addGroup(start, kept, id)
      start += kept
    })
  }
  g.userData.loose = Array.from(bytes(pack.loose))
  for (const material of materials) material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float hemLift;\n' + shader.vertexShader.replace(
      '#include <skinning_vertex>', `
        #include <skinning_vertex>
        transformed += vec3(modelMatrix[0].z, modelMatrix[1].z, modelMatrix[2].z) * hemLift;
      `,
    )
  }
  const result: CostumeSkin = [g, pack.groups ? materials : materials[0]]
  costumes.set(pack, result)
  return result
}
export class Rig {
  costume?: T.SkinnedMesh
  motion?: CostumeMotion
  group = new T.Group()
  bones: T.Bone[] = []
  mesh: T.SkinnedMesh
  leftSocket = new T.Group()
  leftBlade = new T.Group()
  leftTip = new T.Group()
  form = 0
  socket = new T.Group()
  blade = new T.Group()
  tip = new T.Group()
  // Boot vertices are weighted to either foot or toe. Measure their skinned
  // local height so a tucked foot never counts as lifting both feet.
  private soles: number[] = []
  // The imported bind pose carries a small roll on the head joint. Keep a
  // menu-only upright version so the cover portrait faces forward while
  // combat animations retain the original joint track.
  private menuHead = new T.Quaternion()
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
    if (m.rest && typeof m.rest.frames === 'string') decodeClip(m.rest)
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
    const headEuler = new T.Euler().setFromQuaternion(this.bones[13].quaternion, 'XYZ')
    headEuler.z = 0
    this.menuHead.setFromEuler(headEuler)
    if (m.costume) {
      this.mesh.material = hiddenSkin
      const [source, material] = costumeSkin(m.costume, this.bones[13])
      // Two players may wear this skin at different elevations.
      const skin = source.clone()
      skin.setAttribute('hemLift', new T.BufferAttribute(new Float32Array(skin.attributes.position.count), 1)
        .setUsage(T.DynamicDrawUsage))
      this.costume = new T.SkinnedMesh(skin, material)
      this.costume.frustumCulled = false
      if (m.costume.springs)
        this.motion = new CostumeMotion(this.bones, m.costume.springs, skin, m.costume.panel)
      this.costume.bind(this.motion?.skeleton ?? this.mesh.skeleton, this.mesh.bindMatrix)
      this.mesh.add(this.costume)
    }
    this.bones[17].add(this.leftSocket)
    this.leftSocket.add(this.leftBlade)
    this.bones[25].add(this.socket)
    this.socket.add(this.blade)
    this.equip(0)
  }
  get idle() {
    // Empty hands use the fist stance, with no weapon mesh or attack.
    return stances[this.weapon < 0 ? 7 : this.weapon] + this.form
  }
  get model() {
    const m = data.weapons[this.weapon]
    return this.weapon === 6 ? (this.form === 0 ? m.forms[1] : this.form === 1 ? m.forms[0] : m) : m
  }
  equip(i, form = 0) {
    this.weapon = i
    this.form = form
    const show = (blade: T.Group, tip: T.Group, model: any) => {
      blade.clear()
      if (!model) return
      const [g, m] = geometry(model)
      const mesh = new T.Mesh(g, m)
      mesh.castShadow = true
      blade.add(mesh, tip)
      const { lo, hi } = model.box
      tip.position.set(
        i === 1 ? 3.676 : 0,
        i === 1 ? -31.95 : i < 3 ? -weapons[i].reach : Math.abs(hi[1]) > Math.abs(lo[1]) ? hi[1] : lo[1],
        0,
      )
    }
    show(this.blade, this.tip, this.model)
    show(this.leftBlade, this.leftTip, this.model?.left)
    // The unsheathed pair belongs to personal pose 0 only. Keep the
    // attack model and its sweep geometry distinct from the resting grip.
    if (i === 6 && form === 0 && data.people[this.id].rest) {
      const pair = data.weapons[i]
      for (const [group, part] of [[this.blade, pair], [this.leftBlade, pair.left]]) {
        const [g, m] = geometry(part)
        group.add(new T.Mesh(g, m))
      }
      this.blade.children[2].visible = this.leftBlade.children[0].visible = false
    }
  }
  // Store the displayed pose once, including the two animated weapon transforms.
  // Restoring this snapshot keeps the blend independent of previous render samples.
  capturePose() {
    const nodes = [...this.bones, this.socket, this.blade, this.leftSocket, this.leftBlade]
    // One allocation per pose instead of 68 small Vector/Quaternion
    // objects on every predicted or replayed frame. Keep double precision.
    const transforms = new Float64Array(nodes.length * 7)
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].position.toArray(transforms, 7 * i)
      nodes[i].quaternion.toArray(transforms, 7 * i + 3)
    }
    return () => {
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].position.fromArray(transforms, 7 * i)
        nodes[i].quaternion.fromArray(transforms, 7 * i + 3)
      }
    }
  }
  pose(id: number, frame: number, dt: number, instant = false, weight?: number) {
    this.revision++
    const rest = this.weapon === 6 && this.form === 0 && id === 401 && data.people[this.id].rest
    if (this.weapon === 6 && !this.form && this.blade.children.length > 2) {
      this.blade.children[0].visible = !rest
      this.blade.children[2].visible = this.leftBlade.children[0].visible = !!rest
    }
    const clip = rest || clipFor(this.id, id),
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
    if (clip.left && (rest || this.model?.left)) {
      const l = clip.left,
        A = k * 14,
        B = Math.min(k + 1, clip.end - clip.start) * 14
      const left = (node: T.Group, j: number) => {
        node.position.lerp(p.fromArray(l, A + j).lerp(v.fromArray(l, B + j), h), b)
        node.quaternion.slerp(rotation(q, l, A + j + 3).slerp(rotation(r, l, B + j + 3), h), b)
      }
      left(this.leftSocket, 0)
      left(this.leftBlade, 7)
    }
    this.group.updateMatrixWorld(true)
  }
  uprightHead() {
    this.bones[13].quaternion.copy(this.menuHead)
    this.group.updateMatrixWorld(true)
  }
  dispose() {
    this.group.removeFromParent()
    this.motion?.skeleton.dispose()
    this.costume?.geometry.dispose()
    this.mesh.skeleton.dispose()
  }
}
