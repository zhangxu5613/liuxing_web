import * as T from 'three'
import { Rig, data, ready, weapons, clipFor } from '../src/assets'
const el = (id) => document.getElementById(id)
async function start() {
  const renderer = new T.WebGLRenderer({ canvas: el('models'), alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 320)
  const scene = new T.Scene()
  const sun = new T.DirectionalLight(0xffe3c2, 2.15),
    rim = new T.DirectionalLight(0x9bddff, 2.7)
  sun.position.set(-100, -120, 230)
  rim.position.set(20, 130, 65)
  scene.add(sun, rim, new T.HemisphereLight(0xd6ecff, 0xa3a6bf, 1.58))
  await ready
  const host = el('models')
  let rig, original, refined, materials, prior
  const center = new T.Vector3()
  let yaw = 0.13,
    tilt = 0.06,
    zoom = 1,
    wire = false,
    close = false
  function render() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    const half = ((close ? 8 : 23) * Math.max(1, h / (w * 0.73))) / zoom
    camera.top = half
    camera.bottom = -half
    camera.right = (half * w) / (2 * h)
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    center.set(0, 0, 20)
    if (close) {
      rig.bones[13].getWorldPosition(center)
      center.z += 2
    }
    camera.position
      .set(Math.sin(yaw) * Math.cos(tilt), -Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt))
      .multiplyScalar(115)
      .add(center)
    camera.lookAt(center)
    renderer.setScissorTest(true)
    for (const i of [0, 1]) {
      rig.mesh.geometry = i ? refined : original
      rig.mesh.material = i ? materials : prior
      for (const mat of rig.mesh.material) mat.wireframe = wire
      const x = i * Math.floor(w / 2),
        width = i ? w - x : Math.floor(w / 2)
      renderer.setViewport(x, 0, width, h)
      renderer.setScissor(x, 0, width, h)
      renderer.render(scene, camera)
    }
  }
  function pose() {
    rig.equip(Number(el('weapon').value))
    const clip = clipFor(rig.id, rig.idle)
    rig.pose(rig.idle, (clip.end - clip.start) * 0.25, 0, true)
    render()
  }
  function load() {
    if (rig) {
      rig.dispose()
      original.dispose()
      prior.forEach((m) => m.dispose())
    }
    rig = new Rig(Number(el('actor').value))
    scene.add(rig.group)
    refined = rig.mesh.geometry
    materials = rig.mesh.material
    prior = materials.map((m) => {
      const old = m.clone()
      old.emissiveIntensity = 0.36
      return old
    })
    original = refined.clone()
    original.setIndex(refined.userData.contact.indices)
    for (const group of original.groups) {
      group.start /= 4
      group.count /= 4
    }
    original.computeVertexNormals()
    el('before').textContent = (original.index.count / 3).toLocaleString() + ' 个三角面'
    el('after').textContent = (refined.index.count / 3).toLocaleString() + ' 个三角面'
    pose()
  }
  for (const [key, labels] of [
    ['actor', data.names],
    ['weapon', weapons.map((w) => w.name)],
  ]) {
    labels.forEach((s, i) => {
      const option = document.createElement('option')
      option.textContent = s
      option.value = i
      el(key).append(option)
    })
  }
  el('actor').value = '1'
  el('weapon').value = '0'
  el('actor').onchange = load
  el('weapon').onchange = pose
  const sync = () => {
    el('wire').setAttribute('aria-pressed', String(wire))
    el('close').setAttribute('aria-pressed', String(close))
    render()
  }
  el('wire').onclick = () => {
    wire = !wire
    sync()
  }
  el('close').onclick = () => {
    close = !close
    zoom = 1
    sync()
  }
  el('reset').onclick = () => {
    yaw = 0.13
    tilt = 0.06
    zoom = 1
    wire = close = false
    sync()
  }
  let drag
  host.onpointerdown = (e) => {
    host.setPointerCapture(e.pointerId)
    drag = [e.clientX, e.clientY, yaw, tilt]
  }
  host.onpointermove = (e) => {
    if (!drag) return
    yaw = drag[2] - (e.clientX - drag[0]) * 0.013
    tilt = T.MathUtils.clamp(drag[3] + (e.clientY - drag[1]) * 0.01, -1.35, 1.35)
    render()
  }
  host.onlostpointercapture =
    host.onpointercancel =
    host.onpointerup =
      () => {
        drag = null
      }
  host.onwheel = (e) => {
    e.preventDefault()
    zoom = T.MathUtils.clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.6, 3.5)
    render()
  }
  load()
  window.addEventListener('resize', render)
  el('status').hidden = true
}
start().catch((e) => {
  el('status').textContent = '无法打开三维预览，请使用启用 WebGL 2 的浏览器。'
  console.error(e)
})
