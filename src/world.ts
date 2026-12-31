import * as T from 'three'
import { data, V, geometry, flat } from './assets'
const tau = Math.PI * 2
let seed = 31289
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
function landscape() {
  const canvas = document.createElement('canvas')
  const W = (canvas.width = 8192),
    H = (canvas.height = 2048)
  const c = canvas.getContext('2d')!
  function gradient(y, z, colors) {
    let g = c.createLinearGradient(0, y, 0, z)
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
    return g
  }
  function halo(x, y, r, col) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, col)
    g.addColorStop(1, 'transparent')
    c.fillStyle = g
    c.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  function path(points, fill) {
    c.fillStyle = fill
    c.beginPath()
    for (const [x, y] of points) c.lineTo(x, y)
    c.closePath()
    c.fill()
  }
  function tower(x, y, h, color) {
    c.save()
    c.translate(x, y)
    c.scale(h / 220, h / 220)
    c.fillStyle = color
    c.fillRect(-15, -180, 30, 200)
    for (let i = 0; i < 6; i++) {
      const w = 62 - i * 6,
        b = -10 - i * 30
      c.fillStyle = color
      c.fillRect(-w * 0.55, b - 14, w * 1.1, 31)
      for (let j = -2; j <= 2; j++) {
        c.fillStyle = rand() < 0.52 ? '#ffbc6ca1' : '#f8ae5228'
        c.fillRect(j * w * 0.19, b + 6, 3, 6)
      }
      c.fillStyle = color
      c.beginPath()
      c.moveTo(-w, b - 10)
      c.quadraticCurveTo(-w * 0.9, b + 6, 0, b - (i === 5 ? 44 : 24))
      c.quadraticCurveTo(w * 0.85, b + 5, w, b - 10)
      c.lineTo(w * 0.85, b + 3)
      c.lineTo(-w * 0.85, b + 3)
      c.fill()
    }
    path(
      [
        [-2, -194],
        [0, -223],
        [2, -194],
      ],
      color,
    )
    c.restore()
  }
  function pine(x, y, h, color) {
    c.fillStyle = color
    c.fillRect(x - h * 0.02, y - h, h * 0.04, h * 1.12)
    for (let i = 1; i < 9; i++) {
      const d = (h * i) / 12,
        w = d * (0.2 + rand() * 0.29),
        b = y - h + d
      path(
        [
          [x - w, b],
          [x - w * 0.38, b - d * 0.16],
          [x, b - d * 0.63],
          [x + w * 0.46, b - d * 0.15],
          [x + w, b + d * 0.04],
          [x, b - d * 0.07],
        ],
        color,
      )
    }
  }
  c.fillStyle = gradient(50, 1160, ['#040c19', '#0e2539', '#295269', '#75a3ac', '#f4cfaa'])
  c.fillRect(0, 0, W, H)
  for (let i = 0; i < 3600; i++) {
    c.fillStyle = 'rgba(225,251,255,' + rand() * 0.7 + ')'
    c.fillRect(rand() * W, rand() * 890, 1.5, 1.5)
  }
  const mx = W / 2 + 382,
    my = 771,
    mr = 127
  halo(mx, my, 650, '#a9efefa0')
  halo(mx, my, 246, '#fff9dceb')
  c.save()
  c.beginPath()
  c.arc(mx, my, mr, 0, tau)
  c.clip()
  c.fillStyle = gradient(my - mr, my + mr, ['#ffffed', '#fff6d9', '#f6dcb7'])
  c.fillRect(mx - mr, my - mr, 2 * mr, 2 * mr)
  for (let i = 0; i < 1250; i++)
    halo(mx + rand() * 260 - 130, my + rand() * 260 - 130, rand() * 24, '#7a959213')
  c.restore()
  for (let j = 0; j < 1450; j++) {
    const x = rand() * W,
      y = 620 + rand() * 510
    c.save()
    c.translate(x, y)
    c.scale(1, 0.018 + rand() * 0.065)
    halo(0, 0, 40 + rand() * 460, rand() > 0.4 ? '#eff3e919' : '#2a556012')
    c.restore()
  }
  // Periodic layered ridges, ragged silhouettes and receding mist.
  for (let i = 0; i < 5; i++) {
    const col = ['#65939c', '#457686', '#2c596c', '#173c51', '#0d283b'][i],
      y0 = 955 + i * 67
    const waves = Array.from({ length: 11 }, (_, k) => [
      Math.round(9 * 1.63 ** k),
      rand() * tau,
      108 * 0.69 ** k,
    ])
    let ridge = []
    for (let x = 0; x <= W; x += 2) {
      const dy = waves.reduce((v, [n, off, h]) => v + h * Math.sin((n * tau * x) / W + off), 0)
      const y =
        y0 + (dy + Math.sin((x * tau * 7) / W) * 100) * (1 - 0.83 * Math.exp(-(((x - mx) / 392) ** 2)))
      ridge.push([x, y])
    }
    if (i === 2 || i === 4) {
      for (const x of i === 2
        ? [270, 1510, 2850, 3790, 4760, 6020, 7550]
        : [810, 2100, 3480, 5040, 6750]) {
        const y = ridge[x / 2][1]
        tower(x, y + 12, i === 2 ? 182 : 305, col)
        for (let j = -3; j < 4; j++)
          if (j) tower(x + j * 62, ridge[x / 2 + j * 31][1] + 14, 50 + rand() * 68, col)
      }
    }
    if (i >= 2)
      for (let j = 0; j < 1500; j++) {
        const [x, y] = ridge[Math.floor(rand() * ridge.length)]
        pine(x, y + 3, (5 + rand() * rand() * 18) * (i - 1), col)
      }
    path([...ridge, [W, H], [0, H]], gradient(y0 - 50, y0 + 260, [col, i === 4 ? '#07141d' : '#94b6bb']))
    for (let j = 0; j < 215; j++) {
      c.save()
      c.translate(rand() * W, y0 + 50 + rand() * 180)
      c.scale(1, 0.04 + rand() * 0.18)
      halo(0, 0, 120 + rand() * 550, i === 4 ? '#4296a22a' : '#f0f6f539')
      c.restore()
    }
  }
  for (let i = 0; i < 19; i++) {
    const x = 4100 + rand() * 260,
      y = 785 + rand() * 121,
      h = 4 + rand() * 10
    path(
      [
        [x - h, y - h * 0.4],
        [x, y],
        [x + h, y - h * 0.58],
        [x + h * 0.35, y],
        [x, y + h * 0.25],
        [x - h * 0.48, y],
      ],
      '#203d4b',
    )
  }
  return canvas
}
import { scene, floor, setStoryFloor, resetFloor } from './terrain'
export { scene, floor }
export const camera = new T.PerspectiveCamera(47, 1, 1, 2000)
export const renderer = new T.WebGLRenderer({
  canvas: document.querySelector('#scene')!,
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
})
const bg = document.querySelector<HTMLCanvasElement>('#sky')!,
  ctx = bg.getContext('2d')!
const sky = landscape()
scene.fog = new T.FogExp2(0x7c9ba9, 0.00168)
const sun = new T.DirectionalLight(0xffe3c2, 2.15)
sun.position.set(-100, -120, 230)
const hemi = new T.HemisphereLight(0xd6ecff, 0xa3a6bf, 1.58)
scene.add(sun, hemi)
const rim = new T.DirectionalLight(0x9bddff, 2.7)
rim.position.set(20, 130, 65)
scene.add(rim)
let arena,
  storyArena,
  fire,
  lights = [],
  leafGroup,
  leaves = [],
  motes
let storyAnimated: { material: T.MeshBasicMaterial; base: string; frames: string[]; last: number }[] = []

function color(value: unknown, fallback: number) {
  if (!Array.isArray(value) || value.length < 3) return new T.Color(fallback)
  return new T.Color(Number(value[0]) / 255, Number(value[1]) / 255, Number(value[2]) / 255)
}

// The enhanced edition stores one render profile beside each story scene.
// Apply the safe subset to the WebGL scene while keeping the combat geometry
// and deterministic simulation independent from visual settings.
export function applyLighting(profileId?: string | null) {
  const profile = (data as any).lighting?.profiles?.[profileId || '']
  if (!profile) {
    sun.color.set(0xffe3c2)
    sun.intensity = 2.15
    hemi.color.set(0xd6ecff)
    rim.intensity = 2.7
    scene.fog = new T.FogExp2(0x7c9ba9, 0.00168)
    return
  }
  const global = profile.global || {}
  const light = profile.light || {}
  if (global.ambientColor) hemi.color.copy(color(global.ambientColor, 0xd6ecff))
  if (light.color) {
    sun.color.copy(color(light.color, 0xffe3c2))
    sun.intensity = Math.max(0.15, Number(light.brightness || 1) * 2.15)
  }
  rim.intensity = light.godrayEnabled ? 3.25 : 2.7
  if (global.fogType === 'None') scene.fog = null
  else {
    const end = Math.max(0.02, Number(global.fogEnd || 0.24))
    const fog = new T.FogExp2(color(global.fogColor, 0x7c9ba9), 0.00168 / end)
    scene.fog = fog
  }
}

export function initWorld() {
  const [g, m] = geometry(data.stage, false, true)
  arena = new T.Mesh(g, m)
  scene.add(arena)
  // Lanterns are outside the playable deck.
  let iron = new T.MeshStandardMaterial({ color: 0x231716 }),
    brass = new T.MeshStandardMaterial({ color: 0x965728, metalness: 0.55 }),
    paper = new T.MeshBasicMaterial({ color: 0xff8d42 })
  function box(p, x, y, z, a, b, d, mat) {
    const mesh = new T.Mesh(new T.BoxGeometry(a, b, d), mat)
    mesh.position.set(x, y, z)
    p.add(mesh)
  }
  const glow = flat(88, '#ff7222', true)
  for (let i = 0; i < 4; i++)
    for (const p of [-345, -120, 120, 345]) {
      const pole = new T.Group()
      scene.add(pole)
      const x = [p, p, -493, 535][i],
        y = [-502, 523, p, p][i]
      pole.position.set(x, y, -41)
      box(pole, 0, 0, 23, 3, 3, 94, iron)
      box(pole, 0, 0, 62, 20, 20, 2, brass)
      box(pole, 0, 0, 74, 14, 14, 22, paper)
      for (let a of [-7, 7]) for (let b of [-7, 7]) box(pole, a, b, 74, 1, 1, 23, iron)
      box(pole, 0, 0, 86, 21, 21, 3, iron)
      box(pole, 0, 0, 89, 15, 15, 3, brass)
      const lamp = glow.clone()
      lamp.position.z = 74
      pole.add(lamp)
      lights.push(lamp)
    }
  leafGroup = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    340,
  )
  leafGroup.frustumCulled = false
  scene.add(leafGroup)
  for (let i = 0; i < 340; i++) {
    leaves.push([rand(), rand(), rand(), rand()])
    leafGroup.setColorAt(i, new T.Color([0xcd4725, 0xffb863, 0xf67835, 0xfcc49a][i % 4]))
  }
  const dots = new T.BufferGeometry().setAttribute(
    'position',
    new T.Float32BufferAttribute(
      Array.from({ length: 1800 }, () => rand() * 410 - 205),
      3,
    ),
  )
  motes = new T.Points(
    dots,
    new T.PointsMaterial({
      map: glow.material.map,
      size: 1.35,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  scene.add(motes)
}
export type StorySceneMesh = {
  vertices: number[][]
  uv: number[][]
  indices: number[]
  materials?: { texture?: string; sequence?: string[]; start: number; count: number }[]
  resourceBase?: string
}
const storyTextureCache = new Map<string, T.Texture>()
const storyTextureLoader = new T.TextureLoader()
function storyTexture(base: string | undefined, name: string | undefined) {
  if (!base || !name) return undefined
  const key = base + name
  const cached = storyTextureCache.get(key)
  if (cached) return cached
  const target = base + 'textures/' + encodeURIComponent(name)
  const texture = storyTextureLoader.load(
    target,
    (loaded) => {
      loaded.colorSpace = T.SRGBColorSpace
      loaded.needsUpdate = true
    },
    undefined,
    () => {
      storyTextureCache.delete(key)
    },
  )
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  storyTextureCache.set(key, texture)
  return texture
}
export function applyStoryScene(mesh: StorySceneMesh | undefined, tint = 0x67747a) {
  storyArena?.removeFromParent()
  storyArena?.geometry.dispose()
  if (storyArena) {
    const materials = Array.isArray(storyArena.material) ? storyArena.material : [storyArena.material]
    for (const material of materials) material.dispose()
  }
  storyArena = undefined
  storyAnimated = []
  if (!mesh || mesh.vertices.length < 3 || mesh.indices.length < 3) {
    resetFloor()
    if (arena) arena.visible = true
    return
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(mesh.vertices.flat(), 3))
  if (mesh.uv.length === mesh.vertices.length)
    geometry.setAttribute('uv', new T.Float32BufferAttribute(mesh.uv.flat(), 2))
  geometry.setIndex(mesh.indices)
  geometry.computeVertexNormals()
  const groups = mesh.materials?.length ? mesh.materials : [{ start: 0, count: mesh.indices.length }]
  const materials = groups.map((group) => {
    const map = storyTexture(mesh.resourceBase, group.texture)
    const material = new T.MeshBasicMaterial({
      color: map ? 0xffffff : tint,
      map,
      side: T.DoubleSide,
      alphaTest: map ? 0.02 : 0,
      fog: false,
    })
    if (group.sequence?.length && mesh.resourceBase) {
      storyAnimated.push({ material, base: mesh.resourceBase, frames: group.sequence, last: -1 })
    }
    return material
  })
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index]
    geometry.addGroup(group.start, group.count, index)
  }
  storyArena = new T.Mesh(geometry, materials)
  scene.add(storyArena)
  if (arena) arena.visible = false
  setStoryFloor(mesh.vertices, mesh.indices)
}
export function resize(quality = 1.5, scale = 1) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality) * scale)
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  if (bg.width !== innerWidth || bg.height !== innerHeight) {
    bg.width = innerWidth
    bg.height = innerHeight
    last = ''
  }
}
const dummy = new T.Object3D()
let last = ''
export function render(time, yaw, pitch, menu) {
  const w = innerWidth,
    h = innerHeight,
    k = [yaw, pitch, menu, w, h].join()
  if (last !== k) {
    const height = h * (menu ? 1.89 : 1.62),
      width = height * 4
    let x = w / 2 - width / 2 - (yaw / tau) * width
    const y = h / 2 - height / 2 - ((pitch * height) / tau) * 4 + (menu ? -0.03 * h : 0)
    ctx.fillStyle = '#07141d'
    ctx.fillRect(0, 0, w, h)
    x = (((x % width) + width) % width) - width
    for (; x < w; x += width) ctx.drawImage(sky, Math.floor(x), y, Math.ceil(width) + 1, height)
    last = k
  }
  for (let l of lights) l.quaternion.copy(camera.quaternion)
  for (const track of storyAnimated) {
    const frame = Math.floor(time * 12) % track.frames.length
    if (frame === track.last) continue
    track.last = frame
    const map = storyTexture(track.base, track.frames[frame])
    if (map && track.material.map !== map) {
      track.material.map = map
      track.material.needsUpdate = true
    }
  }
  const size = menu ? 160 : 410
  for (let i = 0; i < leaves.length; i++) {
    const [u, v, z, s] = leaves[i],
      a = time * (0.045 + s * 0.035)
    dummy.position.set(
      camera.position.x + size * (((u + a * 0.63) % 1) - 0.5) + 4 * Math.sin(time + i),
      camera.position.y + size * (v - 0.5),
      camera.position.z + size * (0.5 - ((z + a * 0.55) % 1)),
    )
    dummy.rotation.set(time + i, i + time * 2, i + time * 0.82)
    dummy.scale.set(1, 0.36, 0.065).multiplyScalar(0.24 + s * 0.65)
    dummy.updateMatrix()
    leafGroup.setMatrixAt(i, dummy.matrix)
  }
  leafGroup.instanceMatrix.needsUpdate = true
  motes.position.copy(camera.position)
  motes.rotation.z = time * 0.06
  renderer.render(scene, camera)
}
