import { DroppedWeapons, stations } from './drops'
import type { Buttons } from './timeline'
import { drawGrounded } from './grounding'
import { canTarget, releaseRange, rimPitch, sideAngle } from './target'
import { skies, forms, listFor, formLight } from './commands'
import {
  Match,
  combatState,
  type FrameResult,
  durationLabel,
  durations,
  type Loadout,
  decodeInput,
  encodeInput,
  hosted,
  invitation,
  version,
  versionLabel,
  type RoomRequest,
} from './online'
import { actions, keyName, readBindings, validPlayerName } from './bindings'
import { normalizeKey, preferences, settingsPage } from './settings'
import { watchRooms } from './rooms'
import { books, Directions, names, entry, costs } from './commands'
import {
  data,
  V,
  ready,
  weapons,
  defaultSpare,
  nextWeapon,
  page,
  loadTextures,
  selectEdition,
  edition,
  type Edition,
} from './assets'
import { initWorld, floor, render, resize, camera, scene, renderer, applyLighting, applyStoryScene } from './world'
import { loadStoryTask, storyTasks, type StoryTask, type StoryNpc } from './tasks'
import {
  dt,
  guardStopTicks,
  angle,
  direction,
  diff,
  clamp,
  Fighter,
  ninjaShift,
  PracticeGuard,
  separate,
  effects,
} from './combat'
const $ = (s: string) => document.getElementById(s)!
const practiceGuard = new PracticeGuard()
const defaults = {
  id: 0,
  weapon: 2,
  spare: 4,
  weaponVersion: 2,
  edition,
  rival: 1,
  arm: 1,
  level: 2,
  ...preferences,
  relayOnly: 0,
  browserDirect: 1,
  seconds: 120,
  task: '',
}
let opt = { ...defaults }
try {
  const saved = JSON.parse(localStorage.getItem('meteor-web-1') || '{}')
  // Apply the new starting weapon once without discarding the user's other settings.
  if (saved.weaponVersion !== 2) delete saved.weapon
  Object.assign(opt, saved)
} catch {}
if (!Number.isInteger(opt.id) || !data.names[opt.id]) opt.id = 0
if (!Number.isInteger(opt.rival) || !data.names[opt.rival]) opt.rival = 1
if (![1, 2, 3].includes(opt.level)) opt.level = 2
if (!Number.isInteger(opt.weapon) || !weapons[opt.weapon]) opt.weapon = 2
if (!Number.isInteger(opt.spare) || !weapons[opt.spare] || opt.weapon === opt.spare)
  opt.spare = defaultSpare(opt.weapon)
opt.bindings = readBindings(opt.bindings)
if (!validPlayerName(opt.nickname)) opt.nickname = ''
if (!durations.includes(opt.seconds)) opt.seconds = 120
if (typeof opt.task !== 'string') opt.task = ''
const myName = () => opt.nickname || data.names[opt.id]
const logical = (code: string) =>
  actions.find(([id]) => opt.bindings[id] === normalizeKey(code))?.[0] || ''
const assigned = (code: string) => keyName(opt.bindings[code] || code)
const displayKeys = (text: string) =>
  text.replace(/左键|右键|空格|Shift|Alt|[WASDJFEQLIHTGBVNO](?![a-z])/g, (token) =>
    assigned(
      { 左键: 'Mouse0', 右键: 'Mouse2', 空格: 'Space', Shift: 'ShiftLeft', Alt: 'AltLeft' }[
        token
      ] || 'Key' + token,
    ),
  )
const sequence = (code: string, join = ' → ') => code.split('').map(displayKeys).join(join)
const save = () => {
  try {
    localStorage.setItem('meteor-web-1', JSON.stringify(opt))
  } catch {}
}
let mode = 'home',
  panel = '',
  player: Fighter,
  rival: Fighter,
  dummyGuard = false,
  reactOnHit = false,
  training = false
let yaw = 0,
  followYaw = 0,
  releaseYaw = 0,
  releasePitch = 0,
  followSpeed = 0,
  viewSide = 1,
  lastBearing = 0,
  pitch = 0.24,
  lockBlend = 0,
  cameraYaw = 0,
  cameraPitch = 0,
  clock = 120,
  elapsed = 0,
  dummyWait = 0,
  freeze = 0,
  shake = 0,
  locked = true,
  debug = false,
  zoom = 96
let notes = 0,
  noticeTimer,
  started = false,
  track = '',
  music: HTMLAudioElement
const keys = new Set<string>()
const directions = new Directions()
// Only the first edge in a simulation tick counts. The pose does not
// advance during hit stop. Holding or spamming cannot feed future moves.
let lastContact = ''
const impactOrigin = new V()
let trackingReaction = false
let impactDistance = 0
const priorDistances: number[] = []
const rivalStart = new V()
let bodyPush = 0
function reactionLabel(f: Fighter) {
  if (f.state === 'feign') return '假死'
  if (f.prone) return '倒地'
  if (f.state === 'down') return '跌倒中'
  if (f.state === 'launch') return '击飞'
  if (f.state === 'rise' || f.state === 'roll') return '起身'
  if (f.state === 'block' || f.state === 'guard') return '格挡'
  if (f.state === 'hurt') {
    if (f.id === 109 || f.id === 110) return '站立硬直'
    if (f.id === 114 || f.id === 115 || f.id === 102) return '倒地受击'
    if (f.id === 100 || f.id === 118) return '挑空'
    return '受击退步'
  }
  if (f.state === 'idle') return '站立'
  return f.state
}
let pressed = ''
function pressOnce(command: string) {
  if (!pressed) pressed = command
}
let lastCast = '',
  lastInput = '',
  castInput = '',
  castTime = 0
let attackAt = Infinity
let jumpUpAt = -Infinity
// The native sampler does not resolve a jump on the same frame as a very
// early click. It keeps charging for five 60 Hz samples after Space-up.
// A held W uses one additional half-sample. This makes a 50 ms jump+A a
// grounded light while a 90 ms input becomes a low airborne 245 strike
// instead of a full-height arc.
const jumpReleaseGrace = 5 * (1000 / 60)
const jumpReleaseGraceForInput = () =>
  keys.has('KeyW') ? 6 * (1000 / 60) : jumpReleaseGrace
// Jump sampling is shared by every weapon. The weapon only selects the
// aerial pose after this input has been accepted.
const movingJumpInput = () => player.wi >= 0 && keys.has('KeyW')
function strike(at: number) {
  if (player.wi < 0) return
  // 9.07 resolves a strike while Space is still down on the ground.
  // Read the held state at the click, even when key-up shares its tick.
  // The Windows client keeps the jump edge alive for one short input
  // window after key-up. Without that edge, a click after releasing Space
  // can be decoded as a ground light or as a full arc when W is held.
  // Keep the window edition-specific because the 1.07 input sampler has a
  // shorter release-to-attack interval in the native traces.
  const releaseWindow = edition === '9.07' ? 180 : 140
  const sinceRelease = jumpUpAt > -Infinity ? at - jumpUpAt : Infinity
  // 1.07's no-direction air opener is intentionally kept on its original
  // same-frame path. The delayed sampler is applied to every moving jump
  // path in both editions, where W contributes the forward impulse.
  const movingJump = movingJumpInput()
  const grace = movingJump ? jumpReleaseGraceForInput() : 0
  const lowMovingIntent = movingJump && player.chargingJump &&
    sinceRelease >= jumpReleaseGrace && sinceRelease < grace
  const releaseTooSoon = movingJump && player.chargingJump && sinceRelease >= 0 && sinceRelease < grace && !lowMovingIntent
  const releasedJump = movingJump && sinceRelease >= jumpReleaseGrace && sinceRelease <= releaseWindow
  const pending = (pressed === 'jump' || player.chargingJump || releasedJump) &&
    (!releaseTooSoon || lowMovingIntent) && player.free && !player.jumps
  const shiftJump = pressed === 'jump' && player.wi === 8 && player.jumps && keys.has('Space')
  if (pressed === 'jump') pressed = ''
  const held = [...keys]
    .filter((k) => /^Key[WASD]$/.test(k))
    .map((k) => k[3])
    .join('')
  // When direction taps have ended and release and click have the
  // same timestamp, the 9.07 ground command wins. A held direction,
  // a neutral click or an ordered release then strike still lifts off.
  const seq = directions.active(at)
  const simultaneous = edition === '9.07' && !held && seq.length > 0 &&
    directions.last < jumpUpAt && jumpUpAt === at
  const earlyAir = edition === '1.07' && skies[player.wi].some(
    ([pattern]) => pattern && seq.endsWith(pattern),
  )
  const takeoff = pending && (releasedJump || (keys.has('Space') ? earlyAir : !simultaneous))
  const input = directions.take(
    at,
    held,
    player.wi,
    takeoff || player.jumps > 0,
    player.state === 'attack' ? player.id : 0,
    player.rig.form,
  )
  lastInput = (input.code ? sequence(input.code) + ' + ' : '') + '攻击'
  if (!pressed) attackAt = at
  pressOnce((takeoff || shiftJump ? 'jump:' : '') + (match?.playing ? '!' + input.code : input.command))
}
// Store physical edges between simulation steps, never a list of future
// moves. Multiple attacks in one step still go through pressOnce.
const edges: { at: number; code: string; down: boolean }[] = []
const timedButton = (code: string) => /^(Key[WASDJ]|Space|Mouse0)$/.test(code)
function recordButton(code: string, down: boolean, stamp: number) {
  const now = performance.now()
  const at = stamp > 0 && stamp <= now ? stamp : now
  edges.push({ code, down, at })
}
function readButtons(through: number) {
  while (edges.length && edges[0].at <= through) {
    const { code, down, at } = edges.shift()!
    if (!down) {
      if (code === 'Space' && keys.has(code)) jumpUpAt = at
      if (keys.delete(code) && /^Key[WASD]$/.test(code)) directions.release(code[3])
      continue
    }
    // OS auto-repeat was filtered in keydown. A second physical press
    // can precede the previous key-up in a fast or replayed WW input.
    if (/^Key[WASD]$/.test(code) && (!keys.has(code) || edition === '9.07')) {
      if (keys.has(code)) directions.release(code[3])
      directions.push(code[3], at)
    }
    keys.add(code)
    if (code === 'KeyJ' || code === 'Mouse0') strike(at)
    else if (code === 'Space') {
      lastInput = assigned(code)
      if (!(player.wi === 8 && player.jumps)) directions.beginJump(at, player.wi)
      pressOnce('jump')
    }
  }
}
const sfxPool = {}
function sound(key) {
  if (opt.mute || !opt.sfx || !data.sounds[key]) return
  const list = (sfxPool[key] ??= [])
  let a = list.find((el) => el.ended || el.paused)
  if (!a) {
    if (list.length >= 4) return
    a = new Audio(data.sounds[key])
    list.push(a)
  }
  a.currentTime = 0
  a.volume = opt.sfx * (key.includes('grd') ? 0.009 : 0.006)
  a.play().catch(() => {})
}
function audio() {
  $('sound').classList.toggle('mute', opt.mute)
  if (!started) return
  const key = mode === 'home' ? 'menu' : 's4'
  if (key !== track) {
    music?.pause()
    track = key
    music = new Audio(data.sounds[key])
    music.loop = true
  }
  music.volume = opt.music * 0.006
  if (opt.mute || !opt.music || document.hidden) music.pause()
  else if (music.paused) music.play().catch(() => {})
}
let pickupTips: string[] = []
function tip(text, duration = 1350, pickupSlot?: 0 | 1) {
  // Both throws can land in the same frame. Show the local claim first.
  if (pickupSlot === undefined || $('notice').hidden) pickupTips = []
  if (pickupSlot !== undefined) {
    pickupTips[pickupSlot] = text
    text = pickupTips.filter(Boolean).join('　')
  }
  $('notice').textContent = text
  $('notice').hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('notice').hidden = true), duration)
}
function place(el, point) {
  const p = point.clone().project(camera)
  el.style.left = (p.x + 1) * 50 + '%'
  el.style.top = (1 - p.y) * 50 + '%'
  el.hidden = p.z > 1 || p.z < 0
}
// Do not play a hit, spend a hit-stop twice or announce a win based on
// a prediction that the next packet could invalidate.
let pendingEvents: FrameResult['effects'] | undefined
let resimulating = false
const drops = new DroppedWeapons()
const stationLabels = stations.map(({ wi, end }) => {
  const el = document.createElement('span')
  el.className = 'station'
  el.textContent = weapons[wi].name
  el.hidden = true
  $('hud').appendChild(el)
  return { wi, el, point: end.clone().add(new V(0, 0, 18)) }
})
function emit(type, x) {
  if (type === 'drop') return drops.throw(x)
  if (!pendingEvents) return present(type, x)
  if (type === 'hit') freeze = x.blocked ? guardStopTicks() : 0
  if (type === 'tech') {
    if (!resimulating) present(type, x)
  } else pendingEvents.push(() => present(type, x))
}
function present(type, x) {
  if (type === 'pickup') {
    const own = x.fighter === player
    tip((own ? '拾取' : '对手拾取') + ' · ' + weapons[x.wi].name, 950, own ? 0 : 1)
    return
  }
  if (type === 'result') {
    if (x.lost) {
      clearInput()
      yaw = player.face
      locked = false
      lockBlend = 0
      lastCast = lastInput = ''
      castTime = 0
    }
    if (x.won) {
      rivalStart.copy(rival.p)
      trackingReaction = false
      practiceGuard.reset()
    }
    if (x.won !== x.lost) tip(x.won ? '胜' : '败', 1500)
    else tip('平', 1500)
    return
  }
  if (type === 'sound') return sound(x)
  if (type === 'tech') {
    lastCast = x
    castInput = lastInput
    castTime = elapsed + 2
  }
  if (type === 'note') {
    $('announce').textContent = x
    notes = 0.8
  }
  if (type === 'hit') {
    if (x.other === rival) {
      if (training && reactOnHit && !x.blocked && x.amount > 0) practiceGuard.hit(rival.id)
      if (!locked && rival.hp > 0 && targetVector().length() <= releaseRange) setTarget(true)
      if (lastContact && player.chain > 1 && !x.blocked) {
        priorDistances.push(impactDistance)
        if (priorDistances.length > 2) priorDistances.shift()
      } else priorDistances.length = 0
      impactOrigin.copy(rival.p)
      trackingReaction = true
      impactDistance = 0
      lastContact =
        x.attackPose +
        ' · ' +
        x.previousPose +
        ' → ' +
        rival.id +
        '  ' +
        (x.blocked ? '格挡' : x.amount ? '扣血 ' + x.amount : '扣怒 ' + x.rageLost)
    }
    shake = x.spin ? 0.28 : x.blocked ? 1.55 : 1.25
    if (!match?.playing) freeze = x.blocked ? guardStopTicks() : 0
    if (!x.spin && !x.blocked && x.other === player)
      $('flash').animate([{ opacity: 0.8 }, { opacity: 0 }], 260)
    const el = document.createElement('span')
    el.textContent = x.blocked
      ? '格挡'
      : (x.breakGuard ? '破防 ' : '') +
        (x.amount ? '−' + x.amount : x.rageLost ? '怒气 −' + x.rageLost : '命中')
    if (x.blocked) el.style.color = '#b6f2ff'
    place(el, x.point)
    $('float').append(el)
    setTimeout(() => el.remove(), 780)
  }
}
function hide() {
  panel = ''
  editing = undefined
  $('overlay').hidden = true
  $('panel').innerHTML = ''
}
function modal(id, title, body, actions) {
  editing = undefined
  panel = id
  $('overlay').hidden = false
  $('panel').innerHTML =
    '<h2>' +
    title +
    '</h2>' +
    body +
    '<div>' +
    actions
      .map(
        ([name], i) =>
          '<button class="action ' +
          (i === 0 ? 'primary' : '') +
          '" id="btn' +
          i +
          '">' +
          name +
          '</button>',
      )
      .join('') +
    '</div>'
  actions.forEach(([, run], i) => ($('btn' + i).onclick = run))
}
function row(label, value) {
  return '<div class="row"><span>' + label + '</span><span>' + value + '</span></div>'
}
function select(id, label, names, values = names.map((_, i) => i), elementId = id) {
  return (
    '<label class="row">' +
    label +
    '<select id="' +
    elementId +
    '">' +
    names
      .map(
        (v, i) =>
          '<option value="' +
          values[i] +
          '" ' +
          (opt[id] == values[i] ? 'selected' : '') +
          '>' +
          v +
          '</option>',
      )
      .join('') +
    '</select></label>'
  )
}
function taskSelect() {
  const tasks = storyTasks()
  return (
    '<label class="row">单机任务<select id="task">' +
    '<option value="">四方阵练习（不下载任务资源）</option>' +
    tasks
      .map(
        (item) =>
          '<option value="' +
          item.id +
          '" ' +
          (opt.task === item.id ? 'selected' : '') +
          '>' +
          item.title +
          '　·　' +
          (item.bytes / 1048576).toFixed(1) +
          ' MB</option>',
      )
      .join('') +
    '</select></label>'
  )
}
function bind(ids) {
  for (const id of ids)
    $(id).oninput = (e) => {
      opt[id] = Number((e.target as HTMLInputElement).value)
      save()
      audio()
      if (id === 'quality') fit()
    }
}
let match: Match | undefined
let countdown = 0,
  matchDuration = 0
let confirmLeave = 0
let roomName = ''
let activeTask: StoryTask | undefined
let storySceneReady = false
type StoryRuntime = {
  task: StoryTask
  order: string[]
  index: number
  defeated: number
  wait: number
  done: boolean
  npc?: StoryNpc
}
let storyRuntime: StoryRuntime | undefined
type StoryActor = { npc: StoryNpc; fighter: Fighter }
// Keep every OnStart NPC in the scene.  The active opponent is still the only
// actor wired into the combat simulation, while the remaining actors stay at
// their authored waypoints until the task script advances to them.
let storyActors: StoryActor[] = []
let waitingHost = false,
  showDummy = false
let inviteCode = '',
  activeRoom = '',
  opposingName = '',
  networkStatus = ''
const solo = () => waitingHost && !showDummy
let stopRooms: (() => void) | undefined
function leaveRoom() {
  stopRooms?.()
  stopRooms = undefined
  const current = match
  match = undefined
  waitingHost = showDummy = false
  inviteCode = activeRoom = opposingName = networkStatus = ''
  current?.close()
  countdown = confirmLeave = 0
}
const roomSubtitle = () =>
  '<p class="room-sub">' +
  (hosted ? '网站房间' : '本机直连') +
  '　/　' +
  versionLabel(version) +
  '</p>'
function lobby() {
  leaveRoom()
  if (!document.querySelector('meta[name="meteor-tox"]')) {
    modal(
      'network',
      '联机对战',
      '<p>打开网站大厅即可选择房间对战。使用本机直连时，请双方先启动「联机对战.command」。</p>',
      [
        ['网站大厅', () => location.assign('https://lxmeng.top/?online=1')],
        ['本机直连', () => location.assign('http://127.0.0.1:5197/?online=1')],
        ['返回', hide],
      ],
    )
    return
  }
  modal(
    'network',
    '联机对战',
    roomSubtitle() +
      '<div class="row"><span>玩家名</span><button id="editPlayer" title="玩家设置"></button></div>' +
      select('id', '侠客', data.names) +
      select(
        'weapon',
        '主手',
        weapons.map((w) => w.name),
        undefined,
        'roomWeapon',
      ) +
      select('spare', '副手', weapons.map((w) => w.name), undefined, 'roomSpare') +
      (hosted
        ? select('browserDirect', '对战连接', ['仅服务器中转', '优先浏览器直连'])
        : select('relayOnly', 'Tox 连接', ['自动', '仅 TCP 中继'])) +
      '<p>公开房间可在大厅直接加入，双方就绪后自动开战。</p>' +
      (hosted
        ? '<p id="directInfo"></p>'
        : '<p>直连时对手可以看到你的 IP 地址。仅与好友对战可使用私人邀请。</p>') +
      '<button id="privateRoom" class="room-link">私人邀请</button>',
    [
      ['创建房间', createRoom],
      ['加入房间', browseRooms],
      ['返回', hide],
    ],
  )
  if (!hosted) bind(['relayOnly'])
  else {
    const choice = $('browserDirect') as HTMLSelectElement
    const update = () => {
      $('directInfo').textContent = choice.disabled
        ? '浏览器不支持直连，将使用服务器中转。'
        : opt.browserDirect === 1
          ? '直连将使用 Cloudflare 和 Google 的 STUN 服务，对手可能获知你的 IP。直连失败时自动中转。'
          : '本局只经服务器中转，不与对手交换直连地址。'
    }
    if (typeof RTCPeerConnection !== 'function') {
      choice.disabled = true
      choice.selectedIndex = 0
    }
    choice.oninput = () => {
      opt.browserDirect = Number(choice.value)
      save()
      update()
    }
    update()
  }
  const playerLabel = () => ($('editPlayer').textContent = myName() + '　·　设置')
  playerLabel()
  $('editPlayer').onclick = () => openSettings(lobby)
  $('privateRoom').onclick = privateRoom
  $('id').oninput = (e) => {
    opt.id = Number((e.target as HTMLSelectElement).value)
    preview()
    playerLabel()
  }
  bindWeapons('roomWeapon', 'roomSpare', (weapon, spare) => {
    opt.weapon = weapon
    opt.spare = spare
    preview()
  })
}
// If a selector takes the other hand's weapon, exchange the two slots.
function bindWeapons(a: string, b: string, update?: (main: number, spare: number) => void) {
  const slots = [$(a), $(b)] as HTMLSelectElement[]
  const ids = [opt.weapon, opt.spare]
  slots.forEach((slot, i) => {
    slot.oninput = (e) => {
      const next = Number((e.target as HTMLSelectElement).value)
      if (!Number.isInteger(next) || !weapons[next]) return
      if (ids[1 - i] === next) ids[1 - i] = ids[i]
      ids[i] = next
      slots.forEach((el, j) => (el.options[ids[j]].selected = true))
      update?.(ids[0], ids[1])
    }
  })
}
const roomDuration = () => select('seconds', '对战时限', durations.map(durationLabel), durations)
function createRoom() {
  leaveRoom()
  const publish = () => {
    const input = $('roomName') as HTMLInputElement
    const name = input.value.trim()
    if (!name || Array.from(name).length > 24 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
      $('roomHint').textContent = '请输入 1 至 24 个字符的房间名。'
      input.focus()
      return
    }
    roomName = name
    connectRoom({ action: 'create', name })
  }
  modal(
    'network',
    '创建房间',
    roomSubtitle() +
      '<label class="room-field">房间名<input id="roomName" autocomplete="off" maxlength="48" placeholder="输入房间名，最多 24 个字符"></label>' +
      roomDuration() +
      '<p id="roomHint" role="status">创建后可先自由练习，对手加入后开始计时。</p>',
    [
      ['确认创建', publish],
      ['返回', lobby],
    ],
  )
  bind(['seconds'])
  const input = $('roomName') as HTMLInputElement
  input.value = roomName || myName() + '的擂台'
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      publish()
    }
  }
  input.focus()
  input.select?.()
}
function browseRooms() {
  leaveRoom()
  modal(
    'network',
    '加入房间',
    roomSubtitle() +
      '<div class="room-bar"><span id="roomHint" role="status">正在获取房间…</span><button id="refreshRooms">刷新</button></div>' +
      '<div id="roomList" aria-label="公开房间"></div><p class="room-sub">列表每 5 秒更新，点击房间即可加入。</p>',
    [
      ['创建房间', createRoom],
      ['返回', lobby],
    ],
  )
  stopRooms = watchRooms(
    $('roomList'),
    $('roomHint'),
    $('refreshRooms') as HTMLButtonElement,
    ({ id, name }) => connectRoom({ action: 'join', id, name }),
  )
}
function privateRoom() {
  leaveRoom()
  const invite = () => {
    const code = ($('roomInput') as HTMLInputElement).value.trim()
    if (!invitation.test(code)) {
      $('roomHint').textContent = hosted
        ? '请粘贴以 MW1- 开头的网站邀请码。'
        : '请粘贴以 MJ1- 开头的完整邀请码。'
      $('roomInput').focus()
      return
    }
    connectRoom({ action: 'private', room: code })
  }
  modal(
    'network',
    '私人邀请',
    roomSubtitle() +
      roomDuration() +
      '<p id="roomHint" role="status">私人房间不出现在公开列表中。进入练习后按 Esc 复制邀请码。</p>' +
      '<input id="roomInput" class="room-code" aria-label="邀请码" autocomplete="off" autocapitalize="off" maxlength="90" spellcheck="false" placeholder="加入好友时粘贴邀请码">',
    [
      ['创建私人房', () => connectRoom({ action: 'private', room: '' })],
      ['受邀加入', invite],
      ['返回', lobby],
    ],
  )
  bind(['seconds'])
  $('roomInput').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) invite()
  }
}
function connectRoom(request: RoomRequest) {
  if (page?.wait(() => connectRoom(request))) return
  leaveRoom()
  const host = request.action === 'create' || (request.action === 'private' && !request.room)
  const manual = request.action === 'private'
  const me = {
    actor: opt.id,
    weapon: opt.weapon,
    spare: opt.spare,
    seconds: opt.seconds,
    player: myName(),
    relayOnly: !hosted && opt.relayOnly === 1,
    browserDirect: hosted && opt.browserDirect === 1,
  }
  const cancel = manual ? privateRoom : host ? lobby : browseRooms
  modal(
    'waiting',
    host ? '创建房间' : '加入房间',
    (manual ? '' : '<div id="currentRoom" dir="auto"></div>') +
      row('出战', data.names[me.actor] + '　·　' + weapons[me.weapon].name + ' ／ ' + weapons[me.spare].name) +
      (host ? row('时限', durationLabel(me.seconds)) : '') +
      '<p id="roomStatus" role="status">正在连接…</p>' +
      (hosted ? '' : '<p>建立连接可能需要几十秒，请保持游戏窗口打开。</p>'),
    [[host ? '取消创建' : '取消加入', cancel]],
  )
  activeRoom = request.action === 'private' ? '私人邀请' : request.name
  if (!manual) $('currentRoom').textContent = activeRoom
  function practice(code = '') {
    if (!host || waitingHost || match?.playing) return
    inviteCode = code
    waitingHost = true
    begin(true, me.weapon)
  }
  match = new Match(host, me, request, {
    save: saveFrame,
    simulate: onlineFrame,
    background: backgroundTick,
    room(code) {
      if (manual) practice(code)
    },
    listed() {
      if (!manual) practice()
    },
    status(message) {
      networkStatus = message
      if ($('roomStatus')) $('roomStatus').textContent = message
    },
    ready(opponent) {
      waitingHost = showDummy = false
      inviteCode = ''
      opposingName = opponent.player
      confirmLeave = 0
      begin(false, me.weapon, opponent)
      tip(host ? opponent.player + ' 加入了房间' : '已加入 ' + opponent.player + ' 的房间', 3500)
    },
    stop(message) {
      const playing = !!match?.playing
      home()
      modal('network', '联机结束', '<p id="reason"></p>', [
        playing
          ? ['返回联机大厅', lobby]
          : manual
            ? ['返回私人邀请', privateRoom]
            : host
              ? ['重新创建', createRoom]
              : ['返回房间列表', browseRooms],
        ['主菜单', hide],
      ])
      $('reason').textContent = message
    },
  })
}
async function copyInvite() {
  const field = $('roomCode') as HTMLTextAreaElement
  if (!field?.value) return
  field.select()
  try {
    await navigator.clipboard.writeText(field.value)
    tip('邀请码已复制')
  } catch {
    tip('已选中邀请码，请使用复制快捷键')
  }
}
function hostMenu() {
  modal(
    'pause',
    '等待对手',
    '<div id="currentRoom" dir="auto"></div>' +
      row('对战时限', durationLabel(opt.seconds)) +
      '<p>练习不消耗对战时间，对手加入后双方重新就位。</p>' +
      (inviteCode
        ? '<textarea class="room-code" rows="3" id="roomCode" aria-label="邀请码" readonly spellcheck="false"></textarea>'
        : ''),
    [
      ['继续练习', resume],
      [
        '解散房间',
        () => {
          home()
          lobby()
        },
      ],
      ...(inviteCode ? [['复制邀请码', copyInvite]] : []),
      [showDummy ? '移除陪练' : '添加陪练', toggleDummy],
    ],
  )
  $('currentRoom').textContent = activeRoom
  if (inviteCode) ($('roomCode') as HTMLTextAreaElement).value = inviteCode
}
function toggleDummy() {
  if (!waitingHost) return
  showDummy = !showDummy
  dummyGuard = reactOnHit = false
  begin(true)
}
function networkBack() {
  if (panel === 'waiting') {
    leaveRoom()
    lobby()
    return
  }
  if (panel === 'network') {
    if ($('roomList') || $('roomName') || $('roomInput')) return lobby()
    hide()
    return
  }
  if (!match?.playing) return
  release()
  if (performance.now() < confirmLeave) {
    home()
    return
  }
  confirmLeave = performance.now() + 2500
  tip('联机中无法单独暂停，2.5 秒内再按一次 Esc 离开房间')
}

function setup() {
  modal(
    'setup',
    '单机对战',
    taskSelect() +
      row('出战侠客', data.names[opt.id] + '　·　' + weapons[opt.weapon].name + ' ／ ' + weapons[opt.spare].name) +
      select('rival', '对手', data.names) +
      select(
        'arm',
        '对手兵器',
        weapons.map((w) => w.name),
      ) +
      select('level', '电脑反应', ['低', '中', '高'], [1, 2, 3]) +
      roomDuration() +
      '<p id="taskStatus">默认只进入四方阵练习，不会下载单机任务资源。选择任务后，首次出阵才会下载并校验对应的 9.07 资源。</p>' +
      '<p>击倒后败方在场边复活，计时继续。时间到时按剩余气血判胜，再开始下一轮。</p>',
    [
      ['出阵', startSelectedTask],
      ['返回', hide],
    ],
  )
  bind(['rival', 'arm', 'level', 'seconds'])
  $('task').oninput = (e) => {
    opt.task = (e.target as HTMLSelectElement).value
    save()
    $('taskStatus').textContent = opt.task
      ? '已选择任务。点击出阵后才会开始下载资源。'
      : '默认只进入四方阵练习，不会下载单机任务资源。'
  }
}
async function startSelectedTask() {
  const id = String(($('task') as HTMLSelectElement | null)?.value || '')
  if (!id) {
    activeTask = undefined
    storySceneReady = false
    applyStoryScene(undefined)
    applyLighting()
    begin(false)
    return
  }
  const button = $('btn0') as HTMLButtonElement
  const status = $('taskStatus')
  button.disabled = true
  const task = storyTasks().find((item) => item.id === id)
  if (!task) {
    button.disabled = false
    status.textContent = '没有找到这个单机任务。'
    return
  }
  status.textContent = '正在准备 ' + task.title + '…'
  try {
    const loaded = await loadStoryTask(id, (done, total) => {
      status.textContent =
        '正在下载 ' + task.title + '　' + Math.floor((100 * done) / Math.max(1, total)) + '%'
    })
    activeTask = loaded.task
    applyLighting(activeTask.lighting || activeTask.id)
    applyStoryScene(loaded.scene, 0x6f777d)
    storySceneReady = !!loaded.scene
    begin(false)
  } catch (error) {
    console.error('单机任务资源加载失败', error)
    status.textContent = error instanceof Error ? error.message : '单机任务资源加载失败'
    button.disabled = false
  }
}
function picker() {
  modal(
    'choose',
    '侠客录',
    '<div class="grid">' +
      data.names
        .map(
          (n, i) =>
            '<button id="c' +
            i +
            '" class="' +
            (opt.id === i ? 'active' : '') +
            '">' +
            n +
            '</button>',
        )
        .join('') +
      '</div>' +
      select('weapon', '主手', weapons.map((w) => w.name), undefined, 'weaponChoice') +
      select('spare', '副手', weapons.map((w) => w.name), undefined, 'spareChoice') +
      '<p>主副手不能相同，选择相同兵器时会自动对调。</p>',
    [
      ['选定', choose],
      ['返回', hide],
    ],
  )
  bindWeapons('weaponChoice', 'spareChoice')
  function choose() {
    opt.weapon = Number(($('weaponChoice') as HTMLSelectElement).value)
    opt.spare = Number(($('spareChoice') as HTMLSelectElement).value)
    hide()
    preview()
  }
  data.names.forEach((_, i) => {
    $('c' + i).onclick = () => {
      opt.id = i
      choose()
    }
  })
}
const back = () => (mode === 'play' ? pause() : hide())
function linksFor(wi: number, id: number) {
  const clip = data.moves[id]
  if (!clip?.links?.length || !clip.chain.length || player.link || player.groundedAirAttack)
    return ''
  if (!player.linkWindow)
    return player.enteringAction || player.f + clip.start < clip.chain[0][0]
      ? '等待衔接窗口'
      : '衔接窗口已关闭'
  const primary = wi === 6 ? formLight[player.rig.form] : weapons[wi].light[0]
  const seen = new Set<number>()
  const commands = []
  for (const target of clip.links) {
    const root = entry(target)
    if (seen.has(root) || (costs[root] || 0) > player.rage) continue
    seen.add(root)
    const key =
      root === primary || root === skies[wi][0][1]
        ? '平攻'
        : [265, 282].includes(root)
          ? 'S'
          : [...listFor(wi, player.rig.form), ...skies[wi]].find((row) => row[1] === root)?.[0]
    if (key) commands.push(displayKeys(key))
  }
  if (!commands.length) return ''
  return '可接 · ' + commands.join('　') + displayKeys('　｜　方向后按左键或 J')
}
function book() {
  const i = mode === 'home' ? opt.weapon : player.wi
  if (i < 0) {
    modal('book', '空手', '<p>' + displayKeys('跳起拾取场边兵器，按 E 切换主副手。') + '</p>', [['返回', resume]])
    return
  }
  const extra = [
    '在衔接窗口内点按普攻，依次使出乱草、巧篆、重隶。空中可接轻行、正楷，空中 S 攻击为刻铭。S 后再攻接风残草尽，重复 SW、WW 分别接孤雁回、忌秋风。',
    '在衔接窗口内点按普攻，依次使出刺、进、挑。空中攻击为空踢，空中 S 攻击为坠，再按攻击接跋扈飞扬。',
    '在衔接窗口内点按普攻，依次使出蚀月斩、吞日斩、殒星斩。空中攻击为空踢，空中 S 攻击为落崖险。重复 WW、SS 分别接人仰马翻、赤兔穷追。',
    '平攻三段。连续 W、S 可接马分鬃、跨虎步。空中平攻、W、S 各有两段。',
    '平攻两段，连续 W 接旱魃。空中平攻三段。',
    '大锤平攻为金刚洞月。',
    '持刀平攻三段，连续 S 接土龙。持枪平攻为劈。拔刀平攻依次为破喉击、贪噬、弧月。',
    '平攻三段。空中平攻依次为跃虎脚、飞虎脚。A A 或 D D 接攻击，打虎时换出备用兵器，可接新兵器的招式。',
    '平攻或空中平攻各两段。重复 WS 接忍刀后拉，重复 SWW 接环杀。忍刀飞天时先起跳并松开跳键，在空中双击同一方向，按住跳键立即攻击。等再次升起后松开跳键，重复操作。',
  ][i]
  const rows =
    i === 6
      ? forms.flatMap((r, n) =>
          r.map(
            ([seq, id, name, cost]) =>
              [seq, id, ['刀', '枪', '拔'][n] + ' · ' + name, cost] as (typeof r)[number],
          ),
        )
      : books[i]
  const list = [
    ...rows,
    ...(i < 3
      ? []
      : skies[i].map(
          ([seq, id, name, cost]) =>
            [seq || 'J', id, '空 · ' + name, cost] as (typeof rows)[number],
        )),
  ]
    .map(
      ([seq, id, name, cost]) =>
        '<div><kbd>' +
        sequence(seq, ' ') +
        '</kbd><b>' +
        name +
        '</b><small>' +
        (cost ? cost + ' 气' : '') +
        '</small></div>',
    )
    .join('')
  modal(
    'book',
    weapons[i].name + '招式',
    '<p>' +
      displayKeys('按顺序输入方向，最后按左键或 J。每两键间隔不超过 0.48 秒。') +
      '</p><section class="book">' +
      list +
      '</section><p>' +
      displayKeys(extra + (i === 2 ? ' S W 攻击后再按一次攻击，接殒星斩。' : '')) +
      '</p>',
    [['返回', resume]],
  )
}
function guide() {
  modal(
    'guide',
    '操作指南',
    [
      ['前跑　／　走步', '按住 W　／　A、S、D'],
      ['跳步', '双击同一方向键'],
      ['短跳　／　高跳', '点按空格　／　按住空格'],
      ['低跳出招', '点按空格后立即输入　大刀 S + 左键　／　匕首 W S + 左键'],
      ['忍刀飞天', '空中双击同方向，按住空格立即左键，再次升起后松开空格'],
      ['轻击　／　三连击', '左键或 J　／　在可接时点按'],
      ['组合招式　／　招式表', '方向序列 + 左键或 J　／　H'],
      ['防御　／　翻滚', '按住右键　／　Shift'],
      ['假死　／　翻身', 'Alt 后按 W A S D　／　左键起身'],
      ['重击　／　突进', 'L　／　I'],
      ['主副手切换　／　气爆解围（60 怒气）', 'E　／　F'],
      ['丢弃备用兵器　／　自杀并复活', 'G　／　O'],
      ['拾取兵器', '备用槽空时靠近地面上不同的兵器'],
      ['陪练格挡　／　受击转防', 'N　／　B'],
      ['自由视角转向　／　锁定或解锁对手', '移动鼠标　／　Q'],
      ['镜头远近　／　复位满怒（修炼）', '滚轮　／　T'],
      ['场边跳起拾取　／　暂停　／　声音', '空格　／　Esc 或 P　／　M'],
      ['动作帧与命中统计', 'F3'],
    ]
      .map(([a, b]) => row(a, displayKeys(b)))
      .join(''),
    [
      ['返回', back],
      ['招式表', book],
    ],
  )
}
let editing: ReturnType<typeof settingsPage> | undefined
function settings() {
  openSettings(back)
}
function openSettings(returnTo: () => void) {
  editing = settingsPage(
    opt,
    data.names[opt.id],
    modal,
    (values) => {
      Object.assign(opt, values)
      $('swapKey').textContent = assigned('KeyE')
      save()
      fit()
      audio()
      returnTo()
    },
    returnTo,
  )
}
// Pointer lock is independent of Q (target tracking). The browser can
// consume Escape and notify the game only through pointerlockchange.
let mouseState: 'free' | 'pending' | 'retrying' | 'captured' | 'fallback' = 'free'
function captureFailed() {
  if (mouseState === 'pending') mouseState = 'free'
  else if (mouseState === 'retrying') {
    mouseState = 'fallback'
    tip('浏览器未允许固定鼠标，可继续移动鼠标或用方向键转动视角')
  }
}
function captureMouse(fromClick = false) {
  if (mode !== 'play' || panel || document.hidden) return
  if (mouseState !== 'free') return
  if (!renderer.domElement.requestPointerLock) {
    mouseState = 'fallback'
    return
  }
  mouseState = fromClick ? 'retrying' : 'pending'
  try {
    renderer.domElement.requestPointerLock()?.catch(captureFailed)
  } catch {
    captureFailed()
  }
}
function pointerChanged() {
  if (document.pointerLockElement === renderer.domElement) {
    // A delayed response may arrive after opening a menu or switching tabs.
    if (mouseState === 'free' || document.hidden || panel || mode !== 'play') return release()
    mouseState = 'captured'
    $('hud').classList.add('captured')
    return
  }
  if (mouseState !== 'captured') return
  if (match?.playing && !document.hidden && document.hasFocus()) networkBack()
  else if (waitingHost && !document.hidden && document.hasFocus()) pause()
  else if (match) release()
  else pause()
}
function clearInput() {
  edges.length = 0
  attackAt = Infinity
  jumpUpAt = -Infinity
  keys.clear()
  directions.clear()
  pressed = ''
}
function release() {
  clearInput()
  mouseState = 'free'
  $('hud').classList.remove('captured')
  if (document.pointerLockElement === renderer.domElement) document.exitPointerLock()
}
function resume() {
  hide()
  captureMouse()
}
function pause() {
  if (mode !== 'play') return
  release()
  if (waitingHost) return hostMenu()
  modal(
    'pause',
    '暂停',
    row(training ? '武学修炼' : '四方阵', player.name + '　·　' + player.loadout) +
      row('命中次数', player.strikes) +
      row('造成伤害', player.damage),
    [
      ['继续', resume],
      ['重新开始', () => begin(training)],
      ['操作指南', guide],
      ['设置', settings],
      ['主菜单', home],
    ],
  )
}
let renderScale = 1
let slowSamples = 0
let stableSamples = 0
function adjustQuality(rate: number) {
  if (mode !== 'play' || panel || document.hidden) return
  slowSamples = rate < 47 ? slowSamples + 1 : 0
  stableSamples = rate >= 57 ? stableSamples + 1 : 0
  const next = slowSamples >= 2 ? Math.max(0.55, renderScale - 0.15) :
    stableSamples >= 12 ? Math.min(1, renderScale + 0.05) : renderScale
  if (next === renderScale) return
  slowSamples = stableSamples = 0
  renderScale = next
  // Never alter tick frequency or user settings to compensate for GPU load.
  resize(opt.quality, renderScale)
}
function fit() {
  if (mode === 'home') {
    renderScale = 1
    slowSamples = stableSamples = 0
  }
  resize(opt.quality, renderScale)
  camera.clearViewOffset()
  if (mode === 'home') {
    camera.fov = innerWidth / innerHeight < 1 ? 59 : 47
    camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.21, 0, innerWidth, innerHeight)
  } else camera.fov = 51
  camera.updateProjectionMatrix()
}
// Menu drag never changes the fighter's aim or the combat camera.
const previewFacing = -Math.PI / 2
let previewYaw: number | undefined
function previewDrag() {
  const area = $('turntable')
  let drag: { pointer: number; x: number; yaw: number } | undefined
  const stop = () => {
    if (drag && area.hasPointerCapture?.(drag.pointer)) area.releasePointerCapture(drag.pointer)
    drag = undefined
  }
  area.onpointerdown = (event) => {
    if (mode !== 'home' || panel || drag || event.button !== 0) return
    event.preventDefault()
    area.setPointerCapture(event.pointerId)
    drag = { pointer: event.pointerId, x: event.clientX, yaw: player.rig.group.rotation.z }
  }
  area.onpointermove = (event) => {
    if (!drag || drag.pointer !== event.pointerId) return
    if (mode !== 'home' || panel) return stop()
    previewYaw = drag.yaw + (event.clientX - drag.x) * Math.PI / Math.max(120, area.clientWidth * 0.8)
  }
  area.onpointercancel = area.onpointerup = area.onlostpointercapture = (event) => {
    if (drag?.pointer === event.pointerId) stop()
  }
  window.addEventListener('blur', stop)
}
function preview() {
  if (page && !data.people[opt.id]) {
    const id = opt.id
    $('heroName').textContent = data.names[id] + ' · 载入中'
    page.preview(id, () => {
      if (mode === 'home' && opt.id === id) preview()
    })
    return
  }
  player?.dispose()
  player = new Fighter(opt.id, opt.weapon, false, emit, opt.spare)
  player.reset(0, 435, Math.PI - previewFacing)
  $('heroName').textContent = player.name
  $('weapon').textContent = player.loadout
  camera.position.copy(player.p).add(new V(0, -70, 20))
  camera.lookAt(player.p.clone().add(new V(0, 0, 17)))
  save()
}
function chooseEdition(value: Edition) {
  if (mode !== 'home' || panel || match) return
  opt.edition = value
  selectEdition(value)
  document.title = '流星蝴蝶剑 · 四方阵 ' + edition
  $('edition907').setAttribute('aria-pressed', String(edition === '9.07'))
  $('edition107').setAttribute('aria-pressed', String(edition === '1.07'))
  save()
}
function home() {
  leaveRoom()
  release()
  hide()
  activeTask = undefined
  storyRuntime = undefined
  storySceneReady = false
  applyStoryScene(undefined)
  applyLighting()
  drops.clear()
  effects(0, true)
  clearStoryActors()
  rival?.dispose()
  rival = null
  mode = 'home'
  previewYaw = undefined
  chooseEdition(opt.edition === '1.07' ? '1.07' : '9.07')
  dummyGuard = reactOnHit = false
  $('hud').hidden = true
  $('home').hidden = false
  $('swapKey').textContent = assigned('KeyE')
  document.body.classList.remove('play')
  preview()
  fit()
  audio()
}
const storyHealth = (value: number) => Math.max(120, Math.min(900, Math.round(value / 7.5)))
const rawWeaponIndex: Record<number, number> = { 0: 0, 7: 1, 5: 2, 8: 3, 1: 4, 4: 5, 9: 6, 10: 7, 11: 8 }
function weaponIndexFromRaw(raw: number, fallback: number) {
  return Number.isInteger(rawWeaponIndex[raw]) ? rawWeaponIndex[raw] : fallback
}
function storyPoint(spawn: number, salt = 0) {
  const points = storySceneReady && activeTask?.story?.level.waypoints.length
    ? activeTask.story.level.waypoints
    : data.waypoints.slice(0, 12)
  const point = points[Math.abs(Math.round(spawn + salt * 3)) % points.length] || data.waypoints[12]
  return [point[0], point[1]]
}
function storyNpc(task: StoryTask, id: string) {
  return task.story?.npcs.find((npc) => npc.id === id)
}
function clearStoryActors() {
  for (const entry of storyActors) if (entry.fighter !== rival) entry.fighter.dispose()
  storyActors = []
}
function configureStoryNpc(fighter: Fighter, npc: StoryNpc) {
  fighter.maxHp = storyHealth(npc.hp)
  fighter.think = Math.max(0.05, npc.think / 100)
  fighter.reactionScale = 0.82 + Math.max(0, Math.min(100, npc.aim)) / 250
}
function prepareStoryActors() {
  if (!storyRuntime || !activeTask?.story) return
  clearStoryActors()
  const [px, py] = storyPoint(activeTask.story.player.spawn, 0)
  storyRuntime.order.forEach((id, index) => {
    const npc = storyNpc(activeTask!, id)
    if (!npc) return
    const fighter = new Fighter(npc.model, npc.weapon, true, emit, npc.spare)
    configureStoryNpc(fighter, npc)
    const [x, y] = storyPoint(npc.spawn, index)
    fighter.reset(x, y, Math.atan2(px - x, py - y))
    // The first actor is repositioned by spawnStoryNpc.  The other actors are
    // visible from the start, matching the native OnStart AddNPC flow.
    fighter.rig.group.visible = fighter.shadow.visible = fighter.marker.visible = true
    storyActors.push({ npc, fighter })
  })
}
function spawnStoryNpc() {
  if (!storyRuntime || !activeTask?.story) return
  const id = storyRuntime.order[storyRuntime.index]
  const entry = storyActors.find((candidate) => candidate.npc.id === id)
  const npc = entry?.npc || storyNpc(activeTask, id)
  if (!npc) return
  if (rival && rival !== entry?.fighter) {
    rival.rig.group.visible = rival.shadow.visible = rival.marker.visible = false
    if (!storyActors.some((candidate) => candidate.fighter === rival)) rival.dispose()
  }
  rival = entry?.fighter || new Fighter(npc.model, npc.weapon, true, emit, npc.spare)
  configureStoryNpc(rival, npc)
  const [x, y] = storyPoint(npc.spawn, storyRuntime.index)
  const [px, py] = storyPoint(activeTask.story.player.spawn, 0)
  const dx = x - px, dy = y - py
  const length = Math.hypot(dx, dy) || 1
  const distance = Math.min(115, Math.max(38, length))
  rival.reset(px + (dx / length) * distance, py + (dy / length) * distance, Math.atan2(px - rival.p.x, py - rival.p.y))
  rival.rig.group.visible = rival.shadow.visible = rival.marker.visible = true
  storyRuntime.npc = npc
  storyRuntime.wait = 0
  rivalStart.copy(rival.p)
  tip('敌人来袭 · ' + npc.name, 1600)
  present('note', activeTask.title + '　' + (storyRuntime.index + 1) + '/' + storyRuntime.order.length)
}
function completeStoryTask() {
  if (!storyRuntime || storyRuntime.done) return
  storyRuntime.done = true
  storyRuntime.wait = 0
  present('note', activeTask?.title + '　任务完成')
  tip('任务完成 · ' + (activeTask?.story?.map || ''), 2200)
}
function updateStoryTask() {
  if (!storyRuntime || storyRuntime.done) return
  if (player.hp <= 0) {
    player.maxHp = 200
    player.respawn(rival)
    player.rage = 0
    tip('任务失败 · 已在场边复活', 1600)
    return
  }
  if (rival.hp > 0) return
  storyRuntime.wait += dt
  if (storyRuntime.wait < 1.1) return
  storyRuntime.defeated++
  rival.rig.group.visible = rival.shadow.visible = rival.marker.visible = false
  storyRuntime.index++
  if (storyRuntime.index >= storyRuntime.order.length) completeStoryTask()
  else spawnStoryNpc()
}
function begin(practice, wi = opt.weapon, opponent?: Loadout) {
  if (page?.wait(() => begin(practice, wi, opponent))) return
  clearInput()
  hide()
  drops.clear()
  effects(0, true)
  clearStoryActors()
  player?.dispose()
  rival?.dispose()
  lastContact = lastCast = lastInput = ''
  trackingReaction = false
  castTime = 0
  if (!training || !practice) dummyGuard = reactOnHit = false
  practiceGuard.reset()
  training = practice
  storyRuntime = !practice && !opponent && activeTask?.story
    ? {
        task: activeTask,
        order: activeTask.story.onStart.filter((id) => !!storyNpc(activeTask, id)),
        index: 0,
        defeated: 0,
        wait: 0,
        done: false,
      }
    : undefined
  mode = 'play'
  elapsed = dummyWait = shake = freeze = accum = 0
  heldDuringStop = undefined
  locked = !solo() && (opt.lock === 2 ? !practice : !!opt.lock)
  const guest = opponent && !match.host
  countdown = opponent ? 120 : 0
  clock = matchDuration = guest ? opponent.seconds : opt.seconds
  const story = storyRuntime?.task.story
  const storyWeapon = story ? weaponIndexFromRaw(story.player.weaponRaw, wi) : wi
  const storySpare = story ? weaponIndexFromRaw(story.player.spareRaw, storyWeapon === opt.spare ? opt.weapon : opt.spare) : (wi === opt.spare ? opt.weapon : opt.spare)
  player = new Fighter(opt.id, storyWeapon, false, emit, storySpare)
  if (story) {
    player.maxHp = storyHealth(story.player.hp)
    rival = new Fighter(0, 0, true, emit)
  } else {
    rival = new Fighter(opponent?.actor ?? opt.rival, opponent?.weapon ?? opt.arm, true, emit, opponent?.spare)
  }
  const [x, y] = story ? storyPoint(story.player.spawn) : data.waypoints[12]
  const offset = practice ? 18 : guest ? -48 : 48
  player.reset(x, y - offset, story ? (story.player.dir * Math.PI) / 180 : guest ? Math.PI : 0)
  if (story) {
    prepareStoryActors()
    spawnStoryNpc()
  }
  else rival.reset(x, y + offset, guest ? 0 : Math.PI)
  if (solo()) {
    rival.rig.group.visible = rival.shadow.visible = false
    // Fighter.tick also reads the distance to its target when moving freely.
    rival.p.set(10000, 10000, 0)
  }
  rivalStart.copy(rival.p)
  priorDistances.length = 0
  impactDistance = bodyPush = 0
  // Decode the compact steel impacts before the first collision.
  if (!page)
    for (const weapon of weapons)
      for (let i = 1; i <= 3; i++) {
        const key = 'w' + String(weapon.id).padStart(2, '0') + 'grd0' + i
        if (data.sounds[key] && !sfxPool[key]) sfxPool[key] = [new Audio(data.sounds[key])]
      }
  if (practice) player.rage = data.rules.rageLimit
  $('home').hidden = true
  $('hud').hidden = false
  $('float').innerHTML = ''
  document.body.classList.add('play')
  yaw = guest ? Math.PI : 0
  lastBearing = yaw
  viewSide = 1
  lockBlend = Number(locked)
  player.locked = locked
  pitch = 0.255
  zoom = 100
  emit('note', training ? '武学修炼' : storyRuntime ? activeTask!.title + '　1/' + storyRuntime.order.length : activeTask ? activeTask.title : '出阵')
  captureMouse()
  audio()
  fit()
  view(0, true)
  hud()
}
// Resolve health and placement in the simulation, including rollback.
// Only the confirmed frame can post the result or reset the local view.
function finish(lost: boolean, won: boolean) {
  const first = match?.playing && !match.host ? rival : player
  const second = first === player ? rival : player
  for (const f of [first, second]) {
    if (f === player ? lost : won) f.respawn(solo() ? undefined : f === player ? rival : player)
  }
  if (clock <= 0) clock = matchDuration
  freeze = 0
  emit('result', { lost, won })
}
function targetVector() {
  return rival.p.clone().sub(player.p).setZ(0)
}
function setTarget(track: boolean) {
  if (track === locked) return
  const delta = targetVector()
  const bearing = delta.lengthSq() > 1e-6 ? angle(delta) : lastBearing
  if (track) {
    // Prefer the side the player was already looking from.
    viewSide = diff(bearing, yaw) > 0.001 ? -1 : 1
    lastBearing = bearing
  } else {
    // Carry only the offset visible at release. Mouse motion during the
    // recenter must affect both the camera and movement on the same frame.
    const forward = camera.getWorldDirection(new V())
    releaseYaw = diff(angle(forward), bearing)
    releasePitch = -Math.asin(clamp(forward.z, -1, 1)) - pitch
    followSpeed = 0
  }
  // Leaving lock returns to the character's heading, never to the
  // sideline camera. Only the camera eases through this transition.
  yaw = bearing
  locked = track
}
function acquire() {
  if (solo()) return
  const delta = targetVector()
  if (rival.hp > 0 && canTarget(delta.length(), angle(delta) - yaw)) setTarget(true)
}
function control(through = Infinity) {
  readButtons(through)
  if (locked) {
    const delta = targetVector()
    if (delta.length() > releaseRange || !rival.hp) setTarget(false)
    else if (delta.lengthSq() > 1e-6) yaw = angle(delta)
  }
  const step = directions.takeStep()
  const down = (key: string) => Number(keys.has(key) || key[3] === step)
  const axis = (a, b) => down(a) - down(b)
  const move = direction(yaw)
    .multiplyScalar(axis('KeyW', 'KeyS'))
    .addScaledVector(direction(yaw + Math.PI / 2), axis('KeyD', 'KeyA'))
    .normalize()
  const jumpAttack = pressed.startsWith('jump:')
  const command = jumpAttack ? pressed.slice(5) : pressed
  pressed = ''
  const aim = yaw
  const guard = player.wi >= 0 && keys.has('Mouse2')
  // Dagger and ninja have matching ground and air double taps. In 9.07
  // completing both presses before lift-off commits the ground step.
  const charging = player.chargingJump || command === 'jump'
  const groundStep = edition === '9.07' && (player.wi === 4 || player.wi === 8) &&
    (keys.has('Space') || directions.last < jumpUpAt)
  const hop = directions.takeHop(
    player.free && !player.jumps && !guard && !jumpAttack && (!charging || groundStep),
  )
  // A late render can start a shift a step behind the physical click.
  // Credit an actual full-duration hold at the exit, without delaying
  // key-up or sending local timestamps into the rollback simulation.
  const heldToExit =
    ninjaShift(player.id) &&
    player.time + 3 * dt >= player.span - 1e-8 &&
    jumpUpAt - attackAt >= 1000 * player.span
  const releaseHold = movingJumpInput() &&
    player.chargingJump && jumpUpAt > -Infinity &&
    performance.now() - jumpUpAt < jumpReleaseGraceForInput()
  const jumpHeld = keys.has('Space') || heldToExit || releaseHold
  return { move, moveYaw: yaw, command, aim, guard, hop, jumpAttack, jumpHeld }
}
function tick(through = Infinity) {
  if (match?.playing) {
    match.next(() => encodeInput(control(through), locked))
    return
  }
  if (freeze > 0) {
    freeze--
    return
  }
  step(undefined, 0, through)
}
type Pair = [Buttons, Buttons]
let heldDuringStop: Pair | undefined
function saveFrame() {
  const restoreA = player.checkpoint(),
    restoreB = rival.checkpoint(),
    restoreDrops = drops.checkpoint()
  const at = elapsed,
    left = clock,
    start = countdown,
    stop = freeze,
    held = heldDuringStop
  return () => {
    restoreA()
    restoreB()
    restoreDrops()
    elapsed = at
    clock = left
    countdown = start
    freeze = stop
    heldDuringStop = held
  }
}
function carry(from: Buttons, to: Buttons): Buttons {
  let command = from[6] || to[6]
  if (from[6] === 'jump' && to[6].startsWith('!')) command = (to[4] & 4 ? '' : 'jump') + to[6]
  if (from[6] === 'jump' && to[6].startsWith('jump!')) command = to[6]
  return [to[0], to[1], to[2], to[3], to[4], from[5] || to[5], command]
}
function onlineFrame(frame: number, local: Buttons, remote: Buttons, replay: boolean): FrameResult {
  const effects: FrameResult['effects'] = []
  const net = match!
  resimulating = replay
  pendingEvents = effects
  try {
    if (player.hp > 0 && rival.hp > 0 && clock > 0) {
      const pair: Pair = heldDuringStop
        ? [carry(heldDuringStop[0], local), carry(heldDuringStop[1], remote)]
        : [local, remote]
      if (freeze > 0) {
        freeze--
        heldDuringStop = pair
      } else {
        heldDuringStop = undefined
        step(pair, frame)
      }
    }
  } finally {
    pendingEvents = undefined
    resimulating = false
  }
  const order = net.host ? [player, rival] : [rival, player]
  return { state: order.map(combatState), drops: drops.state, effects }
}
function step(pair?: Pair, frame = 0, through = Infinity) {
  const net = pair ? match : undefined
  if (countdown > 0) {
    countdown--
    if (!countdown && !resimulating) {
      clearInput()
      present('note', '出阵')
    }
    return
  }
  elapsed += dt
  if (!resimulating) notes -= dt
  if (!training && !storyRuntime) clock -= dt
  const human = pair ? decodeInput(pair[0], player, rival) : control(through)
  const ai = pair ? decodeInput(pair[1], rival, player) : rival.ai(player, training ? 0 : opt.level)
  const [first, second] = net && !net.host ? [rival, player] : [player, rival]
  if (net) {
    // Both peers advance and resolve simultaneous contacts in host order.
    first.guardVariant = frame % 4
    second.guardVariant = (frame + 2) % 4
  }
  if (training) {
    ai.guard = reactOnHit ? practiceGuard.tick(rival) : dummyGuard
    // The practice guard may have been enabled after the prefix hit.
    // A prone dummy can still respond to a distant pursuit with a back
    // roll. Use the normal input path so riseIn and collisions still apply.
    if (edition === '9.07' && reactOnHit && !ai.guard && rival.id === 113 &&
        rival.prone && rival.time >= 0.5 && rival.time < 0.56 &&
        player.state === 'attack' && player.link && player.p.distanceTo(rival.p) > 70) {
      ai.command = 'dodge'
      ai.aim = rival.face
    }
    if (!reactOnHit && rival.prone && player.state !== 'attack') ai.command = 'light'
  }
  const selfKO = human.command === 'suicide'
  const otherKO = ai.command === 'suicide'
  if (selfKO || otherKO) {
    finish(selfKO, otherKO)
    return
  }
  const before = player.wi
  if (!net) player.locked = locked
  const previousPose = player.id
  first.tick(first === player ? human : ai, second)
  if (!solo()) second.tick(second === player ? human : ai, first)
  // Acquire after the opening move has taken its heading. This also
  // covers a frontal attack that misses. A hit from the side is handled
  // separately in emit(). Invalid inputs do not change the camera.
  if (!resimulating && !locked && player.state === 'attack' && player.time === 0 && human.command)
    acquire()
  // strike() consumed the directions up to the click. Later taps can
  // arrive in the same tick, or before an automatic handoff (SS during
  // 521, then W + attack in 522). A fresh click after normal recovery
  // can still use unspent taps as an opener, but cannot link retroactively.
  if (
    !resimulating &&
    previousPose !== player.id &&
    data.moves[previousPose]?.combat &&
    player.state !== 'attack' &&
    !['idle', 'run', 'move'].includes(player.state) &&
    !(ninjaShift(previousPose) && player.state === 'air' && player.jumps)
  )
    directions.clear()
  if (!resimulating && before !== player.wi) {
    lastCast = ''
    castTime = 0
    // The fist draw is itself an attack with links on the new weapon.
    if (player.state !== 'attack') directions.clear()
  }
  if (solo()) {
    player.sync()
    drops.step(player)
    return
  }
  const { x, y } = rival.p
  separate(first, second)
  if (training && (rival.state === 'guard' || rival.state === 'idle'))
    bodyPush += Math.hypot(rival.p.x - x, rival.p.y - y)
  if (trackingReaction && !resimulating) {
    impactDistance = Math.hypot(rival.p.x - impactOrigin.x, rival.p.y - impactOrigin.y)
    if (rival.free || rival.prone || rival.state === 'dead') trackingReaction = false
  }
  player.sync(false, !resimulating)
  rival.sync(false, !resimulating)
  // Escape takes priority over a simultaneous melee contact on either peer.
  const escapeFirst = second.id === 367 && first.id !== 367
  const [lead, next] = escapeFirst ? [second, first] : [first, second]
  lead.check(next, undefined, resimulating, pendingEvents)
  next.check(lead, undefined, resimulating, pendingEvents)
  if (!resimulating && previousPose !== player.id && data.moves[previousPose]?.combat &&
      ['hurt', 'launch', 'down', 'dead'].includes(player.state)) directions.clear()
  drops.step(first, second)
  if (training && rival.hp === 0 && (dummyWait += dt) >= 1.5) {
    rival.reset(rival.p.x, rival.p.y, rival.face)
    rival.rage = 0
    practiceGuard.reset()
    dummyWait = 0
  }
  if (storyRuntime) {
    updateStoryTask()
    return
  }
  if (!training) {
    if (!player.hp || !rival.hp) finish(!player.hp, !rival.hp)
    else if (clock <= 0) finish(player.hp < rival.hp, player.hp > rival.hp)
  }
}
function view(t, instant = false) {
  const delta = targetVector()
  const dist = delta.length()
  const bearing = dist > 0.001 ? angle(delta) : lastBearing
  if (locked && !instant && Math.abs(diff(bearing, lastBearing)) > Math.PI / 2) viewSide = -viewSide
  lastBearing = bearing
  if (!locked) {
    yaw += t * 2.3 * (Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')))
    pitch = clamp(
      pitch + t * (Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'))),
      -0.04,
      0.65,
    )
  }
  const mix = instant ? 1 : 1 - Math.exp(-t * (locked ? 8 : 16))
  lockBlend += (Number(locked) - lockBlend) * mix
  const desired = locked ? bearing + viewSide * sideAngle(dist) : yaw
  if (!locked) {
    const decay = instant ? 0 : Math.exp(-t * 16)
    releaseYaw *= decay
    releasePitch *= decay
    followYaw = yaw + releaseYaw
  } else if (instant) {
    followYaw = desired
    followSpeed = 0
  } else if (t > 0) {
    const gap = diff(desired, followYaw)
    const speed = clamp(gap * 10, -5, 5)
    followSpeed += (speed - followSpeed) * (1 - Math.exp(-t * 36))
    followYaw += followSpeed * t
  }
  const a = player.p.clone()
  const showRival = lockBlend > 0.001 && dist < releaseRange
  const ownLift = player.bladeSpin ? 0 : player.jump
  const theirLift = showRival && !rival.bladeSpin ? rival.jump * lockBlend : 0
  const bladeHeight = Math.max(
    player.bladeViewHeight,
    showRival ? rival.bladeViewHeight * lockBlend : 0,
  )
  const share = lockBlend * Math.min(0.36, 50 / Math.max(1, dist))
  a.addScaledVector(delta, share)
  // Ninja shifts can exceed the entire arena height. Follow any excess
  // altitude with the player instead of pulling the camera past its far plane.
  const high = Math.max(0, ownLift - releaseRange)
  const own = ownLift - high
  const theirs = clamp(theirLift - high, 0, releaseRange)
  a.z +=
    24 + high + own * (0.65 - 0.14 * lockBlend) + theirs * 0.36 + (rival.p.z - player.p.z) * share
  // A free camera has no opponent to frame. Keep the fighter visible
  // above the ordinary jump arc, including repeated ninja shifts.
  a.z += Math.max(0, own - 42) * 0.35 * (1 - lockBlend)
  cameraYaw = followYaw
  cameraPitch = pitch + (locked ? (0.245 - pitch) * lockBlend : releasePitch)
  const dir = direction(cameraYaw)
  const height = Math.abs(own - theirs)
  // Allow enough width for both actors even on a portrait viewport.
  const width = dist * Math.abs(Math.sin(diff(bearing, cameraYaw))) + 37
  const radius = Math.max(
    70 + bladeHeight * 1.94,
    (zoom / 100) * (85 + lockBlend * (33 + Math.min(dist * 0.2, 38))),
    Math.min(225, (width * lockBlend * 1.22) / Math.max(0.5, camera.aspect)),
    (height + 57) * lockBlend * 1.24 + Math.max(0, height - 80) * lockBlend * 0.36,
  )
  if (locked && lockBlend > 0.001 && !storySceneReady) {
    const tilt = rimPitch(cameraPitch, radius, (distance) =>
      Number.isFinite(floor(a.x - dir.x * distance, a.y - dir.y * distance)),
    )
    cameraPitch += (tilt - cameraPitch) * lockBlend
  }
  const here = a.clone().addScaledVector(dir, -radius * Math.cos(cameraPitch))
  here.z += radius * Math.sin(cameraPitch)
  const z = floor(here.x, here.y)
  here.z = Math.max(here.z, z + 6)
  camera.position.lerp(here, instant || !locked ? 1 : 1 - Math.exp(-t * 17))
  if (shake > 0) {
    a.x += shake * (Math.random() - 0.5)
    a.z += shake * (Math.random() - 0.5)
    shake = Math.max(0, shake - t * 8)
  }
  camera.lookAt(a)
  camera.updateMatrixWorld()
}
function label(el, text) {
  if (el.textContent !== text) el.textContent = text
}
// Count actual browser frames. The simulation's capped timestep can mask
// stalls and instantaneous 1/delta averages bias the result upwards.
let fps = 0, sampleStart: number | undefined, samples = 0
function telemetry(ms: number) {
  if (document.hidden) {
    sampleStart = undefined
    return
  }
  if (sampleStart === undefined) {
    sampleStart = ms
    samples = 0
    $('telemetry').hidden = false
    label($('fps'), '— FPS')
  } else samples++
  if (ms - sampleStart >= 500) {
    fps = Math.round((1000 * samples) / (ms - sampleStart))
    samples = 0
    sampleStart = ms
    label($('fps'), fps + ' FPS')
    adjustQuality(fps)
  }
  const net = match?.playing ? match : undefined
  const rtt = net?.rtt
  const latency = !net ? '—' : rtt == null ? '测量中' : (rtt < 10 ? rtt.toFixed(1) : Math.round(rtt)) + ' ms'
  const link = net ? (net.direct ? 'UDP 直连' : net.link) : match ? '等待对手' : '本地'
  label($('latency'), link + ' · 延迟 ' + latency)
}
function hud() {
  drops.draw()
  for (const { wi, el, point } of stationLabels) {
    if (player.canPickUp(wi) && drops.available(wi)) place(el, point)
    else el.hidden = true
  }
  $('foe').hidden = solo()
  $('roomBanner').hidden = !waitingHost
  if (waitingHost) {
    label($('practiceName'), activeRoom + '　·　' + durationLabel(opt.seconds))
    label(
      $('practiceStatus'),
      (networkStatus || '等待对手加入') +
        '　' +
        assigned('KeyV') +
        (showDummy ? ' 移除陪练' : ' 添加陪练') +
        '　Esc ' +
        (inviteCode ? '复制邀请码' : '房间菜单'),
    )
  }
  for (const f of [player, rival]) {
    const node = $(f === player ? 'own' : 'foe')
    label(
      node.querySelector('b'),
      f === player ? myName() : training ? f.name + ' · 陪练' : opposingName || f.name,
    )
    label(node.querySelector('span'), '气血 ' + f.hp + '　怒气 ' + f.rage)
    label($(f === player ? 'ownSlots' : 'foeSlots'), f.loadout)
    node.querySelector<HTMLElement>('.bar i')!.style.width = (100 * f.hp) / f.maxHp + '%'
    node.querySelector<HTMLElement>('.rage i')!.style.width =
      (100 * f.rage) / data.rules.rageLimit + '%'
  }
  const remaining = Math.max(0, Math.ceil(clock))
  const text =
    (training || storyRuntime
      ? '∞'
      : String(Math.floor(remaining / 60)).padStart(2, '0') + ':' +
          String(remaining % 60).padStart(2, '0')) +
    '<small>' +
    (training
      ? '修炼'
      : storyRuntime
        ? storyRuntime.task.story?.map + '　' + storyRuntime.defeated + '/' + storyRuntime.order.length
        : match
          ? match.link
          : '四方阵') +
    '</small>'
  if ($('clock').innerHTML !== text) $('clock').innerHTML = text
  rival.marker.visible = locked && rival.hp > 0
  if (rival.marker.visible) place($('target'), rival.p.clone().add(new V(0, 0, rival.jump + 41)))
  else $('target').hidden = true
  label($('combo'), player.chain >= 2 ? player.chain + ' 连击' : '')
  if (match?.playing && match.waiting) $('announce').textContent = '等待对手同步…'
  else if (countdown) $('announce').textContent = String(Math.ceil(countdown / 60))
  else if (notes <= 0 || $('announce').textContent === '等待对手同步…')
    $('announce').textContent = ''
  label(
    $('skill'),
    (storyRuntime
      ? storyRuntime.done
        ? '任务完成 · ' + storyRuntime.task.story?.objective.text
        : storyRuntime.task.story?.objective.text + '　当前 ' + storyRuntime.defeated + '/' + storyRuntime.order.length
      : '') +
      (player.wi >= 0 && player.rage >= data.rules.ultimateCost
      ? '满怒 · ' + player.weapon.names[2] + '　'
      : '') +
      (training
        ? displayKeys(
            solo()
              ? 'T 复位满怒'
              : '累计伤害 ' +
                  player.damage +
                  '　T 复位满怒　N ' +
                  (dummyGuard ? '解除格挡' : '陪练格挡') +
                  (reactOnHit ? '　B 取消受击转防' : '　B 受击转防'),
          )
        : ''),
  )
  const seq = directions.active(performance.now())
  // An early direction for the next shift must not hide the previous
  // relaunch, which is the player's cue to release the jump button.
  const flightCue = castTime > elapsed && lastCast === '忍刀飞天' && player.jumps
  const next = player.link?.target
  const hints = player.prone
    ? displayKeys('倒地　方向键 W A S D 翻滚　攻击或防御起身')
    : training && player.state === 'attack'
      ? linksFor(player.wi, player.id)
      : ''

  label(
    $('cast'),
    seq
      ? (flightCue ? lastCast + '　' : '') + sequence(seq) + displayKeys('  +  左键 / J')
      : next
        ? '已接 · ' + names[next] + '  ' + next
        : castTime > elapsed
          ? castInput + '　' + lastCast
          : training
            ? displayKeys('方向组合 + 左键 / J　·　H 查看招式')
            : '',
  )
  // An asynchronous match start may have no user activation left.
  const needsClick = mouseState === 'free' && !!renderer.domElement.requestPointerLock
  label(
    $('help'),
    (needsClick && '点击画面固定鼠标') ||
      hints ||
      displayKeys(
        'W 前跑　A S D 走步　左键 连击　右键 防御　' +
          (match?.playing ? '' : 'H 招式表　') +
          'E 主副手　F 气爆　G 丢备用　场边跳起拾取　O 自杀　' +
          (solo() ? '' : locked ? 'Q 解锁' : 'Q 锁定'),
      ) +
        (match?.playing
          ? '　Esc 释放鼠标 · 连按两次退出'
          : waitingHost
            ? ''
            : '　Esc 暂停并释放鼠标'),
  )
  $('help').classList.toggle('quiet', !training && !needsClick && !hints && elapsed > 7)
  $('stats').hidden = !debug
  if (debug)
    $('stats').textContent =
      Math.round(fps) +
      ' FPS' +
      (match?.playing
        ? '\n往返 ' +
          (match.rtt === undefined
            ? '测量中'
            : (match.rtt < 10 ? match.rtt.toFixed(1) : Math.round(match.rtt)) + ' ms') +
          (match.direct && match.relayRtt !== undefined
            ? '　中转 ' + Math.round(match.relayRtt) + ' ms'
            : '') +
          (match.routeStatus ? (match.direct ? '　' : '\n') + match.routeStatus : '') +
          '\n输入确认 ' +
          Math.round(match.inputRtt) +
          ' ms　待确认 ' +
          (match.frame - match.confirmed) +
          ' 帧　回算 ' +
          match.corrections +
          ' 次'
        : '') +
      '\nPose ' +
      player.id +
      '  /  ' +
      player.state +
      '\n帧 ' +
      Math.min(player.clip.end, Math.floor(player.clip.start + player.f + 1e-6)) +
      '  /  ' +
      player.clip.end +
      '\n衔接 ' +
      (player.clip.chain.map(([a, b]) => a + '–' + b).join(' ') || '—') +
      '\n攻击 ' +
      player.clip.hits.map((h) => h[0] + '–' + h[1]).join(' ') +
      '\n离地 ' +
      player.clearance.toFixed(1) +
      '\n距离 ' +
      Math.round(player.p.distanceTo(rival.p)) +
      '\n命中 ' +
      player.strikes +
      '  伤害 ' +
      player.damage +
      '\n对手 ' +
      rival.id +
      '  /  ' +
      reactionLabel(rival) +
      '\n对手 HP ' +
      rival.hpUnits +
      '  ANG ' +
      rival.rage +
      (lastContact
        ? '\n上次命中 ' +
          lastContact +
          '\n近三击位移 ' +
          [...priorDistances, impactDistance].map((d) => d.toFixed(1)).join(' / ')
        : '') +
      (training
        ? '\n对手距起点 ' +
          Math.hypot(rival.p.x - rivalStart.x, rival.p.y - rivalStart.y).toFixed(1) +
          '\n站立受推累计 ' +
          bodyPush.toFixed(1)
        : '')
}
function fullscreen() {
  try {
    ;(document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    ).catch(() => tip('请使用浏览器的全屏功能'))
  } catch {
    tip('请使用浏览器的全屏功能')
  }
}
function mute() {
  opt.mute = !opt.mute
  save()
  audio()
  tip(opt.mute ? '声音已关闭' : '声音已开启')
}
function change(n) {
  opt.id = (opt.id + n + data.names.length) % data.names.length
  preview()
}
function swap(cycle = false) {
  if (cycle) opt.weapon = nextWeapon(opt.weapon, opt.spare)
  else [opt.weapon, opt.spare] = [opt.spare, opt.weapon]
  preview()
  sound('changewp')
}
function events() {
  previewDrag()
  const buttons = {
    edition907: () => chooseEdition('9.07'),
    edition107: () => chooseEdition('1.07'),
    prev: () => change(-1),
    next: () => change(1),
    weapon: () => swap(true),
    fight: setup,
    online: lobby,
    train: () => begin(true),
    choose: picker,
    guide,
    config: settings,
    sound: mute,
    screen: fullscreen,
  }
  for (const [id, go] of Object.entries(buttons)) $(id).onclick = go
  const unlock = () => {
    if (!started) {
      started = true
      audio()
    }
  }
  window.addEventListener('pointerdown', unlock, true)
  document.addEventListener('pointerlockchange', pointerChanged)
  document.addEventListener('pointerlockerror', captureFailed)
  $('overlay').addEventListener('click', (e) => {
    if (e.target === $('overlay') && editing) return editing.input('Escape')
    if (e.target === $('overlay') && (panel === 'waiting' || panel === 'network'))
      return networkBack()
    if (e.target === $('overlay') && panel !== 'end') panel === 'pause' ? resume() : back()
  })
  window.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest?.('button')) sound('ok')
  })
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.isComposing) return
    const c = e.code
    if (editing) {
      if (editing.capturing || c === 'Escape') {
        e.preventDefault()
        editing.input(c)
      }
      return
    }
    if (
      e.metaKey ||
      (e.altKey &&
        !c.startsWith('Alt') &&
        !(mode === 'play' && !panel && keys.has(logical('AltLeft')) && logical(c))) ||
      (e.ctrlKey &&
        !c.startsWith('Control') &&
        !keys.has(logical('ControlLeft')) &&
        !keys.has(logical('ControlRight')))
    )
      return
    unlock()
    if (panel === 'network' || panel === 'waiting') {
      if (c === 'Escape') networkBack()
      return
    }
    if (match?.playing && (c === 'Escape' || c === 'KeyP')) return networkBack()
    if (c === 'F3' && mode === 'play' && !panel) {
      e.preventDefault()
      if (e.shiftKey && hosted && match?.playing) {
        match.retryDirect()
        debug = true
      } else debug = !debug
      return
    }
    if (match?.playing && countdown > 0) return
    if (c === 'Escape' || c === 'KeyP') {
      if (panel) ['pause', 'book'].includes(panel) ? resume() : back()
      else pause()
      return
    }
    if (c === 'KeyM') return mute()
    const code = logical(c)
    if (
      code === 'KeyH' &&
      !match?.playing &&
      ((mode === 'home' && !panel) || panel === 'book')
    ) {
      if (panel) resume()
      else {
        release()
        book()
      }
      return
    }
    if (panel) return
    if (mode === 'home') {
      if (c === 'ArrowLeft' || c === 'ArrowRight') change(c === 'ArrowLeft' ? -1 : 1)
      if (code === 'KeyE') swap()
      if (c === 'Enter' && document.activeElement === document.body) setup()
      return
    }
    if (mode !== 'play') return
    if (code) e.preventDefault()
    gameDown(code, e.timeStamp)
  })
  function gameDown(c: string, stamp: number) {
    if (!c || countdown) return
    if (c === 'KeyH') {
      if (!match?.playing) {
        release()
        book()
      }
      return
    }
    if (timedButton(c)) return recordButton(c, true, stamp)
    readButtons(Infinity)
    keys.add(c)
    if (
      ['KeyO', 'KeyF', 'KeyG', 'KeyI', 'KeyL', 'KeyE', 'ShiftLeft', 'ShiftRight', 'AltLeft'].includes(c)
    ) {
      lastInput = assigned(c)
      directions.clear()
    }
    if (c === 'KeyV' && waitingHost) return toggleDummy()
    if (solo() && ['KeyB', 'KeyN', 'KeyQ'].includes(c)) return
    if (c === 'KeyB' && training) {
      dummyGuard = false
      reactOnHit = !reactOnHit
      practiceGuard.reset()
      tip(reactOnHit ? '陪练受击后尝试格挡' : '已关闭受击转防')
      return
    }
    if (c === 'KeyN' && training) {
      reactOnHit = false
      practiceGuard.reset()
      dummyGuard = !dummyGuard
      tip(dummyGuard ? '陪练开始格挡' : '陪练解除格挡')
      return
    }
    if (c === 'KeyT' && training) return begin(true)
    if (c === 'KeyQ') {
      if (locked) {
        setTarget(false)
        tip('自由视角 · 移动鼠标或按方向键')
      } else {
        acquire()
        if (!locked) tip('请面向附近的对手再锁定')
      }
    }
    const action = {
      KeyI: 'thrust',
      KeyL: 'heavy',
      KeyF: 'burst',
      KeyG: 'drop',
      KeyO: 'suicide',
      KeyE: 'switch',
      AltLeft: 'feign',
      ShiftLeft: 'dodge',
      ShiftRight: 'dodge',
    }[c]
    if (action) pressOnce(action)
  }
  function gameUp(physical: string, stamp: number) {
    const code = logical(physical)
    if (mode === 'play' && !panel && !countdown && timedButton(code))
      recordButton(code, false, stamp)
    else keys.delete(code)
  }
  window.addEventListener('keyup', (e) => gameUp(e.code, e.timeStamp))
  window.addEventListener('mousedown', (e) => {
    if (editing?.capturing) {
      e.preventDefault()
      editing.input('Mouse' + e.button)
      return
    }
    if (mode !== 'play' || panel) return
    if (e.target === renderer.domElement && mouseState === 'free') {
      confirmLeave = 0
      // A click to return to the game must not start an attack.
      captureMouse(true)
      if (renderer.domElement.requestPointerLock) return
    }
    e.preventDefault()
    gameDown(logical('Mouse' + e.button), e.timeStamp)
  })
  window.addEventListener('mouseup', (e) => gameUp('Mouse' + e.button, e.timeStamp))
  window.addEventListener('mousemove', (e) => {
    if (mode !== 'play' || panel) return
    if (mouseState !== 'captured' && mouseState !== 'fallback') return
    const scale = (opt.sens + 10) * 0.000057
    const dx = e.movementX * scale
    if (locked) return
    yaw += dx
    pitch = clamp(pitch + e.movementY * scale * (opt.invert ? -1 : 1), -0.04, 0.65)
  })
  window.addEventListener('wheel', (e) => {
    if (!panel && mode === 'play') zoom = clamp(zoom + e.deltaY * 0.09, 70, 165)
  })
  window.addEventListener('contextmenu', (e) => {
    if (mode === 'play' || (panel === 'config' && !$('settings1').hidden)) e.preventDefault()
  })
  window.addEventListener('resize', fit)
  window.addEventListener('blur', () => {
    if (match) release()
    else if (!panel) pause()
  })
  window.addEventListener('pagehide', leaveRoom)
  document.addEventListener('visibilitychange', () => {
    sampleStart = undefined
    audio()
    if (document.hidden && match?.playing) release()
    backgroundTime = performance.now()
  })
}
let last = 0,
  accum = 0,
  time = 0
// Browsers may stop requesting animation frames in a background tab.
// Drive only elapsed, peer-supplied ticks from the socket in that case.
// No synthetic attacks or rendered frames, and no unbounded catch-up loop.
let backgroundTime = performance.now()
function backgroundTick() {
  const now = performance.now()
  backgroundTime = Math.max(backgroundTime, now - 1000)
  for (
    let i = 0;
    i < 6 && match?.playing && match.behind > 0 && now - backgroundTime >= 1000 * dt;
    i++
  ) {
    backgroundTime += 1000 * dt
    tick()
  }
}
function advanceCombat(t: number) {
  accum += t
  const steps = Math.floor((accum + 1e-9) / dt)
  const now = performance.now()
  for (let left = steps - 1; left >= 0 && !panel; left--) {
    accum -= dt
    // Even the last complete step can end before this render. At 144 Hz
    // consuming the fractional remainder early shifts a click by one tick.
    tick(now - accum * 1000 + 1e-6)
  }
}
function loop(ms) {
  const t = Math.min(0.1, (ms - last) / 1000)
  last = ms
  telemetry(ms)
  if (document.hidden && match?.playing) {
    requestAnimationFrame(loop)
    return
  }
  if (!panel || mode === 'home') {
    time += t
    if (mode === 'home') {
      player.rig.group.rotation.z = previewYaw ?? (previewFacing + 0.04 * Math.sin(time * 0.72))
      player.rig.pose(player.rig.idle, (time * 30) % player.length, t)
      player.rig.uprightHead()
    } else if (mode === 'play') {
      advanceCombat(t)
      // A short render stall must not put this browser permanently behind.
      // Only catch up to input frames the peer has actually sent.
      for (let i = 0; i < 3 && match?.playing && match.behind > 2; i++) tick()
      if (rival) {
        effects(t)
        view(t)
        hud()
      }
    }
    drawGrounded(
      rival ? [player.rig, rival.rig] : [player.rig],
      () => render(
        time,
        mode === 'home' ? 0 : cameraYaw,
        mode === 'home' ? 0.044 : cameraPitch,
        mode === 'home',
      ),
      t,
    )
  }
  requestAnimationFrame(loop)
}
async function main() {
  await ready
  if (page) opt.id = page.actor
  initWorld()
  events()
  home()
  if (new URLSearchParams(location.search).get('online') === '1') lobby()
  $('load').hidden = true
  page?.start(loadTextures, () => selectEdition(edition))
  requestAnimationFrame(loop)
}
main().catch((e) => {
  if (page) page.fail(e)
  else $('load').textContent = '载入失败 ' + e.message
  console.error(e)
})
