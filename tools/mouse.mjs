import assert from 'node:assert/strict'
import { createClient } from './game-client.mjs'

const { g, el, key, press, document, window, canvas, pointer } = await createClient(0, 2)
const click = (id) => el(id).onclick()
const mouse = (type, fields) =>
  canvas.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), fields))
const move = () => {
  mouse('mousemove', { movementX: 48, movementY: 27 })
  g.view(0)
}
const check = (panel, captured) => {
  assert.equal(g.panel, panel)
  assert.equal(document.pointerLockElement === canvas, captured)
  assert.equal(el('hud').classList.contains('captured'), captured)
}
let requests = 0
const capture = () => {
  requests++
  pointer(canvas)
}
canvas.requestPointerLock = capture
click('train')
check('', true)
// Use the actual keyboard and mouse bindings. W may be released after the kick.
key('KeyW')
for (let i = 0; i < 4; i++) g.tick()
press('Space')
for (let i = 0; i < 8; i++) g.tick()
mouse('mousedown', { button: 0 })
mouse('mouseup', { button: 0 })
g.tick()
key('KeyW', false)
assert.equal(g.a.id, 338)
const kickStart = g.a.p.y
for (let i = 0; i < 10; i++) g.tick()
assert.ok(g.a.jump > 0 && g.a.p.y - kickStart > 10)
press('KeyT')
assert.equal(g.isLocked, false)
const initial = g.camera
move()
assert.notEqual(g.camera[0], initial[0])
assert.notEqual(g.camera[1], initial[1])
press('KeyQ')
assert.equal(g.isLocked, true)
g.view(0, true)
const input = g.control()
const steady = g.camera
move()
assert.deepEqual(g.camera, steady)
assert.equal(g.control().moveYaw, input.moveYaw)
assert.equal(g.control().aim, input.aim)
press('KeyQ')
assert.equal(g.isLocked, false)
assert.equal(g.control().aim, input.aim)
move()
assert.notEqual(g.control().aim, input.aim)
press('KeyQ')
assert.equal(g.isLocked, true)
press('KeyT')
assert.equal(requests, 1)
check('', true)
mouse('mousedown', { button: 0 })
assert.ok(g.control().command)
mouse('mousedown', { button: 2 })
assert.equal(g.control().guard, true)
key('KeyW')
pointer(null) // The browser handles Escape without delivering keydown.
check('pause', false)
assert.equal(g.control().guard, false)
assert.equal(g.control().move.length(), 0)
const frozen = g.camera
move()
assert.deepEqual(g.camera, frozen)
click('btn0')
check('', true)
press('KeyH')
check('book', false)
press('KeyH')
check('', true)
press('Escape')
check('pause', false)
click('btn1')
check('', true)
window.dispatchEvent(new window.Event('blur'))
check('pause', false)
click('btn4')
check('', false)
assert.equal(g.mode, 'home')

// Simulate denial, a user-initiated retry, and an out-of-order grant.
click('fight')
check('setup', false)
canvas.requestPointerLock = () => Promise.reject(new Error('user gesture required'))
click('btn0')
await Promise.resolve()
g.hud()
check('', false)
assert.match(el('help').textContent, /点击画面固定鼠标/)
const waiting = g.camera
move()
assert.deepEqual(g.camera, waiting)
canvas.requestPointerLock = capture
mouse('mousedown', { button: 0 })
check('', true)
assert.equal(g.control().command, '')
press('KeyP')
check('pause', false)
canvas.requestPointerLock = () => {}
click('btn0')
press('KeyH')
pointer(canvas)
check('book', false)
canvas.requestPointerLock = capture
click('btn0')
check('', true)
press('KeyO')
g.tick()
assert.equal(el('notice').textContent, '败')
assert.equal(g.a.hp, 200)
check('', true)
press('KeyP')
canvas.requestPointerLock = () => document.dispatchEvent(new window.Event('pointerlockerror'))
click('btn0')
mouse('mousedown', { button: 0 })
check('', false)
mouse('mousedown', { button: 0 })
assert.ok(g.control().command)
press('KeyP')
delete canvas.requestPointerLock
click('btn0')
check('', false)
if (g.isLocked) press('KeyQ')
g.view(0, true)
const previous = g.camera[0]
move()
assert.notEqual(g.camera[0], previous)
console.log('Mouse capture, camera, Q, combat inputs, menus, blur, retry and fallback passed')
