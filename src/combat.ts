import { airPose, listFor, formLight, costs, direct, follow, names, entry, chainTarget } from './commands'
import * as T from 'three'
import { data, clipFor, V, Rig, weapons, flat, tex, defaultSpare, edition } from './assets'
import { sample } from './effect'
import { reactionLoops, reactionTrack } from './reaction'
import { BladeFinisher, landingWave } from './blade'
import { partIndex, WeaponSensor } from './contact'
import { PoseFx } from './posefx'
import { SpearBurst } from './spear'
import { scene, floor } from './terrain'
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const diff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
export const direction = (a) => new V(Math.sin(a), Math.cos(a), 0)
export const angle = (p) => Math.atan2(p.x, p.y)
export const dt = 1 / 60
// Repeated subtraction from 3 * dt left a positive remainder and froze
// both fighters for four ticks. Preserve that timing for the older edition.
export const guardStopTicks = () => (edition === '9.07' ? 3 : 4)

// Training NPC only. In 230 guarded 9.07 runs with reactions 90–94
// the median time from HP loss to pose 17 was 675 ms. A held guard
// can start earlier. Only delay this input, never the fighter's recovery.
export class PracticeGuard {
  private remaining = -1
  private riseWait = 0.21
  private parrying = false
  private standing = false
  reset() {
    this.remaining = -1
    this.parrying = this.standing = false
    this.riseWait = 0.21
  }
  hit(pose: number) {
    this.parrying = false
    this.standing = pose >= 90 && pose <= 94
    // Recovery from 114 took a median 679 ms on the floor in 15
    // captures. The fighter already accounts for 150 ms in riseIn.
    // This delay belongs to the reactive practice dummy only.
    this.riseWait = pose === 114 ? 0.52 : 0.21
    this.remaining = this.standing ? Math.round(0.675 / dt) : 0
  }
  tick(defender?: Fighter) {
    if (this.remaining > 0) this.remaining--
    // On 277 the reactive dummy sometimes took damage 330–362 ms
    // after parrying. Allow two input ticks to guard again, or six
    // after the long parry slide in the 560 recordings. This only
    // schedules the dummy's next input, never player block recovery.
    if (edition === '9.07' && this.standing && defender) {
      if (defender.state === 'block') {
        this.parrying = true
        return false
      }
      if (this.parrying) {
        this.parrying = false
        this.remaining = defender.reactionScale >= 5 ? 6 : 2
      }
    }
    // Scripted 9.07 guards stand up ~360 ms after TargetValue (604
    // unbroken rises). A human holding guard can rise at ~150 ms.
    if (edition === '9.07' && defender?.prone && defender.riseIn + this.riseWait > dt) return false
    return this.remaining === 0
  }
}
const { rules } = data
// Approximate transition overhead in 9.07 MRC snapshots, after counting
// both POS endpoints. E.g. 103 -> 112 takes about 0.65 s for 16 samples.
const reactionBlend = 0.1
// 9.07 Windows, median ms from an HP debit to the first 112/113
// sample. These include the transition into the fall. Keep the POS
// movement clock and the subsequent TargetValue hold independent.
const fallMs: Record<number, number> = {
  95: 831, 96: 800, 97: 927, 98: 1011, 99: 860,
  102: 471, 103: 753, 104: 792, 105: 858, 106: 738,
  114: 990, 115: 803,
}
// 9.07 MRC, sustained run against a stationary guard. See tools/contact907.py.
// Both are approximations from sparse position packets, in arena units and units/s.
const bodyGap = 7
const pushSpeed = 23
// Fractional horizontal speed loss per second during jump attacks, estimated
// from the first four airborne snapshots of each pose in tools/motion907.py.
const airAttackDrag = 0.2
const airKick = (id: number) => id === 338 || id === 458
// Median peak of the grounded 100 reaction in 9.07 snapshots, by attacker
// pose. See tools/replay_chains.py. Compound spins without enough samples
// retain their own AMB lift. 118 is the recovery, not the start of gravity.
const launchPeaks: Record<number, number> = {
  253: 40,
  285: 30,
  289: 66.5,
  316: 37.5,
  // 66 VM trajectories from the instant 100 starts. The arena edge
  // can already be several units higher than the original spawn.
  // Peak relative to the victim at the first lift. 357 continues this arc.
  356: 45,
  566: 19,
  362: 9.3,
  // Median rise during pose 100 in 23 front-facing 561 trials at 24 units,
  // before the second stroke interrupts it. The full AMB rises above the cut.
  561: 13.1,
  417: 25,
  471: 49,
}
// Estimated extra 60 Hz ticks from link to first contact in the 9.07.16
// guard captures at 24 units. Apply only to the animation transition.
// Neither the POS command window nor the hit/guard test uses this table.
const handoffTicks: Record<number, Record<number, number>> = {
  232: { 242: 7 }, 252: { 370: 12 }, 263: { 264: 5 }, 275: { 266: 5 },
  276: { 273: 10 }, 280: { 292: 6 }, 407: { 415: 10, 417: 6 },
  409: { 413: 8 }, 430: { 442: 4, 443: 8 },
}
// 9.07.16, 24-unit trials. On uninterrupted whiffs, linked attacks
// lasted a median 76 ms longer than the nominal POS span. Four ticks
// also keep the observed early clicks within the authored POS windows.
// Leave aerial, automatic, effect and already timed blade tracks alone.
function linkDelay(from: number, to: number) {
  if (
    edition !== '9.07' || airPose(from) || airPose(to) || !data.moves[to].hits.length ||
    from >= 550 || to >= 550 || normalCut(to)
  ) return 0
  // Measured gaps from the final debit to the next contact were
  // around 0.74 s for the knuckle pivot and 0.72 s for the sword.
  // Spend the extra ticks in handoff, leaving the input window intact.
  // These linked entries accepted follow-up clicks at 260–270 ms
  // (263), 373–374 ms (251) and 273–279 ms (273) in the VM.
  // Remove one or two ticks of overhead, without buffering early clicks.
  if (from === 262 && to === 263) return 2 * dt
  if ((from === 250 && to === 251) || (from === 266 && to === 273)) return 3 * dt
  if (from === 420 && to === 414) return 9 * dt
  if (from === 263 && to === 272) return 11 * dt
  // Delay the second kick by one 30 Hz pose key.
  if (from === 461 && to === 462) return 2 * dt
  // Light pairs already at 483 / 500 / 450 ms (MRC 474 / 503 / 456).
  if ((from === 279 && to === 280) || (from === 432 && to === 433) ||
      (from === 290 && to === 288)) return 0
  // Second kick into the spinning cuts. The six guard captures all
  // reach the guard stance before the second strike.
  if (from === 462 && to === 472) return 10 * dt
  // Time from the first linked attack key to HP loss was 30 ms for
  // 276 (23 runs) and 47 for 305 (11). On 309 keep
  // the early contact on a rolling target and the late sidestep.
  // 371 met the target about 0.55–0.62 s after handoff in the close kicks.
  if (from === 249 && to === 371) return 9 * dt
  if (to === 276 || to === 309) return 2 * dt
  if (to === 305 || (from === 231 && to === 232)) return 3 * dt
  return 4 * dt
}
const normalCut = (id: number) => id >= 295 && id <= 297
const landingPoses = new Set([
  332, 333, 334, 336, 339, 340, 341, 342, 344, 345, 346, 347, 427, 428, 429, 459, 483, 484,
])
const neutralAir = new Set([260, 338, 226, 245, 458, 405, 478])
export const ninjaShift = (id: number) => id >= 530 && id <= 533
const shiftWindowTicks = 9
// In 9.07 these travelling attacks can cross a standing opponent.
// 240 and 306 take their full step from idle. Linked entries reach
// contact during the incoming blend and keep pushing from that side.
const crossesTarget = (f: Fighter) =>
  [255, 307, 351, 559].includes(f.id) || ninjaShift(f.id) ||
  (edition === '9.07' && [256, 415].includes(f.id) && !f.linkedEntry) ||
  (edition === '9.07' && f.id === 235 && f.link?.target === 236) ||
  f.closePass ||
  ([240, 306].includes(f.id) && !f.linkedEntry) ||
  (f.id === 556 && f.f + f.clip.start > f.clip.hits[0][1])

const swordDrive = (id: number) => id === 271 || id === 276
const wideSweep = (id: number) => [270, 273, 374, 375, 572, 573].includes(id)
// Immobilization is reserved for collision probes in the test harness.
// Gameplay (including practice) always uses the same mobile opponent.
type Probe = 'stationary-test-target'
const rand = Math.random
// Standing-guard sweep at 18/24/30/36/42/48. Some piercing stages
// occur only after the attack has moved beyond the defender.
const guardRange: Record<number, number> = {
  374: 0, 572: 0, 557: 30, 257: 36, 323: 42, 567: 24,
  450: 0, 451: 0, 489: 18, 540: 36, 535: 24,
}
// HP and accumulated damage stay in Meteor's integer units throughout settlement.
export function settleHit(
  attack: number,
  defense: number,
  move: { attackPercent: number; rageDelta: number },
  hp: number,
  rage: number,
  blocked: boolean,
) {
  // 9.07 multiplies the percentage by its single-precision scale before
  // subtracting one. P07 291 truncates +22.99999 to +22, P08 331 gives +130.
  const rate = Math.fround(move.attackPercent * rules.percent)
  const delta = Math.trunc(Math.fround(attack * Math.fround(rate - 1)))
  const potential = Math.max(0, attack + delta - defense)
  const lost = blocked ? 0 : Math.min(hp, potential)
  const gain = Math.floor(
    (rules.rageFactor * (blocked ? potential : lost)) /
      (blocked ? rules.guardDivisor : rules.hitDivisor),
  )
  const after = clamp(rage + gain, 0, rules.rageLimit)
  // Item effects are applied to a surviving, unguarded target after rage from HP loss.
  const effect = !blocked && hp > lost ? move.rageDelta : 0
  return { lost, rage: clamp(after + effect, 0, rules.rageLimit) }
}
function incomingSide(bearing: number) {
  if (Math.abs(bearing) < rules.frontAngle) return 0
  if (Math.abs(bearing) >= rules.backAngle) return 3
  return bearing > 0 ? 1 : 2
}

const sparks = [],
  trails = []
const flashes: { sprite: T.Sprite; track: any; age: number }[] = []
function guardFlash(pos: T.Vector3, track) {
  if (!tex[track.texture]) return
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: tex[track.texture],
      blending: T.CustomBlending,
      blendSrc: T.SrcAlphaFactor,
      blendDst: T.OneFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor,
      depthWrite: false,
      fog: false,
    }),
  )
  sprite.position.copy(pos)
  sprite.scale.set(track.dims[0] * track.keys[0][8], track.dims[1] * track.keys[0][9], 1)
  flashes.push({ sprite, track, age: track.keys[0][0] })
  scene.add(sprite)
}
const sparkGeometry = new T.OctahedronGeometry(1)
const sparkMats = [0xffd288, 0xfffaa6, 0xff6524, 0xb7fcff].map(
  (color) =>
    new T.MeshBasicMaterial({
      color,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
)
function spark(pos, block) {
  for (let i = 0; i < 21; i++) {
    const m = new T.Mesh(sparkGeometry, sparkMats[block ? 3 : i % 3])
    m.position.copy(pos)
    const v = new V(rand() - 0.5, rand() - 0.5, rand() - 0.28).multiplyScalar(100)
    m.lookAt(pos.clone().add(v))
    m.scale.set(0.35, 0.35, 2 + rand() * 3)
    scene.add(m)
    sparks.push({ m, v, t: 0.14 + rand() * 0.3 })
  }
}
export function effects(delta, clear = false) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const flash = flashes[i],
      { sprite, track } = flash
    flash.age += delta
    const k = sample(track, flash.age)
    if (!k || clear) {
      sprite.removeFromParent()
      sprite.material.dispose()
      flashes.splice(i, 1)
    } else {
      sprite.scale.set(track.dims[0] * k[8], track.dims[1] * k[9], 1)
      sprite.material.opacity = k[14]
    }
  }
  for (let list of [sparks, trails])
    for (let j = list.length - 1; j >= 0; j--) {
      const a = list[j]
      if ((a.t -= delta) <= 0 || clear) {
        a.m.removeFromParent()
        if (!a.v) a.m.geometry.dispose()
        list.splice(j, 1)
      } else if (a.duration) {
        a.m.material = a.palette[Math.min(8, Math.floor((a.t / a.duration) * 9))]
      } else if (a.v) {
        a.v.z -= delta * 86
        a.m.position.addScaledVector(a.v, delta)
        a.m.scale.multiplyScalar(1 - delta * 4)
      }
    }
}
function trailMaterials(color: number) {
  return Array.from(
    { length: 9 },
    (_, i) =>
      new T.MeshBasicMaterial({
        color,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.44 * ((i + 1) / 9) ** 1.6,
      }),
  )
}
const palettes = new Map<number, T.MeshBasicMaterial[]>()
function streak(a, b, c, d, color: number, duration: number) {
  if (!palettes.has(color)) palettes.set(color, trailMaterials(color))
  const palette = palettes.get(color)!
  const g = new T.BufferGeometry().setFromPoints([a, b, c, b, d, c])
  const m = new T.Mesh(g, palette.at(-1))
  scene.add(m)
  trails.push({ m, t: duration, duration, palette })
}
function segmentDistance(a, b, p) {
  const v = b.clone().sub(a)
  return v
    .multiplyScalar(clamp(p.clone().sub(a).dot(v) / (v.lengthSq() || 1), 0, 1))
    .add(a)
    .distanceTo(p)
}
// Sample the exported base dummy (XYZ after the two weapon socket tracks).
function baseAt(clip, t: number) {
  const k = Math.min(t, clip.end - clip.start),
    i = Math.floor(k),
    j = Math.ceil(k)
  return new V()
    .fromArray(clip.frames, i * 140 + 137)
    .lerp(new V().fromArray(clip.frames, j * 140 + 137), k - i)
}
// Guard movement in the weapon resources is an authored distance.  The
// defending clip already contains its own root travel, so multiplying that
// travel by guardMove exaggerates the slide (for example 4 becomes 16).
// Normalize the clip's root track to the resource distance and preserve the
// direction encoded by the guard pose.
function guardReactionScale(clip, distance: number) {
  if (distance <= 0) return 0
  const start = baseAt(clip, 0), end = baseAt(clip, clip.end - clip.start)
  const travel = Math.hypot(end.x - start.x, end.y - start.y)
  return travel > 1e-6 ? distance / travel : 0
}
// 465 has a -60 floor marker at key 14. It cannot be used as a
// vertical translation. The standing-jump traces rise for 0.2–0.25 s,
// then descend at the rate of keys 9–12 and accelerate into landing.
function ninjaDiveHeight(clip, t: number) {
  const rise = (baseAt(clip, 9).z - baseAt(clip, 0).z) / 0.3
  const fall = (baseAt(clip, 9).z - baseAt(clip, 12).z) / 0.1
  const down = Math.max(0, t - 0.22)
  return Math.min(t, 0.22) * rise - down * (fall + Math.max(0, down - 0.1) * 240)
}
// The 471 → 479 handoff is 46 units above takeoff in 720 MRC tracks.
// Apply the same scale throughout the ascent, even when no follow-up is queued.
function riseHeight(id: number, frame: number) {
  const clip = data.moves[id]
  const height = Math.max(0, baseAt(clip, frame).z)
  // Hosted pages load attack frames after the initial scene.
  return id === 471 ? (height * 46) / baseAt(clip, clip.exits[0] - clip.start).z : height
}
// Seconds since 563 began and measured 9.07 close-range lift above
// the AMB root. Fade out before the next stance and interpolate back
// to the P07 long entry by 36 units. This also moves the contact rig.
const poleArc = [
  [0, 15], [0.2, 50], [0.4, 42], [0.6, 39], [0.7, 18],
  [0.75, 9], [0.8, 18], [0.85, 20], [0.9, 13], [1, 9], [1.15, 0],
]
// Ground-started attacks with authored vertical translation. Player-initiated
// aerial cuts use the current jump and gravity instead of absolute AMB heights.
const rising = (id: number) =>
  [244, 253, 325, 326, 327, 328, 350, 425, 426, 471, 558].includes(id) ||
  id === 304 ||
  id === 314 ||
  id === 562 ||
  id === 563
const spinning = (id: number) => id === 312 || id === 313
// NextPose.Time replaces the incoming intro on these automatic transitions.
function autoBlendSeconds(id: number) {
  // 351 hands off into a nine-key wind-up. In the 9.07 input sweeps
  // 352 could not branch at +240 ms but did at +302 ms.

  if (edition === '9.07' && id === 351)
    return data.moves[352].intro + data.moves[id].transition + dt
  // The 562 handoff has no incoming intro. In 9 native contacts
  // the 563 slam landed at 835–889 ms. Carry the additional descent
  // on the same clock as the rig, EF volume and input window.
  if (edition === '9.07' && id === 562) return data.moves[id].transition + 5 * dt
  // 374 → 375 also uses NextPose.Time. Without its 100 ms transfer,
  // the last ADW clicks observed during the downswing arrive after key 6850.
  // The median 569 exit is near 1.30 s in 9.07. Include the transfer
  // and four ticks of entry blend with the 1.13 s action.
  if (edition === '9.07' && id === 568) return data.moves[id].transition + 4 * dt
  const useTransfer = id === 293 || (id >= 352 && id <= 363) || (edition === '9.07' && id === 374)
  const transfer = useTransfer ? data.moves[id].transition : 0
  return transfer ? transfer + dt : 0
}
function attackDuration(id: number) {
  return data.moves[id].rates.reduce(
    (seconds, [a, b, rate]) => seconds + (b - a + 1) / (rate * 30),
    0,
  )
}
// Median stage entry (ms since 244) in 196 native 9.07 trials. Round the
// cumulative times once. Rounding every short stage drifts by the last cut.
const taiChiEntry = [
  840, 1200, 1900, 2620, 3386, 3936, 4402, 4904, 5432, 6390, 7124, 7910, 8704, 9350, 10186,
].map((ms) => Math.round(ms / 1000 / dt))
function taiChiStage(id: number) {
  return id >= 350 && id < 364 && edition === '9.07'
}
function automaticSpan(id: number, blend: number) {
  if (taiChiStage(id))
    return (taiChiEntry[id - 349] - taiChiEntry[id - 350]) * dt
  // Median 522 -> 523/524 handoff was 252 ms in 25 MRC sequences.
  // The eight keys up to its exit currently take 178 ms at the POS rate.
  if (edition === '9.07' && id === 522) return attackDuration(id) * (0.25 / (8 / 45))
  return attackDuration(id) + (blend ? blend - data.moves[id].intro : 0)
}
function trackedFrame(clip, seconds: number) {
  for (const [a, b, speed] of clip.rates) {
    const frames = b - a + 1,
      fps = 30 * speed
    if (seconds < frames / fps)
      return Math.min(clip.end - clip.start, a - clip.start + seconds * fps)
    seconds -= frames / fps
  }
  return clip.end - clip.start
}
// Keep locked, travelling sweeps on an arc after passing the victim.
// The first fully bright key sets the radius. Free aim keeps the AMB path.
const firstWave = data.moves[312].fx.AttackWave
const turnRadius = (firstWave.dims[0] * firstWave.keys.find((k) => k[14] === 1)[8]) / 2
export type Input = {
  move: T.Vector3
  moveYaw?: number
  hop?: string
  jumpHeld?: boolean
  jumpAttack?: boolean
  guard?: boolean
  command?: string
  aim?: number
}
export class Fighter {
  locked = true
  private lateralStep = false
  private closeWhirlwind = false
  private verticalJumpAttack = false
  private guidedAscent = false
  private plantedKick = false
  private turningKick = false
  private narrowLink = false
  private recoil = 0
  private poleLift = 0
  private stride = 1
  private jabCarry = 0
  private jabLead = 0
  private dashDelay = 0
  private plantedHammer = false
  private pivotDelay = 0
  private swordRecoil = 0
  private jabExtension = false
  private approach = 0
  private approachStep = 0
  private entryPressure = 0
  private daggerGap = 0
  private closePlant = false
  chaseLift = false
  private passingThrust = false
  private thrustPivot = false
  private thrustRight = false
  private thrustLeft = false
  private driveCarry = 0
  private linkedPlunge = false
  closePass = false
  driving = false
  rig: Rig
  shadow = flat(44, '#000000')
  marker = flat(42, '#fa5522', true)
  p = new V()
  previousPosition = new V()
  face = 0
  private secondHeading = 0
  // Story NPCs keep the authored health ratio while ordinary duels retain
  // the 200 HP browser default. The task controller may set this before reset.
  maxHp = 200
  hpUnits = this.maxHp * rules.hpScale
  get hp() {
    return this.hpUnits / rules.hpScale
  }
  set hp(value: number) {
    this.hpUnits = Math.round(value * rules.hpScale)
  }
  poseFx?: PoseFx
  private lingering?: PoseFx
  private lingeringAge = 0
  spear?: SpearBurst
  bladeFinish?: BladeFinisher
  rage = 0
  jump = 0
  clearance = 0
  vz = 0
  jumps = 0
  private hold = 0
  private shiftWindow = 0
  private jumpAfterShift = false
  private airborneLaunch = false
  private liftChain = false
  private launchLead = reactionBlend
  private launchPeak = 0
  private targetValue = 0
  private recoveryTrack?: ReturnType<typeof reactionTrack>
  private takeoff = 151
  private drift = new V()
  private kickStartAngle = 0
  state = 'idle'
  id = 6
  f = 0
  speed = 30
  time = 0
  span = 0
  roll = new V()
  runSpeed = 0
  runContact = false
  cool = 0
  hits = new Set()
  // A single confirmed transition belongs only to this pose and this window.
  private blendSeconds = 0
  private outgoing?: { restore: () => void; angle: number; frame: number; duration: number }
  // Keep attack frames, EF tracks, sounds and the AMB base on one clock.
  private clipTime(t = this.time) {
    // Keep each POS clip and its effects on the same time base. Input
    // windows still test the authored keys, not a new wall-clock timeout.
    if (taiChiStage(this.id) || (edition === '9.07' && this.id === 522)) {
      const duration = attackDuration(this.id)
      const intro = this.blendSeconds ? this.clip.intro : 0
      if (t >= this.blendSeconds)
        return intro + ((t - this.blendSeconds) * (duration - intro)) / (this.span - this.blendSeconds)
    }
    if (!this.blendSeconds) return t
    const intro = this.clip.intro
    return t < this.blendSeconds ? (t * intro) / this.blendSeconds : t + intro - this.blendSeconds
  }
  // Relative pose key when the command was accepted, before hit stop
  // or the remainder of the outgoing animation advances to the exit.
  link?: { target: number; end: number; prepaid: boolean; early: boolean; frame: number }
  chain = 0
  chainTime = 0
  bladeRotation = new T.Quaternion()
  oldRotation = new T.Quaternion()
  hilt = new V()
  tip = new V()
  oldHilt = new V()
  oldTip = new V()
  edge = new V()
  oldEdge = new V()
  private sensor = new WeaponSensor()
  private leftSensor = new WeaponSensor()
  private leftHilt = new V()
  private oldLeftHilt = new V()
  private leftRotation = new T.Quaternion()
  private oldLeftRotation = new T.Quaternion()
  buffs = new Map<number, { amount: number; frames: number }>()
  bonus(attribute: number) {
    return this.buffs.get(attribute)?.amount ?? 0
  }
  private applyStatus() {
    const buff = this.clip.combat?.status
    if (buff?.frames > 0)
      this.buffs.set(buff.attribute, { amount: buff.amount, frames: buff.frames })
  }
  get label() {
    if (this.wi < 0) return '空手'
    return this.weapon.name + (this.wi === 6 ? '·' + ['持刀', '持枪', '拔刀'][this.rig.form] : '')
  }
  secondHand = false
  get loadout() {
    const other = weapons[this.spare]?.name ?? '空手'
    return this.secondHand ? '副 ' + this.label + ' ／ 主 ' + other : '主 ' + this.label + ' ／ 副 ' + other
  }
  private inContact = false
  private hadWeapon = false
  private closeWave = false
  // Keep the last sphere pulse across the 293 → 294 handoff.
  private sphereReadyAt = -Infinity
  private pulseAt = -Infinity
  private reactionLead = 0
  feignRoll = false
  private clearContact() {
    this.sensor.reset()
    this.leftSensor.reset()
    this.hadWeapon = this.inContact = false
  }
  guardVariant?: number
  private roseToIdle = false
  // Seconds in the current pose. Block stun and the ability to parry
  // another contact end on different native updates.
  private coverUntil = 0
  private guardReadyAt = 0
  reactionScale = 1
  think = 0
  plan = ''
  private observed = ''
  private notice = 0
  lateral = 1
  origin = 0
  strikes = 0
  damageUnits = 0
  get damage() {
    return this.damageUnits / rules.hpScale
  }
  constructor(
    public actor: number,
    public wi: number,
    public enemy: boolean,
    public emit: Function,
    public spare = defaultSpare(wi),
  ) {
    this.rig = new Rig(actor)
    this.rig.equip(wi)
    scene.add(this.rig.group, this.shadow, this.marker)
    this.marker.visible = enemy
    this.marker.material.opacity = 0.35
    this.id = this.rig.idle
  }
  get weapon() {
    return weapons[this.wi]
  }
  // 412/413 draw the reserve on entry. The blow itself is still a
  // knuckle strike, even though the next input uses the drawn weapon.
  private get tigerDraw() {
    return this.id === 412 || this.id === 413
  }
  private tigerKick = false
  get clip() {
    return clipFor(this.actor, this.id)
  }
  get length() {
    // Idle 401 displays the complete personal pose 0, including its return
    // to the first frame. Use its 64-frame cycle instead of truncating at 44.
    const rest = this.id === 401 && this.wi === 6 && !this.rig.form && data.people[this.actor].rest
    if (rest) return rest.end - rest.start
    return this.clip.end - this.clip.start
  }
  get name() {
    return data.names[this.actor]
  }
  get bladeSpin() {
    return this.state === 'attack' && spinning(this.id)
  }
  get castingSpear() {
    return this.state === 'attack' && (this.id === 293 || this.id === 294)
  }
  // Look ahead a few frames so the camera can pull back
  // before the steep first part of the arc. Never lead the descent.
  get bladeViewHeight() {
    if (this.state !== 'attack') return 0
    // Only the two high jumps need the extra camera distance.
    const ahead = this.time + 0.18
    const next = ahead >= this.span && (this.id === 562 || this.id === 313)
    const id = next ? follow[this.id] : this.id
    if (id !== 314 && id !== 562 && id !== 563) return 0
    const clip = data.moves[id]
    return Math.max(
      this.jump,
      baseAt(clip, trackedFrame(clip, next ? ahead - this.span : this.clipTime(ahead))).z,
    )
  }
  get castingUltimate() {
    return this.state === 'attack' && costs[this.origin] === rules.ultimateCost
  }
  get chargingJump() {
    return this.hold > 0
  }
  get free() {
    return ['idle', 'move', 'run', 'guard', 'air', 'land'].includes(this.state)
  }
  dispose() {
    this.lingering?.dispose()
    this.poseFx?.dispose()
    this.spear?.dispose()
    this.bladeFinish?.dispose()
    this.rig.dispose()
    for (const m of [this.shadow, this.marker]) {
      m.removeFromParent()
      m.geometry.dispose()
      m.material.map.dispose()
      m.material.dispose()
    }
  }
  // One-shot restore for speculative online frames. Pose blending and
  // swept contacts depend on the previous skeleton, not just the pose ID.
  // Keep GPU resources out of the snapshot. Effects sample their tracks
  // again in sync() when the corrected frame is executed.
  checkpoint() {
    const r = this.rig
    const { form, last, blend, revision } = r
    const restorePose = r.capturePose()
    const groupPosition = r.group.position.clone()
    const rotation = r.group.rotation.z
    const restoreRight = this.sensor.checkpoint(),
      restoreLeft = this.leftSensor.checkpoint()
    const { wi, id } = this
    const state: object = {
      ...this,
      p: this.p.clone(),
      previousPosition: this.previousPosition.clone(),
      drift: this.drift.clone(),
      roll: this.roll.clone(),
      bladeRotation: this.bladeRotation.clone(),
      oldRotation: this.oldRotation.clone(),
      leftRotation: this.leftRotation.clone(),
      oldLeftRotation: this.oldLeftRotation.clone(),
      hilt: this.hilt.clone(),
      oldHilt: this.oldHilt.clone(),
      tip: this.tip.clone(),
      oldTip: this.oldTip.clone(),
      edge: this.edge.clone(),
      oldEdge: this.oldEdge.clone(),
      leftHilt: this.leftHilt.clone(),
      oldLeftHilt: this.oldLeftHilt.clone(),
      hits: new Set(this.hits),
      buffs: new Map(Array.from(this.buffs, ([k, v]) => [k, { ...v }] as const)),
    }
    const current = this.poseFx?.clip,
      tail = this.lingering?.clip,
      blade = !!this.bladeFinish
    return () => {
      const sameWeapon = r.weapon === wi && r.form === form
      const pose = (old: PoseFx | undefined, clip: any) => {
        if (sameWeapon && old?.clip === clip) return old
        old?.dispose()
        return clip ? new PoseFx(r, clip) : undefined
      }
      if (!sameWeapon) r.equip(wi, form)
      const poseFx = pose(this.poseFx, current),
        lingering = pose(this.lingering, tail)
      let bladeFinish = this.bladeFinish
      if (bladeFinish && (!blade || !sameWeapon || this.id !== id)) {
        bladeFinish.dispose()
        bladeFinish = undefined
      }
      if (blade && !bladeFinish) bladeFinish = new BladeFinisher(r)
      const spear = this.spear
      Object.assign(this, state, { poseFx, lingering, bladeFinish, spear })
      if (spear) spear.root.visible = this.castingSpear
      Object.assign(r, { last, blend, revision })
      r.group.position.copy(groupPosition)
      r.group.rotation.z = rotation
      restorePose()
      r.group.updateMatrixWorld(true)
      restoreRight()
      restoreLeft()
    }
  }
  reset(x, y, face) {
    this.p.set(x, y, floor(x, y))
    this.previousPosition.copy(this.p)
    this.runContact = false
    this.approach = 0
    this.face = face
    this.buffs.clear()
    this.rig.mesh.visible = this.rig.blade.visible = this.rig.leftBlade.visible = true
    if (this.rig.form) this.rig.equip(this.wi)
    this.hp = this.maxHp
    this.rage = 0
    this.hold = this.vz = this.jump = this.jumps = this.cool = 0
    this.drift.set(0, 0, 0)
    this.chain = this.chainTime = this.think = this.damageUnits = this.strikes = 0
    this.plan = this.observed = ''
    this.notice = 0
    this.start('idle', this.rig.idle)
    this.sync(true)
  }
  respawn(other?: Fighter) {
    // The first twelve SN06 waypoints run around the arena rim. Avoid
    // both the opponent and the spot where this fighter just fell.
    let score = -Infinity
    let spawn: number[] | undefined
    for (const point of data.waypoints.slice(0, 12)) {
      const [x, y] = point
      if (!Number.isFinite(floor(x, y))) continue
      const distance = Math.min(
        other ? Math.hypot(x - other.p.x, y - other.p.y) : Infinity,
        Math.hypot(x - this.p.x, y - this.p.y),
      )
      if (distance > score) {
        score = distance
        spawn = point
      }
    }
    if (!spawn) throw Error('四方阵缺少可用的边缘出生点')
    const [x, y] = spawn
    const [cx, cy] = data.waypoints[12]
    const target = other?.p ?? new V(cx, cy, 0)
    this.reset(x, y, Math.atan2(target.x - x, target.y - y))
  }
  start(state, id, speed = 30, duration = 0, targetValue = 0, source = 0) {
    if (state !== 'air') this.shiftWindow = 0
    this.jumpAfterShift = false
    // The immediate hanging kick off either draw did 20 internal HP
    // against a spear in 9.07. An independent ninja 461 did 25.
    this.tigerKick = this.tigerDraw && id === 461 && state === 'attack'
    this.feignRoll = state === 'roll' && this.state === 'feign'
    this.targetValue = targetValue
    this.recoveryTrack = undefined
    if (state === 'attack' && this.wi === 6) {
      const form = [430, 448].includes(id)
        ? 1
        : [431, 441, 451].includes(id)
          ? 2
          : [440, 447].includes(id)
            ? 0
            : this.rig.form
      if (this.rig.form !== form) {
        this.rig.equip(this.wi, form)
        this.clearContact()
      }
    }
    if (id === 338) this.kickStartAngle = this.rig.group.rotation.z
    if (this.id !== 562 || id !== 563) this.poleLift = 0
    const launcher = this.id === 253 || this.id === 471
    this.liftChain =
      state === 'attack' &&
      airPose(id) &&
      ((launcher && this.jump > 0) || (this.liftChain && this.jumps > 0))
    // A launcher can also finish without a follow-up. Its landing pose
    // begins in the air, at exactly the height of the last authored key.
    if (
      state === 'attack' &&
      launcher &&
      this.jump > 0 &&
      (airPose(id) || id === follow[this.id])
    ) {
      this.jumps = 1
      this.takeoff = rules.jump.poses[0]
      this.drift.set(0, 0, 0)
      // 479 carries the rising velocity into its 100 ms blend. 465
      // and the dagger cuts already slow down as their blend starts.
      this.vz =
        this.id === 471 && id === 479
          ? (this.jump - riseHeight(this.id, Math.max(0, this.f - 1))) * this.speed
          : 0
    } else if (rising(this.id) || spinning(this.id) || rising(id) || spinning(id)) {
      this.vz = this.jumps = 0
      this.jump = rising(id) ? riseHeight(id, 0) + this.poleLift * 15 : 0
    }
    // A new reaction interrupts the old lift except on the 100 → 118 handoff.
    if (state !== 'launch' && ((this.id === 100 && id !== this.clip.recovery) || this.id === 118))
      this.jump = this.vz = this.jumps = 0
    if (id === 100) {
      this.launchLead = reactionBlend + (source === 356 ? 2 / 30 : 0)
      this.launchPeak = launchPeaks[source] ?? 0
      this.vz = this.jumps = 0
      this.jump = this.launchPeak ? 0 : baseAt(data.moves[id], 0).z
    }
    if (state === 'attack' && ((id >= 310 && id <= 314) || id === 331)) {
      this.bladeFinish ??= new BladeFinisher(this.rig)
    } else if (this.bladeFinish) {
      this.bladeFinish.dispose()
      this.bladeFinish = undefined
    }
    if (state === 'attack' && (id === 293 || id === 294)) {
      this.spear ??= new SpearBurst()
    } else if (this.spear) this.spear.root.visible = false
    this.lingering?.dispose()
    this.lingering = undefined
    // The 372 shock wave stays active at 2.20–2.77 s, across the
    // transition into 373. Like 326 and 456 it owns the effect queried
    // by the next action. Keep its elapsed time and world origin.
    if (
      state === 'attack' &&
      ((this.id === 326 && id === 327) ||
        (this.id === 372 && id === 373) ||
        (this.id === 456 && id === 487))
    ) {
      this.lingering = this.poseFx
      this.lingeringAge = this.clipTime()
    } else this.poseFx?.dispose()
    this.poseFx = undefined
    if (state === 'attack' && data.moves[id].rates) {
      const clip = data.moves[id]
      if (clip.layers.length && !clip.fx) this.poseFx = new PoseFx(this.rig, clip)
      speed = 30
      duration = attackDuration(id)
      // The draw can still link at +509/516 ms. Keep the final key
      // for one more simulation tick, including with an empty reserve.
      if (edition === '9.07' && (id === 412 || id === 413)) duration += dt
      // Last POS key of the shift, before the trailing blend hold.
      if (this.jumps && ninjaShift(id)) duration -= 1 / (30 * clip.rates.at(-1)[2])
    }
    this.blendSeconds = 0
    this.outgoing = undefined
    this.runSpeed = 0
    this.link = undefined
    // Each new ACT thrust has its own contact. A wrist still intersecting
    // the shaft during the draw-back must not cancel the next stab.
    const stab = id >= 279 && id <= 281
    if (state !== 'attack' || this.state !== 'attack' || stab) this.clearContact()
    this.airborneLaunch = state === 'launch' && this.jumps > 0
    this.roseToIdle = this.state === 'rise' && state === 'idle'
    if (state !== 'guard' || this.state !== 'block') this.guardReadyAt = 0
    this.state = state
    if (!this.free) this.hold = 0
    this.id = id
    // Brief direction taps can produce horizontal drift even when the
    // jump starts from rest. Keep that momentum, without applying the
    // full free-jump ascent a second time over a tracked vertical move.
    this.guidedAscent = state === 'attack' && !this.liftChain &&
      this.jumps > 0 && this.vz >= 0 && this.drift.lengthSq() <= 88 ** 2 &&
      [228, 235, 282, 298, 318, 410, 446, 465].includes(id)
    this.verticalJumpAttack = state === 'attack' && this.jumps > 0 && this.drift.lengthSq() < 1
    this.closePlant = false
    this.plantedKick = this.turningKick = false
    this.narrowLink = false
    this.recoil = 0
    this.stride = 1
    this.dashDelay = this.jabLead = this.jabCarry = this.pivotDelay = this.swordRecoil = 0
    this.plantedHammer = false
    this.jabExtension = false
    this.approachStep = 0
    this.entryPressure = 0
    this.closeWhirlwind = false
    this.passingThrust = this.thrustPivot = this.thrustRight = this.thrustLeft = false
    this.linkedPlunge = false
    this.driveCarry = 0
    this.chaseLift = this.closePass = this.driving = this.lateralStep = false
    this.secondHeading = this.face
    this.speed = speed
    this.f = this.time = 0
    const fall =
      state === 'launch' ||
      state === 'down' ||
      state === 'rise' ||
      id === 100 ||
      (state === 'hurt' && [102, 114, 115].includes(id))
    if (fall) this.speed = (this.clip.speed ?? 1) * 30
    this.span =
      duration || (fall ? (this.length + 1) / this.speed + reactionBlend : this.length / speed)
    if (state === 'hop') {
      // MRC 174 has about 100 ms of anticipation and nine 30 Hz keys.
      // Start at the second keydown, without an extra keyboard delay.
      this.span = reactionBlend + (this.length + 1) / speed
      this.outgoing = {
        restore: this.rig.capturePose(),
        angle: this.rig.group.rotation.z,
        frame: 0,
        duration: reactionBlend,
      }
    }
    this.reactionLead =
      state === 'launch' || state === 'down' || state === 'hop' ? reactionBlend : 0
    // In the four 9.07 recovery rolls the root stays near the contact
    // for the opening blend (178 travels ~8.5 units after 150 ms).
    if (state === 'roll' || state === 'feign') {
      this.reactionLead = reactionBlend
      this.span += reactionBlend
      // The 9.07 get-up roll starts moving one tick later than a fall.
      // First different pose at 634/688/684/689 ms (176 through 179).
      // Do not extend a feigned-death roll or the double-tap dodge.
      if (state === 'roll' && edition === '9.07' && !this.feignRoll) {
        this.reactionLead = 7 * dt
        this.span = (id === 176 ? 38 : 41) * dt
      }
    }
    if (state === 'hurt' && reactionLoops[id]) {
      this.recoveryTrack = reactionTrack(id, this.length, targetValue)
      this.reactionLead = reactionBlend
      this.span = reactionBlend + this.recoveryTrack.seconds
      // The shortest 90–94 reactions return to guard at 395–398 ms
      // in 2,475 replay samples. Keep the final key for a full tick.
      if (id >= 90 && id <= 94) {
        if (targetValue <= 0.2) this.span += dt
        // MRC measures the visible reaction. An actual HP debit precedes
        // that pose. Across 578 short-stun 9.07 trials the median from
        // damage to idle was 511 ms. Densely sampled guard trials gave
        // ~520 ms to guard, including the transition back out.
        // Keep the measured root push and hold the last key through exit.
        if (source && edition === '9.07') this.span += reactionBlend
      } else if (source && edition === '9.07' && (id === 109 || id === 110)) {
        // HP to actionable pose (TargetValue 0): 1522 / 955 ms.
        // Preserve the authored loop count, including longer stuns.
        this.span += 8 * dt
      }
    }
    this.closeWave = false
    this.sphereReadyAt = -Infinity
    this.pulseAt = -Infinity
    this.hits.clear()
  }
  sync(instant = false, visuals = true) {
    const g = this.rig.group
    g.position.copy(this.p)
    // During the two spinning jumps the b bone already contains the lift.
    // Applying it again to the group would double the displacement.
    const lift = this.bladeSpin ? 0 : this.jump
    g.position.z += lift + 0.35
    g.rotation.z = Math.PI - this.face
    let poseFrame = this.f
    if (this.id === 338 && !instant) {
      const [first, last] = this.clip.hits[0]
      const frame = this.clip.start + this.f
      if (frame < first) {
        // Aim is already resolved. Turn the model during wind-up and reach
        // the exact strike orientation before testing the kicking foot.
        const u = this.f / (first - this.clip.start)
        g.rotation.z =
          this.kickStartAngle + diff(g.rotation.z, this.kickStartAngle) * u * u * (3 - 2 * u)
      } else if (this.jumps && frame > last + 1) {
        // The last two recovery keys retract the leg. Spread them over the
        // remaining flight instead of holding the final pose until landing.
        const from = last + 1 - this.clip.start
        const elapsed = this.time - (from * this.span) / (this.length + 1)
        const gravity = rules.jump.gravity
        const remaining = (this.vz + Math.sqrt(this.vz ** 2 + 2 * gravity * this.jump)) / gravity
        poseFrame = from + (this.length - from) * (elapsed / (elapsed + remaining))
      }
    }
    const link = this.outgoing
    if (link && this.time < link.duration && !instant) {
      // NextPose blends directly into the next Action. The opening Blend
      // keys are for a fresh attack and would pull the weapon back to idle.
      const u = this.time / link.duration
      const weight = u * u * (3 - 2 * u)
      g.rotation.z = link.angle + diff(g.rotation.z, link.angle) * weight
      link.restore()
      this.rig.pose(this.id, link.frame, dt, true, weight)
    } else {
      this.rig.pose(
        this.id,
        poseFrame,
        dt,
        instant || !!link || !!this.bladeFinish || this.id === 294 || this.id === 375,
      )
      this.outgoing = undefined
    }
    // During rollback, hit volumes need their transforms. The display-only
    // particle emitters can be sampled directly on the next presented tick.
    this.lingering?.update(this.lingeringAge + this.clipTime(), visuals)
    const sphereLift = edition === '9.07' && this.id === 244 ? this.jump : 0
    this.poseFx?.update(this.clipTime(), visuals, sphereLift)
    this.bladeFinish?.update(this.id, this.clipTime(), visuals)
    // Use the animated feet for the shadow even on attacks whose base is flat.
    this.clearance = this.state === 'attack' ? lift + this.rig.soleHeight : this.jump
    if (this.bladeSpin) this.jump = this.clearance
    if (this.rig.model?.left) {
      this.oldLeftRotation.copy(this.leftRotation)
      this.oldLeftHilt.copy(this.leftHilt)
      this.leftRotation.setFromRotationMatrix(this.rig.leftBlade.matrixWorld)
      this.leftHilt.setFromMatrixPosition(this.rig.leftBlade.matrixWorld)
      if (instant) {
        this.oldLeftHilt.copy(this.leftHilt)
        this.oldLeftRotation.copy(this.leftRotation)
      }
    }
    this.oldRotation.copy(this.bladeRotation)
    this.bladeRotation.setFromRotationMatrix(this.rig.blade.matrixWorld)
    this.oldHilt.copy(this.hilt)
    this.oldTip.copy(this.tip)
    this.hilt.setFromMatrixPosition(this.rig.blade.matrixWorld)
    this.tip.setFromMatrixPosition(this.rig.tip.matrixWorld)
    this.oldEdge.copy(this.edge)
    this.edge.set(-0.003, -20.317, 0).applyMatrix4(this.rig.blade.matrixWorld)
    if (this.spear && this.castingSpear)
      this.spear.update(
        this.id,
        this.clipTime(),
        g.position,
        this.face,
        new V().setFromMatrixPosition(this.rig.bones[0].matrixWorld),
      )
    this.shadow.position.copy(this.p)
    this.shadow.position.z += 0.52
    const shadowScale = 1 / (1 + this.clearance * 0.016)
    this.shadow.scale.set(shadowScale, 0.71 * shadowScale, 1)
    this.shadow.material.opacity = clamp(0.94 / (1 + this.clearance * 0.05), 0.22, 0.94)
    this.marker.position.copy(this.shadow.position)
    this.marker.position.z += 0.04
  }
  move(v) {
    let x = this.p.x + v.x,
      y = this.p.y + v.y
    if (!isFinite(floor(x, y))) {
      if (isFinite(floor(x, this.p.y))) y = this.p.y
      else x = this.p.x
    }
    let z = floor(x, y)
    if (Number.isFinite(z) && Math.abs(z - this.p.z) < 15) this.p.set(x, y, z)
  }
  private drawReserve() {
    if (this.spare < 0) return
    const old = this.wi
    this.wi = this.spare
    this.spare = old
    this.secondHand = !this.secondHand
    this.rig.equip(this.wi)
    this.clearContact()
    this.emit('sound', 'changewp')
  }
  canPickUp(wi: number) {
    return this.hp > 0 && this.spare < 0 && this.wi !== wi
  }
  equip(action = 'switch') {
    if (action === 'drop') {
      if (this.spare < 0 || !this.hp) return
      const wi = this.spare
      this.spare = -1
      this.emit('drop', { wi, point: this.p.clone(), face: this.face, height: this.jump })
      return
    }
    if (!this.free) return
    const airborne = !!this.jumps || this.jump > 0
    this.chain = this.chainTime = 0
    // POS 24 has a one-key loop at the handover, even with no reserve.
    if (airborne) this.start('switch', 36, 30, 0.38)
    else this.start('switch', 24, 60, 0.7)
  }
  get prone() {
    return this.state === 'feign' || (this.state === 'down' && !!rules.rise[this.id])
  }
  get riseIn() {
    return this.targetValue + reactionBlend + 1 / 30 + dt - this.time
  }
  get linkedEntry() {
    return !!this.blendSeconds
  }
  // A linked pose without opening Blend keys still spends NextPose.Time
  // moving to key zero. Do not hit or accept the next input during that blend.
  get enteringAction() {
    return !this.clip.intro && this.time + 1e-8 < this.blendSeconds
  }
  get branchKey() {
    // 304 accepts the opening crossing observed in the 9.07.16 archive.
    // Keep the closing key and active damage frames unchanged.
    if (this.id === 304 && edition === '9.07' && this.linkedEntry &&
        this.f + this.clip.start < this.clip.chain[0][0])
      return this.f + this.speed * dt
    // 304 accepted SSW 685 ms after handoff in a 9.07.16 capture.
    // Include the tick crossing the opening key. Keep the closing
    // key, active damage frames and standalone 304 clock unchanged.
    if (this.id === 304 && edition === '9.07' && this.linkedEntry &&
        this.f + this.clip.start < this.clip.chain[0][0])
      return this.f + this.speed * dt
    // The 375 branch trails the impact clock. The VM accepted ADW at
    // +471 and +476 ms but often rejected it in the first 200 ms.
    // Delay the branch alone so the slam still hits a moving target.
    const landing = this.id === 375 && edition === '9.07' && this.blendSeconds > 0
    return landing ? trackedFrame(this.clip, this.clipTime(this.time - 2 * dt)) : this.f
  }
  get groundedAirAttack() {
    // The ACT group can also contain a ground continuation (235 → 236,
    // 282 → 283). Only airborne branches lose their window on touchdown.
    return this.state === 'attack' &&
      (!this.jumps || (this.jump <= 0 && this.vz <= 0)) &&
      (ninjaShift(this.id) || (landingPoses.has(follow[this.id]) && airPose(this.id)))
  }
  get linkWindow() {
    const frame = Math.floor(this.clip.start + this.branchKey + 1e-6)
    return (
      this.state === 'attack' &&
      !this.groundedAirAttack &&
      !this.enteringAction &&
      // NextPose.End is inclusive, but the instant after the final
      // authored key is outside the pose, even if dt has rounded down.
      this.time + 1e-8 < this.span &&
      this.clip.chain.find(([a, b]) => frame >= a && frame <= b)
    )
  }
  request(cmd: string) {
    if (direct(cmd)) return entry(Number(cmd.slice(1)))
    if (this.wi === 6) {
      if (cmd === 'light') return formLight[this.rig.form]
      if (cmd === 'heavy') return [438, 445, 450][this.rig.form]
      if (cmd === 'thrust') return [430, 443, 449][this.rig.form]
    }
    if (cmd === 'light') return this.weapon.light[0]
    return this.weapon[cmd] as number
  }
  attack(cmd, other, aim, linked?: number, prepaid = false, early = false, commit?: number) {
    if (this.wi < 0) return
    const w = this.weapon
    if (this.jumps && cmd === 'ult' && !linked) return
    const chosen = direct(cmd) ? Number(cmd.slice(1)) : 0
    const id = linked || chosen || (this.jumps ? w.air : this.request(cmd))
    if (!id) return
    // Directional commands and AI pay for the resolved pose once.
    const cost = prepaid ? 0 : costs[entry(id)] || 0
    if (this.rage < cost) {
      if (!this.enemy) this.emit('tech', '需要 ' + cost + ' 怒气')
      return
    }
    if (cost === rules.ultimateCost) this.rage = 0
    else this.rage -= cost
    const delta = other.p.clone().sub(this.p)
    // A direct 556 holds the input heading. Snapping to the centre line
    // eliminates the side pass even for an off-axis approach.
    this.face =
      this.locked &&
      (id !== 556 || linked) &&
      delta.length() < w.range + 40 &&
      Math.abs(diff(angle(delta), aim)) < 1.3
        ? angle(delta)
        : aim
    this.origin = entry(id)
    if (this.bonus(10) && id !== 535) this.buffs.delete(10)
    // P07's planted opener turns back. During a 9.07 back hop the
    // rig already turns on the retreat. Another half turn hits at
    // 617 ms instead of the forward thrust measured at 1016 ms.
    if (this.locked && id === 287 && !linked && (edition !== '9.07' || this.state !== 'hop'))
      this.face += Math.PI
    if (cost) {
      this.emit('note', this.name + ' · ' + names[id])
    }
    // A paid link also completes the preceding status move. For example
    // 489 -> 411 uses the +40 attack modifier even when 489 missed.
    if (linked && edition === '9.07') this.applyStatus()
    if (!this.enemy) this.emit('tech', (names[id] || w.name) + '  ·  ' + id)
    let transition = linked ? this.clip.transition : 0
    if (edition === '9.07' && transition && !this.jumps) {
      transition += linkDelay(this.id, id) + (handoffTicks[this.id]?.[id] ?? 0) * dt
      // A quick draw carries its first step into 443. The measured
      // second contact was at 926 ms instead of the full 1033 ms.
      if (this.id === 442 && id === 443 && this.approachStep && commit != null)
        transition -= 7 * dt * clamp((commit - 4) * 2, 0, 1)
      // Early 230 cancels leave the support foot behind the short jab.
      // 232 to 233 contact gaps in the VM straddled the guard recovery
      // by a few ticks. Apply the overlap only to that jab chain.
      if (this.id === 232 && id === 233 && this.jabExtension)
        transition += 3 * dt * this.jabLead
      // The pivot can overlap up to four ticks of the 272 blend. A
      // late jab and a turn after key 12.5 leave less time to overlap.
      if (this.id === 263 && id === 272 && commit != null)
        transition -= dt * clamp((commit - 12) * 4, 0, 4) *
          (1 - this.pivotDelay * clamp((commit - 12.5) * 2, 0, 1))
      // The pursuit still overlaps one tick during the active cut
      // (keys 13–15). Only after that does the full draw take over.
      if (this.id === 304 && id === 565 && commit != null) {
        const [first, last] = this.clip.hits[0]
        const lead = clamp((first - this.clip.start + 0.5 - commit) * 2, 0, 1)
        const carry = clamp((last - this.clip.start - commit) * 2, 0, 1)
        transition -= dt * (lead + carry)
      }
      // The back hop carries into the descending swing. With planted
      // feet, 566 made contact later at the end of the defender's rise.
      if (this.id === 321 && id === 566 && commit != null)
        transition += dt * (this.plantedHammer ? 10 : -clamp((29 - commit) * 8, 0, 4))
    }
    // Native follow-up contacts at 980–982 ms and 1122 ms. The
    // 226 handoff also needs to work outside the grounded branch.
    if (edition === '9.07' && transition &&
        ((this.id === 226 && id === 235) || (this.id === 463 && id === 466)))
      transition += 7 * dt
    if (edition === '9.07' && this.id === 266 && id === 560 && this.entryPressure && this.hits.size)
      transition += 8 * dt
    if (edition === '9.07' && this.id === 263 && id === 560 && this.hits.size) {
      // Allow the draw to overlap the pivot from 262 if committed
      // before the last three keys leading into 263 contact. Without
      // the pivot the draw itself took about 600 ms in 9.07 captures.
      const impact = this.clip.hits[0][0] - this.clip.start
      const overlap = clamp((impact - 3 - (commit ?? impact)) * 2, 0, 1)
      transition += (8 - 6 * this.pivotDelay * overlap) * dt
    }
    // The crossover delays the turn into 560 around keys 6–7.
    // A moving thrust already has momentum. The earliest commitment
    // and the planted step at key 7.5 both retain the ordinary blend.
    if (edition === '9.07' && this.id === 266 && id === 560 && this.closePass && commit != null)
      transition += (this.approachStep ? 3 : 8) * dt * clamp((7.5 - commit) * 2, 0, 1) *
        clamp(commit - 5.5, 0, 1)
    // The side pass holds its entry heading after the opening jab or its extension.
    // In the 36-unit trials the opponent slips clear of the sweep.
    const lateralLink = edition === '9.07' && (this.id === 230 || this.id === 232) && id === 238
    const moving = edition === '9.07' && this.locked && !linked && this.approach > 0
    const pursuing = edition === '9.07' && this.locked && !!linked
    const source = this.id
    const jabLead = edition === '9.07' && source === 230 && id === 231 && commit != null
      ? clamp(6 - commit, 0, 1)
      : source === 231 && id === 232 ? this.jabLead : 0
    // A full backstep can cross before 300's late plant even without the
    // accelerated dash. Preserve the heading from that crossing into 572.
    const runningSpin = source === 300 && (this.stride > 1 ||
      (this.closePass && this.approachStep >= 3 && commit != null && commit < 26))
    // Preserve the initial footwork only for an immediate stance change.
    const immediateDraw = edition === '9.07' && this.locked && id === 442 && this.state === 'idle' && this.time < 3 * dt
    const advancingThrust = source === 266 && this.approachStep > 0
    const checked = source === 299 && this.approachStep > 0
    // Retain momentum through the third cut. A deep entry (including
    // the 19.6-unit roll capture) never checks the opening step.
    const followStride = source === 297 ? this.stride : 1
    const hammerPlant = edition === '9.07' && id === 321 && this.state !== 'hop'
    // A short neutral pause after running leaves the blade planted.
    // In the 95 ms approach tests, the first 560 sweep arrived over
    // half a second after the handoff on all three late follow-ups.
    const plantedThrust = edition === '9.07' && this.locked && id === 266 &&
      this.state === 'idle' && this.time >= 3 * dt && !this.jumps && delta.length() < 24
    const driveTicks = edition === '9.07' && this.state === 'hop' && id === 275
      ? this.time / dt : 0
    // After key 12 the root of 299 has already taken the recoil step.
    const retreat = source === 299 && !early && this.recoil > 0 && (commit ?? 0) < 12
    const falling = other.state === 'launch' || other.state === 'down'
    this.start('attack', id)
    // With W held, the native dagger 245 cut starts a few units lower than
    // the free-jump parabola. Preserve the horizontal run impulse and only
    // remove the measured vertical offset. This aligns the 120/150/200 ms
    // samples without turning a moving jump into a grounded attack.
    if (this.wi === 4 && id === 245 && this.jumps > 0 && this.drift.lengthSq() > 1)
      this.jump = Math.max(0, this.jump - 4.5)
    this.jabLead = jabLead
    if (immediateDraw) this.approachStep = 1
    this.plantedHammer = hammerPlant
    this.swordRecoil = clamp(driveTicks - 3, 0, 1)
    this.driveCarry = Math.max(0, driveTicks - 1)
    if (plantedThrust) this.entryPressure = 1
    this.linkedPlunge = edition === '9.07' && id === 235 && source === 226 && !!linked
    // The lateral cut can carry recoil from an early confirmed thrust.
    // Keep the unbranched arc until the next spin has been requested.
    if (pursuing && id === 273 && source === 266 && other.id === 90 && commit != null) {
      this.swordRecoil = clamp(8.5 - commit, 0, 1.5)
      if (advancingThrust) this.approachStep = clamp((9 - commit) * 2, 0, 1)
    }
    if (edition === '9.07' && id === 263 && source === 262)
      this.pivotDelay = clamp((commit ?? 0) - 7, 0, 1)
    if (this.tigerDraw && this.wi === 7) this.drawReserve()
    const distance = Math.hypot(delta.x, delta.y)
    // A close-range entry shortens the opening step. Blend back to
    // the travelling step for the 36- and 54-unit starts.
    if (edition === '9.07' && this.locked && (id === 230 || id === 275))
      this.entryPressure = clamp((36 - distance) / 12, 0, 1)
    // A backstep to 27.4 units already allows a clean return past
    // the target (307 → 299). Only a point-blank dash carries the
    // extra forward impulse into the crossover.
    if (edition === '9.07' && this.locked && id === 306 && !linked)
      this.entryPressure = clamp((27 - distance) / 3, 0, 1)
    if (edition === '9.07' && id === 562 && this.locked)
      this.poleLift = clamp((36 - distance) / 10, 0, 1)
    if (edition === '9.07' && !linked && (id === 299 || id === 432)) {
      // At a 24-unit spawn the attacking foot settles ~14 (299)
      // or ~6 (432) units ahead. Fade the reaction out by 36.
      // A deep 299 already crossing the target at ~20 units keeps
      // its stride. The onset between the two measured ranges is approximate.
      const step = id === 299 ? (moving ? 20 : 16 * clamp((distance - 20) / 3, 0, 1)) : 8
      const pressure = clamp((36 - distance) / 12, 0, 1)
      this.recoil = pressure * step
      if (moving && id === 299) this.approachStep = pressure * 24
    }
    // A zero-duration NextPose (e.g. 354) is still a link. At 24 units
    // 309 travels past the opponent, while 300 drives both bodies.
    // Crossover distances between the near and far samples are estimates.
    // At frontal contact (16) retain the close sweep. Above the roughly
    // 22-unit standing separation, the opening step keeps its initial axis.
    // The kick can vault a standing opponent. Against a target still
    // rising or falling from an uppercut, keep pushing on the near side.
    this.chaseLift = id === 292 && (other.id === 100 || other.id === 118)
    this.lateralStep = lateralLink || (!linked && (id === 237 || id === 238) && distance >= 22)
    this.daggerGap = (id === 255 || id === 249) ? distance : 0
    this.closePlant = id === 282 && !linked && distance < 31 &&
      (this.verticalJumpAttack || (edition === '9.07' && this.guidedAscent))
    // Only the 231 continuation is a short hand thrust. All ten
    // recorded entries from the end of the 355 spin landed the
    // travelling 232 at full reach.
    this.jabExtension = pursuing && source === 231 && id === 232
    this.turningKick = pursuing && id === 249 && source === 248 && early
    this.plantedKick = edition === '9.07' && id === 249 && linked && distance >= 27
    // A backstep before 300 leaves room for the dash to cross.
    // In the 298 pursuit the roots pass each other before key 18.
    // The distance bands interpolate the measured near and far starts.
    this.closePass =
      (id === 309 && ((!linked && distance < 28) || (pursuing && falling && distance < 60))) ||
      (moving && id === 300 && distance > 25 && distance < 31)
    // Carry the approach into a locked thrust or dagger chase.
    if (moving && (id === 300 || id === 438 || id === 266 || id === 302)) this.approachStep = this.approach
    if (moving && id === 370) this.stride = 1.45
    if (pursuing) {
      // A close jab plants the foot. Keep the reach of the travelling
      // jab when the preceding step leaves more than a body length.
      this.narrowLink = (id === 231 && distance <= 19) ||
        (id === 413 && source === 409) || (id === 438 && source === 432)
      // A draw requested after the jab lands starts on the planted foot.
      if (id === 413 && source === 409) this.stride = early ? 25 / 30 : 0.64
      // An early kick after the returning thrust checks its step
      // over keys 19–21. Preserve the full run after a shaft hit.
      if (id === 292 && source === 287 && other.id === 98 && commit != null)
        this.stride = 0.57 + clamp((commit - 19) / 2, 0, 1) * 0.43
      // Close jabs settle around key 6. An off-centre handoff can
      // carry more of the first thrust into the next push.
      if (id === 231 && source === 230 && commit != null && commit > 4.5 && commit <= 7 + 1e-6)
        this.jabCarry = 0.8 * clamp(Math.abs(commit - 6), 0, 1)
      // On the return from the crossover the normal cut takes a short
      // step. The VM kept about 38–55 units between the two roots.
      if (id === 295 && source === 307 && other.id === 99) this.stride = 0.25
      // A dash confirmed during the launch winds up longer. Earlier
      // inputs and late pursuits retain the running approach.
      if (id === 306 && source === 298 && falling && commit != null) {
        const [lo, hi] = data.moves[298].hits[0]
        const key = data.moves[298].start + commit
        this.dashDelay = 4.5 * clamp(Math.min(key - lo, hi + 0.5 - key), 0, 1)
      }
      if (id === 297 && retreat) this.stride = 0.5
      if (id === 309) {
        if (this.closePass) this.stride = 1.16
        // The earlier pursuit carries the last part of the run. Once
        // the recoil finishes, the shorter stride leaves a gap.
        else if (source === 299 && distance > 112 && !checked) this.stride = 0.85
        else if (checked && distance > 112)
          this.stride = 0.86 + 0.18 * clamp(16.5 - (commit ?? 17), 0, 1)
        else if (distance > 85 && (other.prone || other.id === 96)) this.stride = followStride
      }
      if (id === 433) this.stride = early ? 1.45 : 0.75
      // A launch from the airborne kick leaves a shorter advancing
      // step than a grounded kick or a missed dive.
      if (id === 472 && source === 465 && other.id === 103) this.stride = 0.72
      if (id === 471 && other.id === 91) this.stride = 0.65
    }
    // A prone opponent can roll through the spin. In the 304 → 374
    // trace the original holds the entry heading until the closing cut.
    this.closeWhirlwind = edition === '9.07' && (
      (id === 374 && (distance < 28 || (!!linked && other.prone))) ||
      (pursuing && id === 572 && runningSpin && distance >= 34)
    )
    this.driving =
      (!linked && id === 300 && !this.closePass && distance < 31) || id === 466 || (id === 285 && distance < 25)
    if (transition) {
      this.blendSeconds = transition
      this.span += transition - this.clip.intro
      // A few moves begin hitting within Blend itself. Finish interpolating
      // before their first active frame, preserving the original hit path.
      const clip = this.clip
      const frame = Math.max(
        0,
        Math.min(trackedFrame(clip, clip.intro), ...clip.hits.map(([n]) => n - clip.start)),
      )
      let seconds = 0
      for (const [start, end, speed] of clip.rates) {
        seconds += clamp(frame + clip.start - start, 0, end - start + 1) / (30 * speed)
      }
      if (!clip.intro || seconds > 0)
        this.outgoing = {
          restore: this.rig.capturePose(),
          angle: this.rig.group.rotation.z,
          frame,
          duration: clip.intro ? (transition * seconds) / clip.intro : transition,
        }
    }
  }
  tick(input: Input, other: Fighter) {
    for (const [key, buff] of this.buffs) if (--buff.frames <= 0) this.buffs.delete(key)
    const visible = !this.bonus(10)
    this.rig.mesh.visible = visible
    this.rig.blade.visible = this.rig.leftBlade.visible = visible
    this.previousPosition.copy(this.p)
    // Direction taps commonly end one or two ticks before the click.
    // Retain the last grounded step through that short neutral interval.
    if (this.state === 'run' || this.state === 'move') this.approach = 3
    else if (this.state !== 'idle') this.approach = 0
    else if (this.approach) this.approach--
    const move = input.move,
      dist = move.length(),
      aim = input.aim ?? this.face
    let cmd = input.command
    // Holding defense takes priority over every new ground command. The
    // original client keeps the defender planted and does not buffer an
    // attack, switch, dodge or burst behind the guard input.
    const defending = this.wi >= 0 && input.guard && !this.jumps && !this.prone
    if (defending) cmd = ''
    // HITATTACK bypasses both hit recovery and the ordinary link window.
    if (cmd === 'burst') {
      if (this.hp > 0 && this.rage >= 60 && this.id !== 367) {
        this.rage -= 60
        this.origin = 367
        this.chain = this.chainTime = 0
        this.buffs.delete(10)
        this.start('attack', 367)
        if (this.jump > 0) this.jumps = 1
        if (!this.enemy) this.emit('tech', '气爆 · 367')
        return
      }
      if (!this.enemy && this.rage < 60) this.emit('tech', '气爆需要 60 怒气')
      cmd = ''
    }
    // G does not interrupt a running step, attack or draw animation.
    if (cmd === 'drop') {
      this.equip(cmd)
      cmd = ''
    }
    this.cool -= dt
    this.chainTime -= dt
    // Single-frame 112/113 are held until a recovery input. Do not
    // forward that same button as a queued attack on the next tick.
    if (this.prone) {
      // 112/113 start their own hold after flight. In the 9.07 recordings
      // the first rise or roll clusters around TargetValue + 150 ms.
      this.time += dt
      const feigning = this.state === 'feign'
      if (feigning) {
        // 117 stays on its last key until an explicit recovery. It can
        // roll early, even while the character is still falling.
        const prev = this.f
        this.f = clamp((this.time - reactionBlend) * this.speed, 0, this.length)
        const travel = baseAt(this.clip, this.f).sub(baseAt(this.clip, prev)).setZ(0)
        this.move(travel.applyAxisAngle(new V(0, 0, 1), Math.PI - this.face))
      }
      if (this.riseIn > 1e-8) return
      if (dist || cmd === 'dodge') {
        const bearing = dist ? diff(angle(move), aim) : Math.PI
        const roll =
          Math.abs(bearing) < Math.PI / 4
            ? 176
            : Math.abs(bearing) > (3 * Math.PI) / 4
              ? 179
              : bearing > 0
                ? 177
                : 178
        // In 117 the actor retains the heading of the fall. Turning
        // back towards the displaced opponent would cancel the side slip.
        if (!feigning) this.face = aim
        this.start('roll', roll)
        this.emit('sound', 'flip')
      } else if ((cmd && cmd !== 'feign') || input.guard) {
        if (feigning) {
          this.start('rise', 35)
          return
        }
        const rise = rules.rise[this.id]
        this.start('rise', rise, 30 * data.moves[rise].speed)
        // 119/120 to the first actionable pose took 323/327 ms,
        // including the input tick after the eight double-speed keys.
        if (edition === '9.07' && (rise === 119 || rise === 120)) this.span += 5 * dt
      }
      return
    }
    // A combined button edge is valid on this step only. Never buffer a
    // strike into recovery, or replay it later if the jump was rejected.
    const takeoffStrike = input.jumpAttack && this.free && !this.jumps ? cmd : undefined
    // A fresh jump edge must precede (or share a tick with) the shift.
    // Holding the original jump or pressing Space partway through a
    // dash does not renew it. Releasing before the exit cancels it.
    // 125 ms still worked. At 153 ms the native client only shifted.
    if (this.wi !== 8 || this.state !== 'air' || !input.jumpHeld) this.shiftWindow = 0
    else if (cmd === 'jump' || input.jumpAttack) this.shiftWindow = shiftWindowTicks
    else if (this.shiftWindow) this.shiftWindow--
    const shiftHeld = this.shiftWindow > 0
    if (!input.jumpHeld) this.jumpAfterShift = false
    if (input.jumpAttack && !this.jumps) cmd = takeoffStrike ? 'jump' : ''
    if (this.hold && input.hop && !cmd && !input.guard) this.hold = 0
    let high = false
    let chargeTime = 0
    // The key-up handler launches a short jump. A sustained press
    // launches as soon as the native threshold is reached.
    if (this.free && (this.hold || cmd === 'jump')) {
      if (cmd && cmd !== 'jump') this.hold = 0
      else {
        if (input.jumpHeld && !takeoffStrike) this.hold += dt
        // 9.07 selects jump strength before it actually leaves the ground.
        // In 166 ms holds, releasing Space and striking together still
        // starts at floor height for all nine weapons. A held Space takes
        // off on its own around 200 ms. Count fixed ticks, not draw calls.
        const classic = edition === '9.07'
        const highThreshold = classic ? 8 * dt : 7 * dt
        const launchThreshold = classic ? 12 * dt : 7 * dt
        high = this.hold + 1e-8 >= highThreshold
        const launch = this.hold + 1e-8 >= launchThreshold
        if (launch || !input.jumpHeld || takeoffStrike) {
          chargeTime = this.hold
          cmd = 'jump'
          this.hold = 0
        } else cmd = ''
      }
    }
    // A double direction is also part of several move commands. Let the
    // attack interrupt the step immediately, before its next translation.
    if (
      this.state === 'hop' &&
      (direct(cmd) || ['light', 'heavy', 'thrust', 'ult'].includes(cmd))
    ) {
      this.attack(cmd, other, aim)
      return
    }
    // Sample the displayed frame BEFORE advancing the clock. A press on
    // the last recovery tick must never fall through into a new opener.
    if (!this.free) {
      if (
        this.state === 'attack' &&
        !this.link &&
        (direct(cmd) || ['light', 'heavy', 'thrust', 'ult'].includes(cmd))
      ) {
        const window = this.linkWindow
        let target = chainTarget(this.id, this.request(cmd))
        // 9.07 consumes the bar on 567 but still accepts one early
        // hammer finisher. Later commands resolve to the normal swing.
        // The boundary is approximate (40 input trials at 5 spacings).
        const bell = edition === '9.07' && this.id === 567 && (target === 325 || target === 566)
        const prepaid = bell && this.time <= 13 * dt + 1e-8
        if (bell && !prepaid && this.rage < costs[entry(target)]) target = 315
        const cost = target && !prepaid ? costs[entry(target)] || 0 : 0
        if (window && target && this.rage >= cost) {
          // The input window is independent of when the current Action
          // releases into Blend. Later presses in that Blend can link at once.
          // P0.POS 446 ends Action at 12964 but its five Blend keys
          // point outside this pose (12265–12269). The 9.07 MRC links
          // cluster at 0.98 s, the start of the five remaining keys.
          const fallback = this.id === 446 ? 12965 : this.clip.end
          // A press inside a Blend can release immediately. A later
          // press during another Action must use its own exit.
          const frame = Math.floor(this.clip.start + this.f + 1e-6)
          const end =
            this.clip.exits.find(
              (f: number, i: number) =>
                f >= window[0] && (i > 0 || frame <= (data.blendEnds[this.id] ?? Infinity)),
            ) ?? fallback
          // The jab can carry into its extension if the next click
          // arrives before contact. The sheathed draw plants at key 2.
          // A click on the first contact tick of the sidestep belongs
          // to the pivot. The next tick can carry its forward impulse.
          // On 248 the advancing step lasts through key six. A kick
          // entered on that foot can still pivot into a third input.
          const pivot = edition === '9.07' &&
            ((this.id === 370 && this.f <= 5.5 + 1e-6) || (this.id === 248 && this.f <= 6 + 1e-6))
          const early = this.id === 432 ? this.f <= 2 + 1e-6 : pivot || !this.hits.size
          this.link = { target, end, prepaid, early, frame: this.f }
        } else if (!this.enemy)
          this.emit(
            'tech',
            !target
              ? '当前招式不可接'
              : !window
                ? this.enteringAction || this.clip.start + this.f < (this.clip.chain[0]?.[0] ?? 0)
                  ? '输入过早'
                  : '已过衔接窗口'
                : '需要 ' + cost + ' 怒气',
          )
      }
      cmd = ''
    }
    if (this.chainTime <= 0) this.chain = 0
    if (this.state === 'dead') {
      this.f = Math.min(this.f + dt * 27, this.length)
      return
    }
    // The release and click can straddle a simulation tick. Sample the
    // launch pose before advancing the first vertical step in that case.
    // A moving jump attack keeps the forward run impulse in the Windows
    // input path, while the neutral air strike still starts from the launch
    // frame. Treating that impulse as a reason to skip launchClick made a
    // held-W tap climb to the full jump arc before the weapon was active.
    const launchWeapon = direct(cmd) ? Number(cmd.slice(1)) : cmd === 'light' ? this.weapon.air : 0
    const launchClick = this.state === 'air' && this.jumps && this.vz > 0 &&
      this.jump === 0 &&
      neutralAir.has(launchWeapon)
    let landed = false
    if (this.jumps && !launchClick) {
      // Offset the airborne arc by the relative AMB motion. Never snap a
      // diving attack to its captured start altitude.
      const aerial = this.state === 'attack' && airPose(this.id)
      const shifting = aerial && ninjaShift(this.id)
      // All four shifts translate on AMB keys 4–11. The VM shows
      // gravity during this travel, with a pause on either side.
      const shiftPause = shifting && (this.f < 4 - 1e-6 || this.f >= 11 - 1e-6)
      // 298 dips for the first seven keys, then turns upward. A low
      // takeoff clips that dip at the floor without losing the rise.
      const windup = this.guidedAscent &&
        ((this.id === 298 && this.f < 7) || (this.id === 228 && this.f < 11))
      if (aerial) {
        const next = trackedFrame(this.clip, this.clipTime(this.time + dt))
        let dz = baseAt(this.clip, next).z - baseAt(this.clip, this.f).z
        if (edition === '9.07' && !this.linkedEntry) {
          // The kick animation runs at 2x. In 9.07 the root only
          // gains about 1.3 units by the first active key.
          if (airKick(this.id)) dz *= 0.5
          if (this.id === 465 && this.guidedAscent)
            dz = ninjaDiveHeight(this.clip, this.time + dt) - ninjaDiveHeight(this.clip, this.time)
        }
        if (edition === '9.07' && windup && this.id === 228) dz = Math.max(0, dz)
        // The actor is already descending during the three stationary
        // blend keys of 虎出栅. Sample the descending AMB track from key 3.
        if (edition === '9.07' && this.id === 410 && this.guidedAscent) {
          const root = 3 + this.time * 30
          dz = baseAt(this.clip, root + dt * 30).z - baseAt(this.clip, root).z
        }
        // The 9.07.16 launch-frame 298 peaks 10–12 units above the
        // ground. Its authored trough-to-crest is about 15 units.
        this.jump += this.guidedAscent && this.id === 298 && dz > 0 ? dz * 0.8 : dz
        if (windup) this.jump = Math.max(0, this.jump)
      }
      const air = rules.jump
      // Vertical-jump traces keep the captured arc during these swings.
      // A running jump retains its own momentum. Launch chains suspend
      // gravity only after their transition.
      // Never hold a dive (252/256/559) or extend a finished contact window.
      // Standing jump attacks in the original stop rising at the
      // strike. The kick resumes falling at its first active key.
      const kick = airKick(this.id)
      const stopAscent =
        this.vz >= 0 &&
        (kick
          ? this.clip.start + this.f < this.clip.hits[0][0]
          : this.id === 260 || this.id === 405)
      // In the standing dagger trials gravity continues through the
      // blend and the first cut keys. Suspending for all of 246 adds
      // ~19 units, while free fall for all of 247 always hits the floor.
      const cutLead = this.id === 246 ? 3 / 30 : this.id === 247 ? 2 / 30 : 0
      const linkedSwing = this.linkedEntry && [227, 229, 246, 247, 261, 406, 479].includes(this.id) &&
        this.time + 1e-8 >= this.blendSeconds + cutLead
      const suspended =
        (this.guidedAscent || (this.liftChain &&
          [245, 246, 247, 465, 479].includes(this.id) &&
          this.time + 1e-8 >= this.blendSeconds) ||
          (aerial &&
            !this.liftChain &&
            this.jumps > 0 &&
            (stopAscent || linkedSwing || [226, 228, 245, 282, 318, 465, 478].includes(this.id)))) &&
        this.time + 1e-8 < this.span
      if (suspended || shiftPause) this.vz = 0
      else this.vz -= dt * air.gravity
      if (this.state === 'air' && dist) {
        const ratio = this.drift.length() / air.steer
        this.drift.addScaledVector(move, dt * air.accel * Math.max(0, 1 - ratio ** 4))
      }
      const damping = 1 - dt * air.drag * Math.hypot(this.drift.length(), this.vz)
      this.drift.multiplyScalar(aerial ? 1 - dt * airAttackDrag : damping)
      this.vz *= damping
      // Aerial attacks, links and knockback (571 → 103) carry the jump's
      // original heading. The clip's own translation is applied below.
      if (this.state === 'air' || this.state === 'attack' || this.airborneLaunch || this.id === 36)
        this.move(this.drift.clone().multiplyScalar(dt))
      // The 60 Hz integrator overshoots both 9.07 jump peaks. Fit the
      // free-flight displacement to the measured 39 / 71 unit arcs.
      // Dagger dives keep the same arc until the downward motion starts.
      const diving = aerial && (this.id === 252 || this.id === 256 || this.id === 559)
      const freeFlight = this.state === 'air' || this.id === 36 || diving
      this.jump += dt * (this.vz - (freeFlight ? 11.8 : 0))
      if (this.jump <= 0 && !windup) {
        this.vz = this.jump = this.jumps = 0
        landed = this.state === 'air'
        this.drift.set(0, 0, 0)
        this.emit('sound', 'qftdown')
      }
    }
    this.time += dt
    if (this.state === 'hurt' && this.id === 100) {
      if (this.launchPeak) {
        // The first 100 ms are grounded. The AMB reaches its plateau at
        // key 7. Gravity resumes there, while pose 100 is still playing.
        const elapsed = this.time - this.launchLead
        const key = Math.max(0, elapsed * this.speed)
        if (key < 8 + 1e-8) {
          const height = key < 1 ? key * baseAt(this.clip, 0).z : baseAt(this.clip, key - 1).z
          this.jump = (height * this.launchPeak) / baseAt(this.clip, 7).z
          if (key >= 8 - 1e-8) {
            this.jumps = 1
            this.drift.set(0, 0, 0)
          }
        }
      } else this.jump = baseAt(this.clip, this.time * this.speed).z
      if (this.time + 1e-8 >= this.span) {
        this.drift.set(0, 0, 0)
        this.start('hurt', this.clip.recovery, 30, 0, this.targetValue)
        if (this.jump > 0) this.jumps = 1
        return
      }
    }
    // In 9.07 the whirlwind holds its original heading through the
    // spinning hits and turns for the slam. Steering the rotation at
    // every hit reverses the launch side before the 309 chase.
    if (
      ([353, 375].includes(this.id) || (this.id === 572 && !this.closeWhirlwind) ||
        (this.id === 374 && (!this.closeWhirlwind || this.clip.start + this.f > this.clip.hits[0][1])) ||
        (!this.lateralStep && (this.id === 237 || this.id === 238))) &&
      this.locked &&
      other.state !== 'dodge'
    ) {
      this.face = angle(other.p.clone().sub(this.p))
    }
    // On the VM the bearing still changes while the two stances blend.
    // Stop steering by the first active strike. The swing itself can miss.
    if (
      this.locked &&
      this.state === 'attack' &&
      this.linkedEntry &&
      this.time < this.blendSeconds &&
      !this.hits.size &&
      !this.jumps &&
      this.id !== 287 &&
      (other.state === 'hurt' || other.state === 'launch') &&
      !airPose(this.id) &&
      this.time < 0.25 &&
      this.clip.hits.length &&
      this.f + this.clip.start < this.clip.hits[0][0]
    ) {
      const d = other.p.clone().sub(this.p)
      this.face += clamp(diff(angle(d), this.face), -dt * 5, dt * 5)
    }
    const previous = this.f
    const spear = this.castingSpear
    const tracked = this.state === 'attack' || this.state === 'hop' || this.state === 'roll'
    if (this.state === 'attack') {
      this.f = trackedFrame(this.clip, this.clipTime())
      // Align during the initial Blend only. A rolling target can still
      // move off the line once the shockwave leaves the spear.
      if (
        this.id === 294 &&
        this.locked &&
        this.time < this.blendSeconds &&
        other.state !== 'dodge'
      ) {
        const heading = angle(other.p.clone().sub(this.p))
        if (Math.abs(diff(heading, this.face)) < 1.15) this.face = heading
      }
      // The retreat ends at AMB key 10. Track a walking target only
      // during that retreat. Commit to the pass before the sideways step.
      if (edition === '9.07' && this.id === 255 && this.locked && !this.linkedEntry &&
          this.f <= 10 && other.state === 'move' && !other.jumps) {
        const d = other.p.clone().sub(this.p)
        this.face += clamp(diff(angle(d), this.face), -dt * 1.5, dt * 1.5)
      }
      if (this.id === 313 && this.locked) {
        // The second clip begins with a planted wind-up. Spread the turn
        // across these stationary frames, before the next moving sweep.
        const start = this.clip.hits[0][0] - this.clip.start - 1
        if (previous < start)
          this.face +=
            diff(this.secondHeading, this.face) *
            Math.min(1, (this.f - previous) / (start - previous))
      }
      if (rising(this.id)) {
        this.jump = riseHeight(this.id, this.f)
        if (this.poleLift) {
          if (this.id === 562) this.jump *= 1 + this.poleLift / 3
          else {
            const t = this.time
            const i = poleArc.findIndex(([end]) => t <= end)
            if (i > 0) {
              const [a, lo] = poleArc[i - 1]
              const [b, hi] = poleArc[i]
              this.jump += this.poleLift * (lo + ((t - a) * (hi - lo)) / (b - a))
            }
          }
        }
      }
      // Simultaneous duplicate EF cues share one voice in a two-player mix.
      const played = new Set<string>()
      for (const [t, key] of this.clip.audio) {
        if (
          this.clipTime() + 1e-8 >= t &&
          (this.clipTime(this.time - dt) + 1e-8 < t || (!t && this.time === dt)) &&
          !played.has(key)
        ) {
          played.add(key)
          this.emit('sound', key)
        }
      }
    } else if (this.state === 'switch' && (this.id === 24 || this.id === 36)) {
      // Median time from pose entry to handover in 9.07.16 was 345.5 ms
      // on foot (16 draws) and 302 ms in flight (3 draws).
      const lead = this.id === 36 ? 0.1 : 0.15
      const swapTime = this.id === 36 ? 0.3 : lead + (this.clip.swap - this.clip.start) / this.speed
      this.f = clamp((this.time - lead) * this.speed, 0, this.length)
      if (this.time - dt + 1e-8 < swapTime && this.time + 1e-8 >= swapTime) this.drawReserve()
    } else if (this.reactionLead || this.recoveryTrack) {
      const elapsed = Math.max(0, this.time - this.reactionLead)
      this.f = this.recoveryTrack ? this.recoveryTrack.frame(elapsed) : elapsed * this.speed
    } else this.f += dt * this.speed
    if (tracked || ['launch', 'block', 'hurt', 'down'].includes(this.state)) {
      // Clip 60 begins with the preceding clip's terminal sample, then resets its base.
      // NextPose blends to the first Action key. Its preceding Blend
      // translates the root only on a standalone opener. Replaying the
      // intro adds 15 units on 411 and loses 28 units on linked 255.
      const intro =
        this.state === 'attack' && this.linkedEntry
          ? Math.round(trackedFrame(this.clip, this.clip.intro))
          : 0
      // One- and two-key blends have no interior sample to remove.
      // The vault starts translating one key before Action. Preserve
      // that last 10-unit takeoff step for the 292 → 284 chase.
      // 244 shares its first base sample with the preceding clip. At
      // the very next key it resets from -30 to zero. The 9.07 opener
      // stays planted through that reset and attacks before the first dash.
      const reset = this.id === 60 || (edition === '9.07' && this.locked && this.id === 244)
      const first = reset ? 1 : intro <= 2 ? 0 : this.id === 292 ? intro - 1 : intro
      let fromKey = Math.max(first, previous)
      let toKey = Math.max(first, this.f)
      // In 9.07 the last step of 下山虎 arrives around 0.96–0.98 s.
      // Bring only the translation forward by one 30 Hz key between
      // the two swings. Keep weapon rotation and both POS windows.
      const hammerStep = edition === '9.07' && this.id === 319 && this.locked &&
        !this.linkedEntry && this.f > 26
      if (hammerStep) {
        fromKey += clamp((fromKey - 26) / 3, 0, 1)
        toKey += clamp((toKey - 26) / 3, 0, 1)
      }
      // Only retime the forward step. The POS blade window stays
      // on its authored keys. Recovery rolls can carry through it.
      if (this.dashDelay && this.f > 23) {
        fromKey -= this.dashDelay
        toKey -= this.dashDelay
      }
      // A lateral pivot can carry the advancing thrust past the target.
      // In a straight back/forward lead-in to 273 the roots stay on
      // their original sides. Only read actual movement before contact.
      if (edition === '9.07' && this.id === 266) {
        const contact = this.clip.hits[0][0] - this.clip.start
        const plant = contact - 0.5
        const side = dist ? move.dot(direction(this.face + Math.PI / 2)) : 0
        // Turning into the draw before the step sets down absorbs the
        // neutral pause. Do not spend that pause again at the handoff.
        if (side < -Math.SQRT1_2 && !this.thrustLeft) {
          this.thrustLeft = true
          if (this.f >= this.clip.intro * 30 - 1e-6 && this.f <= plant - 3)
            this.entryPressure = 0
        }
        // If the right step starts before the plant, check the left turn.
        if (side > Math.SQRT1_2 && this.f < plant) this.thrustPivot = false
        // Completing the side step can start a pass before the first
        // contact, including the fast draw from a planted stance.
        if ((this.approachStep >= 3 || this.entryPressure) && this.thrustLeft &&
            this.thrustRight && !dist && this.f <= plant)
          this.thrustPivot = true
        // A released step carries the turn for two keys. A running
        // thrust can still turn on the last simulation step.
        const lead = this.approachStep < 3 ? 2 : 0.5
        if (this.approachStep > 0 && this.f >= plant - lead - 1e-6 &&
            this.f < plant - 1e-6 && side < -Math.SQRT1_2)
          this.thrustPivot = true
        if (previous < plant - 1e-6 && this.f >= plant - 1e-6 && this.thrustPivot &&
            (!this.link || (this.entryPressure && this.link.target === 560 && this.link.early)) &&
            this.p.distanceTo(other.p) < 24)
          this.passingThrust = this.closePass = true
        if (this.passingThrust) {
          const advance = (f: number) => f + clamp(f - 8, 0, 1) * clamp((15 - f) / 3, 0, 1)
          fromKey = advance(fromKey)
          toKey = advance(toKey)
          // A counterstep during the first active sweep brakes the
          // lunge. Integrate the changing speed over the tick and keep
          // the same skin test, including for a miss through the pivot.
          if (previous < contact && this.f >= contact && side > Math.SQRT1_2 && !this.thrustRight)
            toKey = (fromKey + toKey) / 2
        }
        this.thrustRight = side > Math.SQRT1_2
      }
      const movement = baseAt(this.clip, toKey).sub(baseAt(this.clip, fromKey))
      // Median final travel 59/63/64/65, versus AMB 65/67/69/70.
      if (this.state === 'roll' && edition === '9.07' && !this.feignRoll)
        movement.multiplyScalar(this.id === 176 ? 0.91 : 0.94)
      if (hammerStep) {
        // The support foot checks the run between the two swings.
        // In the 822–843 ms captures the second step is committed
        // already. Do not brake it retroactively during the slam.
        const frame = this.link?.target === 566 ? this.link.frame : 0
        const brake = clamp(frame - 19, 0, 1) * clamp(24 - frame, 0, 1)
        movement.multiplyScalar(1.15 - 0.6 * brake)
      }
      if (!tracked) movement.multiplyScalar(this.reactionScale)
      // 109/110 have a stationary base. During the first 200 ms the
      // victim nevertheless slides in the 233, 250 and 352 recordings.
      if (this.state === 'hurt' && this.recoil && (this.id === 109 || this.id === 110)) {
        const settle = (t: number) => clamp(t / 0.2, 0, 1)
        movement.y += this.recoil * (settle(this.time) - settle(this.time - dt))
      }
      if (edition === '9.07' && this.locked) {
        // 9.07 practice measurements at 24 units. Scale root deltas
        // during the active motion, preserving collisions with walls.
        if (movement.y < 0 && (this.id === 309 || this.id === 471 || this.id === 292)) movement.y *= this.stride
        if (this.jabExtension) movement.y *= 1.2
        // At close range 306 crosses before 307. At 36–54 units
        // keep the original step and the direction of the fall. The
        // native return then covers about 35–46 units instead of 51.
        if (this.id === 306 && this.link?.target === 307) {
          const advance = (key: number) => clamp((key - 30) / 6, 0, 1)
          movement.y -= 21 * this.entryPressure * (advance(this.f) - advance(previous))
        }
        if (this.id === 307 && this.link?.target === 295) movement.y *= 0.75
        if (this.id === 295 && this.stride < 1) movement.y *= this.stride
        // The dive plants before the lift. Continuing the entire
        // dive closed a recorded 79–114 unit gap to just 19.
        if (this.id === 256 && this.link?.target === 257) movement.y *= 0.2
        if (this.id === 258 && other.id === 176 && this.f < 8)
          this.face = angle(other.p.clone().sub(this.p))
        // Once the foot passes key 23 the standing cut can cross
        // before spinning. Earlier inputs still check the step.
        if (this.id === 300 && this.link?.early && !this.closePass && !this.linkedEntry &&
            this.link.frame > 23 + 1e-6 && this.f < 28 &&
            (this.link.target === 374 || this.link.target === 572)) {
          this.closePass = true
          this.driving = false
          this.stride = 2.4
        }
        if (this.id === 300 && this.closePass && this.stride > 1 && this.f < 31) movement.y *= this.stride
        // A link during the recoil step leaves a wider pursuit gap.
        // Later links take the full stride, including the tick-37 hit.
        if (this.id === 299 && this.hits.size && this.link?.target === 309 && this.link.frame > 12 && !this.approachStep) {
          const settle = (f: number) => clamp((f - 15) / 5, 0, 1)
          const recoil = clamp((15 - this.link.frame) * 2, 0, 1)
          movement.y += 22 * recoil * (settle(this.f) - settle(previous))
        }
        // On the airborne backward cut the actor can pass through
        // the target before the follow-up. Keep the root moving.
        // The linked plunge advanced about seven units on landing
        // and 22 in total. The raw 235 root advances 48 before landing.
        if (this.linkedPlunge) {
          const plunge = toKey <= 6 ? movement.y : fromKey >= 6 ? 0 :
            baseAt(this.clip, 6).y - baseAt(this.clip, fromKey).y
          movement.y = plunge * 0.15 + (movement.y - plunge) * 0.75
        }
        if (this.id === 235 && this.link?.target === 236) movement.y *= 1.8
        // 438 travels ~10–13 units in the 434 captures. Keep the
        // original 434 clock so it can still branch at 370 ms.
        if (this.id === 438 && this.link?.target === 434) {
          movement.y *= 0.55
          // A standing strike recoils before the blade returns. An
          // immediate branch at key 1 carries the foot through instead.
          // Preserve the free stride on an already moving entry.
          if (this.hits.size && !this.approachStep) {
            const settle = (f: number) => clamp((f - 8) / 7, 0, 1)
            const planted = clamp(this.link.frame - 1, 0, 1)
            movement.y += 22 * planted * (settle(this.f) - settle(previous))
          }
        }
        if (this.id === 350) movement.y *= 0.6
        if (this.id === 231 && this.link?.target === 232 && this.f > 7 && this.narrowLink) movement.y *= 0.4
        if (this.id === 572 && this.closeWhirlwind && this.f > 72) movement.multiplyScalar(0.1)
        // A confirmed early thrust carries the blade to the far side
        // before 560 winds up. Preserve the original attack keys.
        if (this.id === 266 && this.link?.target === 560 && this.link.early && this.link.frame <= 7.5) {
          this.closePass = true
          movement.y *= this.hits.size ? 2.05 : 1.67
        }
        // A checked step turns back before the fighters cross.
        if (this.id === 300 && this.closePass && this.stride <= 1 && this.link?.target === 572 && this.link.frame < 24.5) {
          const free = Math.max(0, this.p.distanceTo(other.p) - bodyGap)
          movement.y = Math.min(Math.abs(movement.y) * 0.35, free)
        }
        // The lateral sword sweep travels about 50–70 units from
        // the opener before crossing a fallen or rising target.
        if (this.id === 270 && this.linkedEntry && [96, 113, 120].includes(other.id))
          movement.multiplyScalar(1.5)
        if (this.id === 472 && this.linkedEntry) movement.multiplyScalar(this.stride)
        // At 24 units a running 299 without a committed pursuit
        // checks its advance on impact. The late links in the VM
        // reach 116–124 units of separation before 309 begins.
        if (this.id === 299 && this.hits.size && this.approachStep &&
            this.link?.target === 297 && !this.link.early && this.link.frame < 12) {
          const settle = (f: number) => clamp((f - 11) / 6, 0, 1)
          movement.y += this.recoil * (settle(this.f) - settle(previous))
        }
        if (this.id === 299 && this.hits.size && !this.link && this.approachStep) {
          const settle = (f: number) => clamp((f - 11) / 5, 0, 1)
          movement.y += this.approachStep * (settle(this.f) - settle(previous))
        }
        // A buffered command before contact cannot inherit the impulse.
        if (this.id === 370 && this.link && !this.link.early && this.hits.size)
          movement.y *= this.stride
        // Follow the support foot through the kicks. The linked kick
        // closes about 6–9 units by the time it releases the next move.
        if (this.id === 461 && this.link && !this.hits.size && this.f <= 6) movement.y *= 1.6
        if (this.id === 462 && this.linkedEntry) movement.y *= this.link ? 0.55 : 0.39
        // A continuation during the jab carries its step. Once the
        // last active key has passed the attacker is already braking.
        if (this.id === 230 && this.link?.target === 231 && this.hits.size && movement.y < 0)
          movement.y *= 1 + this.entryPressure * (this.f <= 4.5 ? 0.8 : -1)
        if (this.id === 231 && this.linkedEntry && (!this.narrowLink || this.f <= 7))
          movement.y *= this.narrowLink ? 0.18 : 0.62
        if (this.id === 273 && this.link?.target === 561) {
          // Only a spin committed during the initial turn checks the
          // approach. Spread the ~56 units of relative separation over
          // the next eight pose keys. Other branches keep the normal arc.
          const start = this.link.frame
          const step = (key: number) => clamp((key - start) / 8, 0, 1)
          // After the second key the step into 266 can still be settling.
          // Carry that half-key forward along the approach axis.
          const forward = this.approachStep * clamp((start - 2) * 2, 0, 1)
          const recoil = clamp(this.swordRecoil * 2, 0, 1)
          const brake = Math.max(recoil, forward) * clamp((3 - start) * 2 + forward, 0, 1)
          // A later turn after the thrust has a lateral component.
          // Keep it continuous through the handoff to the spin.
          const turn = clamp((start - this.swordRecoil - 1) * 2, 0, 1)
          const portion = brake * (step(this.f) - step(previous))
          movement.y += 56 * portion
          movement.x += 8 * turn * portion * (1 - forward)
        }
        // The opening jab carries through an early cancel. A late
        // kick starts farther out after the support foot settles.
        if (this.id === 248 && this.hits.size) {
          if (this.f <= 6) {
            if (this.link && movement.y < 0) movement.y *= 2
          } else if (this.link || this.f > 9) {
            movement.y *= movement.y < 0 ? 0 : 0.25
          } else if (this.f + 1e-6 >= 7.5 && movement.y < 0) movement.y *= -2
        }
        // The close 248 pivot can start the kick with the two bodies
        // overlapping. Ease back into the short stride by 16 units.
        if (this.id === 249 && this.linkedEntry && this.f <= 7) {
          const follow = this.turningKick && this.link?.target === 371 && this.link.frame <= 4.5
          const clearance = Math.min((this.daggerGap - 13) / 1.5, 16 - this.daggerGap)
          movement.y *= follow ? 0.15 + 0.85 * clamp(clearance, 0, 1) : 0.15
        }
        if (this.id === 442 && this.link?.target === 443 && this.link.early && movement.y < 0 && this.approachStep)
          movement.y *= 1 + 0.6 * clamp(this.link.frame - 4, 0, 1)
        if (this.id === 569) movement.y *= 0.6
        if (this.id === 238 && this.lateralStep && !this.linkedEntry) {
          if (movement.y > 0) movement.y *= 0.48
          movement.x *= 0.9
        }
        if (this.id === 255 && !this.linkedEntry) movement.x *= 0.79
      }
      // On an early link 407 exits halfway through its forward step.
      // VM traces give 9 and 20 units for the two linked punches.
      if (this.id === 407 && this.link) {
        const carry = edition === '9.07' && this.locked && this.link.early
        movement.multiplyScalar(carry ? 2.61 : 1.8)
      }
      // In a 24-unit frontal draw the fist checks its forward stride on
      // impact. Pursuing the entire displacement carries the sword through
      // the opponent before its first swing. A missed draw travels ~25.
      if (this.locked && this.tigerDraw) {
        movement.multiplyScalar(this.hits.size ? 0.32 : this.narrowLink ? this.stride : 25 / 30)
        if (edition === '9.07' && this.hits.size) {
          // Early draws at 209–237 ms carry the initial stride. The
          // later captures settle ~12 units ahead after key seven.
          const settle = (f: number) => clamp((f - 7) / 3, 0, 1)
          movement.y += 3 * (settle(this.f) - settle(previous))
        }
      }
      // The early pivot leaves a wider gap than a fully extended punch.
      // The straight continuation into 409 keeps the original stride.
      if (this.id === 408 && this.blendSeconds) {
        const pivot = this.link?.early && this.link.target !== 409
        const checked = edition === '9.07' && (pivot || (this.hits.size && this.f > 5 && !this.link))
        movement.multiplyScalar(checked ? 1.14 : 1.25)
      }
      // Fast chained stabs in 9.07 continue to advance after the last
      // translating key. Integrate the residual step to the Action exit.
      // A whiff, late input or blocked thrust cannot start a pursuit.
      const thrustStep = this.id === 279 || this.id === 280
      if (thrustStep && this.link && this.hits.size && other.state === 'hurt') {
        const end = this.clip.exits[0] - this.clip.start
        const last = this.id === 279 ? 9 : 8
        const stride = this.id === 279 ? 6 : 9
        const progress = (key: number) => clamp((key - last) / (end - last), 0, 1)
        movement.y -= stride * (progress(this.f) - progress(previous))
      }
      // Under lock both actors travel ~14 units during the rising cuts.
      // The subsequent lateral sweep follows the initial heading.
      if (this.locked && this.id === 356) movement.multiplyScalar(2 / 3)
      if (this.locked && this.id === 359) movement.multiplyScalar(0.9)
      if (this.locked && this.recoil && this.hits.size &&
          (other.state === 'launch' || other.state === 'hurt')) {
        const exit = this.clip.hits[0][1] - this.clip.start
        const progress = (key: number) => clamp((key - exit) / 4, 0, 1)
        // A transition already committed during the first thrust
        // carries its forward momentum through the recovery step.
        if (this.id !== 299 || !this.link)
          movement.y += this.recoil * (progress(this.f) - progress(previous))
      }
      // Approximate root-motion corrections from 9.07.16 source-to-link
      // median XY distances at a 24-unit spawn. The two lateral cuts
      // travel 44–46 units from idle.
      // The 9.07 D+A pass backs up before crossing. Its path length
      // is not its displacement (33 forward and 20 right at rest).
      if (this.locked) {
        if (this.lateralStep && !this.linkedEntry)
          movement.multiplyScalar(edition === '9.07' && this.id === 238 ? 0.9 : 1.12)
        if (this.id === 240 && !this.linkedEntry) {
          // Early cancels carry the long stride through the crossing.
          // With no branch during the dash, the 9.07 pass settles
          // around 61 units. Never rescale distance already travelled.
          movement.multiplyScalar(edition === '9.07' && !this.link && previous >= 13 ? 0.4 : 1.18)
        }
        // Linked retreat on 251 travels 32 units before handoff (17 traces).
        if (edition === '9.07' && this.id === 251 && this.linkedEntry) movement.multiplyScalar(1.3)
        if (this.id === 275) {
          // The locked sword drive starts from the checked step. The
          // 24-unit runs show ~7 units of travel into the drive and
          // ~16 into the multi-slash, for roughly 60 of victim travel.
          const check = edition === '9.07' && this.link?.target === 276
          movement.multiplyScalar(check ? 0.53 - 0.33 * this.entryPressure : 0.53)
          // Measured gaps at handoff include a short drive (~54–67)
          // and a checked drive (~85–93). Resolve recoil over the
          // remaining keys, never warp the target at the transition.
          if (edition === '9.07' && this.link?.target === 277 && this.hits.size) {
            const settle = (f: number) => clamp((f - 13) / 7, 0, 1)
            // The drive starts checking about 80 ms before key 13.
            // At 60 Hz, jumping straight to full recoil changed the
            // next parry by a whole strike on intermediate inputs.
            const plant = this.link.frame
            const checkAtImpact = this.link.early
              ? clamp((plant - 10.5) / (3 - clamp(plant - 11, 0, 1)), 0, 1) : 0
            const fullBrake = Math.max(this.swordRecoil, checkAtImpact)
            // A committed drive can carry into 277. The hop started
            // braking before key 13, so letting that brake persist into
            // the follow-up pushes the second sweep past guard recovery.
            // Near the end of the hop that carry has already been spent.
            // A full step changed the measured separation at the swap
            // from about 72 to 58 units in the 370–402 ms controls.
            const lateStep = clamp(this.driveCarry - 3, 0, 1)
            const shift = clamp(this.driveCarry - 1, 0, 1)
            const drive = clamp((plant - 12 + shift) * 2, 0, 1)
            const carry = this.link.early ? drive * (1 - lateStep * clamp((plant - 11.5) * 2, 0, 1)) : 0
            const brake = fullBrake * (1 - carry) - carry * (1 - this.swordRecoil) / 3
            movement.y += 23 * brake * (settle(this.f) - settle(previous))
          }
        }
        // The extra stride on 306 occurs after its first active key.
        if (this.id === 306 && !this.linkedEntry && this.f >= 31) movement.multiplyScalar(1.22)
        if (this.id === 431 && !this.linkedEntry) movement.multiplyScalar(0.57)
        // The second linked slash travels ~30 units by 400 ms. Without
        // the lunge the subsequent draw starts outside weapon range.
        if (edition === '9.07' && this.id === 433 && this.linkedEntry)
          movement.multiplyScalar(this.locked ? this.stride : 1.45)
        if (this.id === 269 && !this.linkedEntry) movement.multiplyScalar(1.7)
        if (this.id === 465 && !this.linkedEntry) movement.multiplyScalar(0.62)
        // On a vertical pole plant the spear settles 2–3 units back before
        // frame 7. In close quarters the linked exit retains about 20
        // units of retreat. Keep the authored motion on a running dive.
        if (this.closePlant) {
          const progress = (key: number) => clamp(key / 7, 0, 1)
          movement.y += 2.5 * (progress(this.f) - progress(previous))
          if (this.f >= 12) movement.multiplyScalar(2.6)
        }
        if (this.id === 285 && this.driving) movement.multiplyScalar(1.2)
        // 24 front-on VM runs of 472, median 34 units by the first
        // exit instead of 49. Keep the linked attack's separate track.
        if (this.id === 472 && !this.linkedEntry) movement.multiplyScalar(0.7)
        if (this.id === 464) movement.multiplyScalar(0.55)
        // A standalone D+A retreats and then passes the opponent.
        // At key 22 the tip sweeps ~13 units behind the root. Cap
        // overshoot at two body gaps so the passing stab can graze
        // the torso. Links into 255 skip the retreat
        // and have their own measured, longer passing trajectory.
        if (this.id === 255 && !this.linkedEntry) {
          const stride = (f: number) => clamp((f - 14) / 8, 0, 1)
          const step = stride(this.f) - stride(previous)
          if (step) {
            const adjusted = edition === '9.07'
            const travel = baseAt(this.clip, 0).y - baseAt(this.clip, 22).y + 2
            const shorten = adjusted ? Math.max(0, travel - this.daggerGap - 2 * bodyGap) : 0
            // A queued follow-up carries the pass farther. Leave room
            // for it gradually, up to the full stride at ~28 units.
            const carry = !this.link ? 0 : adjusted
              ? T.MathUtils.smoothstep(this.daggerGap, 3 * bodyGap, 4 * bodyGap)
              : 1
            movement.y += step * (shorten - 2 - 15 * carry)
            movement.x -= step * (4 + 6 * carry)
          }
        }
        if (this.id === 467) movement.multiplyScalar(1.55)
      }
      movement.z = 0
      // Limit each velocity sample, not the final distance. High pushes
      // and short link blends can exceed the native actor speed limit.
      // 240 has a fast translating key during the crossing itself.
      const crossing = this.id === 240 || (this.id === 300 && this.stride > 1)
      if (!this.locked || !crossing) movement.clampLength(0, rules.velocityCap * dt)
      movement.applyAxisAngle(new V(0, 0, 1), Math.PI - this.face)
      // The forward recovery roll meets the advancing dagger. Clamp
      // only the inward component and preserve sideways travel.
      if (edition === '9.07' && this.id === 176 && other.id === 258 && !this.feignRoll) {
        const rel = other.p.clone().sub(this.p).setZ(0)
        const gap = rel.length()
        const excess = movement.dot(rel.normalize()) - Math.max(0, gap - 12)
        if (excess > 0) movement.addScaledVector(rel, -excess)
      }
      if (
        spear ||
        (this.state === 'attack' &&
          !this.bladeFinish &&
          !swordDrive(this.id) &&
          !this.driving &&
          this.id !== 356 &&
          this.id !== 355 &&
          this.id !== 556 &&
          !crossesTarget(this) &&
          (![374, 375, 270, 273, 292].includes(this.id) || this.chaseLift))
      ) {
        const relative = other.p.clone().sub(this.p)
        relative.z = 0
        // Normal cuts and the final spear rush can close to body contact.
        // The spinning shaft needs room before that rush.
        const chasing = followsLaunch(this, other)
        if (!chasing && movement.dot(relative) > 0 && Math.abs(this.jump - other.jump) < 28) {
          // The opening dagger step (248) closes to body contact. Stopping
          // it like a planted cut delays the earliest 249 until guard returns.
          const planted =
            (this.wi === 4 && this.id !== 248 &&
              !(this.id === 370 && this.stride > 1) && !this.tigerDraw) ||
            (this.wi === 6 && this.rig.form !== 0 && !this.castingUltimate)
          let stop = 19
          if (edition === '9.07' && this.id === 250 && !this.linkedEntry) stop = 11
          else if (edition === '9.07' && this.id === 269 && !this.linkedEntry) stop = 13
          else if (this.id === 252 && !this.linkedEntry) stop = 21
          else if (edition === '9.07' && !this.linkedEntry &&
            (this.id === 446 || (this.id === 465 && this.guidedAscent))) stop = 16
          else if (this.id === 359) stop = 27
          else if (this.id >= 352 && this.id <= 354)
            stop = edition === '9.07' && this.id !== 354 ? 30 : 18
          else if (normalCut(this.id)) stop = bodyGap - 2 * pushSpeed * dt
          else if (this.id === 294) stop = bodyGap
          // Keep the blocked 415 from sliding inside the defender.
          else if (edition === '9.07' && this.id === 415 && this.linkedEntry && other.state === 'block')
            stop = 24
          else if (spear) stop = 21
          else if ((this.wi >= 3 && this.id !== 253) || this.tigerDraw || thrustStep)
            stop = planted ? 16 : bodyGap
          const room = Math.max(0, relative.length() - stop)
          if (edition === '9.07' && this.id === 353) {
            // At the stop radius the native sweep still travels ~25 units
            // around the opponent. Clamp only the inward component.
            const axis = relative.normalize()
            const forward = movement.dot(axis)
            if (forward > room) movement.addScaledVector(axis, room - forward)
          } else movement.clampLength(0, room)
        }
      }
      // On the return from the last whirlwind pass the authored root
      // curves backwards. Under lock spend that outward step tangentially
      // while the victim is still being pushed, without adding travel.
      if (
        this.id === 374 &&
        this.locked &&
        this.hits.size &&
        other.state === 'down' &&
        this.f + this.clip.start > this.clip.hits[0][1]
      ) {
        const axis = direction(this.face)
        if (movement.dot(axis) < 0)
          movement.copy(new V(axis.y, -axis.x, 0).multiplyScalar(movement.length()))
      }
      if (
        this.bladeSpin &&
        this.locked &&
        this.hits.size &&
        (other.state === 'hurt' || other.state === 'down')
      ) {
        // Once past a staggered opponent, spend excess travel on the arc
        // around them. Do not pull them along or home in on a dodging target.
        const radial = this.p.clone().sub(other.p).setZ(0)
        const gap = radial.length()
        const step = movement.length()
        if (
          gap > 0 &&
          step > 0 &&
          movement.dot(radial) > 0 &&
          radial.clone().add(movement).length() > turnRadius
        ) {
          const r = Math.max(gap, turnRadius)
          const outward = (r * r - gap * gap - step * step) / (2 * gap)
          radial.normalize()
          const across = Math.sqrt(Math.max(0, step * step - outward * outward))
          movement.set(
            radial.x * outward - radial.y * across,
            radial.y * outward + radial.x * across,
            0,
          )
        }
      }
      if (this.id === 314 || this.id === 331) {
        // Preserve the forward arc in empty space. At close range keep the
        // landing on the attacker's side so the cut can reach the opponent.
        const relative = other.p.clone().sub(this.p)
        const forward = direction(this.face)
        const along = relative.dot(forward)
        const across = relative.x * forward.y - relative.y * forward.x
        if (along > 0 && Math.abs(across) < 19 && other.state !== 'dodge')
          movement.clampLength(0, Math.max(0, along - 26))
      }
      this.move(movement)
    }
    // Do not let generic attack recovery switch to idle mid-flight.
    if (this.airborneLaunch && this.jumps) return
    // Follow the directional TargetPose's own POS link. 103 and 105
    // land on 112, while 104 and 106 land on the opposite side (113).
    if (
      (this.state === 'launch' ||
        this.state === 'down' ||
        (this.state === 'hurt' && [102, 114, 115].includes(this.id))) &&
      rules.rise[this.clip.recovery] &&
      this.time + 1e-8 >= this.span
    ) {
      if (this.hp > 0) {
        this.jump = this.jumps = this.vz = 0
        // A spear vortex spends part of its recovery in suspension.
        // Count that lead once in the time from impact to the first roll.
        const suspended = Math.max(0, this.reactionLead - reactionBlend)
        this.start('down', this.clip.recovery, 30, Infinity, this.targetValue)
        this.time = suspended
        this.plan = ''
      } else this.start('dead', 98, 25)
      return
    }
    // A valid press can still land before its NextPose exit. Discard
    // that reservation before spending rage or starting another attack.
    if (this.link && this.groundedAirAttack) this.link = undefined
    if (this.link && this.clip.start + this.f + 1e-6 >= this.link.end) {
      const { target, prepaid, early, frame } = this.link
      this.link = undefined
      this.attack('@' + target, other, aim, target, prepaid, early, frame)
      if (this.time === 0) return
    }
    if (this.state === 'dodge') this.move(this.roll.clone().multiplyScalar(dt * 145))
    if (
      !this.free &&
      ((this.recoveryTrack ? this.time > this.span + 1e-8 : this.time >= this.span) ||
        ((this.state === 'attack' || this.state === 'hop' ||
          (this.state === 'block' && edition === '9.07')) && this.span - this.time < 1e-8))
    ) {
      if (this.state === 'attack') {
        if (this.jumps && ninjaShift(this.id)) {
          const rise = this.jumpAfterShift
          this.takeoff = rules.jump.poses[0]
          this.vz = rise ? rules.jump.high : rules.jump.fall - dt * rules.jump.gravity
          this.start('air', this.takeoff + Number(!rise))
          if (rise) {
            // A new press on the handoff tick belongs to the next
            // shift. The outgoing attack already consumed its own jump.
            if (input.command === 'jump' && input.jumpHeld) this.shiftWindow = shiftWindowTicks
            this.emit('sound', 'qfhijump')
            if (!this.enemy) this.emit('tech', '忍刀飞天')
          }
          return
        }
        this.applyStatus()
        if (this.id === 469) {
          this.hp = 0
          this.start('dead', 98, 25)
          return
        }
      }
      if (this.state === 'attack' && follow[this.id]) {
        if (this.id === 374) {
          const join = baseAt(data.moves[375], 0).sub(baseAt(this.clip, this.length))
          this.move(join.applyAxisAngle(new V(0, 0, 1), Math.PI - this.face))
        }
        if (landingPoses.has(follow[this.id]) && this.jumps) return
        // Aim once at takeoff. The target can still move out of the way.
        const turn = this.id === 312 && this.locked && other.state !== 'dodge'
        if ((this.id === 313 || (this.id === 572 && !this.closeWhirlwind)) && this.locked && other.state !== 'dodge')
          this.face = angle(other.p.clone().sub(this.p))
        if (this.id === 293 && this.locked && other.state !== 'dodge') {
          const delta = other.p.clone().sub(this.p)
          const heading = angle(delta)
          if (Math.abs(diff(heading, this.face)) < 1.15) this.face = heading
        }
        if (
          this.locked &&
          other.state !== 'dodge' &&
          (this.id === 372 ||
            (this.id >= 350 && this.id < 364) ||
            (this.id >= 452 && this.id <= 455))
        ) {
          this.face = angle(other.p.clone().sub(this.p))
        }
        // The ball persists across the pose transition. Its pulse must
        // not suppress the independently active weapon and limb contacts.
        const remainingPulse = this.pulseAt - this.time
        const transfer = edition === '9.07' && this.id === 257 && other.id === 176
          ? this.clip.transition + 5 * dt : autoBlendSeconds(this.id)
        this.start('attack', follow[this.id])
        if (this.id === 294) this.sphereReadyAt = remainingPulse
        this.blendSeconds = transfer
        this.span = automaticSpan(this.id, transfer)
        if (turn) this.secondHeading = angle(other.p.clone().sub(this.p))
        return
      }
      // The last stagger tick still belongs to the impact. A held guard
      // resumes immediately, without also applying a walk or hop this tick.
      if (this.state === 'block' && edition === '9.07') {
        if (input.guard) this.start('guard', this.weapon.guard.stance)
        else this.start('idle', this.rig.idle)
        return
      }
      // A guard sampled while hurt cannot block the contact on the
      // recovery tick. Read held input again on the next simulation tick.
      const recovering = !!this.recoveryTrack
      this.start('idle', this.rig.idle)
      if (recovering) return
    }
    if (!this.free) return
    if (cmd === 'feign' && !this.jumps && data.moves[117]) {
      this.face = aim
      this.start('feign', 117)
      return
    }
    if (cmd === 'switch') {
      this.equip(cmd)
      return
    }
    if (cmd === 'dodge' && this.cool <= 0 && !this.jump) {
      this.roll.copy(dist ? move : direction(aim).negate())
      this.face = angle(this.roll)
      this.cool = 0.85
      this.start('dodge', 176, 29, 0.39)
      this.emit('sound', 'flip')
      return
    }
    // Test support when the press resolves (release or hold threshold).
    // An early air press is consumed here, never queued until landing.
    if (cmd === 'jump' && !this.jumps && !this.jump) {
      const bearing = diff(angle(move), input.moveYaw ?? aim)
      const side =
        !dist || Math.abs(bearing) < Math.PI / 4
          ? 0
          : Math.abs(bearing) > (3 * Math.PI) / 4
            ? 3
            : bearing > 0
              ? 1
              : 2
      // Side and back jumps launched out of a walking step carry more
      // speed than a tap from rest. The forward run has its own ramp.
      // Count only steps taken before pressing jump. Holding back and
      // jump together from rest must still use the measured 157 launch.
      const stride = this.state === 'move' ? clamp((this.time - chargeTime) / 0.15, 0, 1) : 0
      const launch = side === 0
        ? this.runSpeed || rules.walkSpeed[0]
        : rules.backJumpSpeed + (88 - rules.backJumpSpeed) * stride
      this.drift.copy(move).multiplyScalar(dist ? launch : 0)
      this.jumps = 1
      this.takeoff = rules.jump.poses[side]
      this.vz = high ? rules.jump.high : rules.jump.short
      this.start('air', this.takeoff)
      this.emit('sound', 'qfhijump')
      if (takeoffStrike) cmd = takeoffStrike
    }
    if (direct(cmd) || ['light', 'heavy', 'thrust', 'ult'].includes(cmd)) {
      // Input is decoded at the start of a tick. Gravity can put the
      // fighter down before a neutral click resolves on that same tick.
      if (edition === '9.07' && landed && this.wi >= 0 && direct(cmd) &&
          neutralAir.has(Number(cmd.slice(1)))) cmd = 'light'
      const sourceDrift = this.drift.length()
      this.attack(cmd, other, aim)
      this.jumpAfterShift = shiftHeld && ninjaShift(this.id)
      // Simultaneous takeoff and neutral attack in the Windows traces
      // went straight into the aerial pose without gaining altitude.
      // `cmd` may already have been consumed as a neutral light when the
      // Space release and mouse click land on the same 60 Hz sample. Every
      // weapon's neutral air pose uses the same takeoff fallback here.
      const airborneTakeoff = this.time === 0 && this.jumps > 0 && this.jump <= 5 &&
        (dist || sourceDrift > 1) && neutralAir.has(this.id)
      if (
        (takeoffStrike || launchClick || airborneTakeoff) &&
        (!this.jump || airborneTakeoff) &&
        (!dist || airborneTakeoff) &&
        this.state === 'attack' &&
        neutralAir.has(this.id)
      ) {
        // In the zero-height 9.07 trials the landing link replaced
        // the aerial chain. A later, airborne click can still chain.
        this.vz = this.jumps = 0
        if (airborneTakeoff) this.jump = 0
        this.drift.set(0, 0, 0)
      }
      return
    }
    const guard = this.wi >= 0 && input.guard && !this.jumps
    const hop = input.hop ? 'WDAS'.indexOf(input.hop) : -1
    if (hop >= 0 && !cmd && !guard && !this.jumps && !this.hold) {
      this.face = aim
      this.start('hop', rules.hops[this.wi < 0 ? 7 : this.wi][hop])
      return
    }
    const heading = guard || input.aim != null ? aim : dist ? angle(move) : this.face
    this.face += clamp(diff(heading, this.face), -0.28, 0.28)
    // Movement is camera-relative. A turning actor or a lagging lock-on
    // camera must not make a held forward diagonal switch to a sidestep.
    const moveYaw = input.moveYaw ?? heading
    const rel = diff(angle(move), moveYaw)
    const walk =
      Math.abs(rel) <= Math.PI / 4 + 1e-6
        ? 0
        : Math.abs(rel) >= (3 * Math.PI) / 4 - 1e-6
          ? 3
          : rel > 0
            ? 1
            : 2
    let id = this.rig.idle,
      state = 'idle'
    if (this.jumps) {
      state = 'air'
      id = this.takeoff + Number(this.vz < rules.jump.fall)
    } else if (!guard && !dist && (landed || (this.state === 'land' && this.time < this.span))) {
      id = 180
      state = 'land'
    } else if (guard) {
      id = this.weapon.guard.stance
      state = 'guard'
    } else if (dist && walk === 0) {
      state = 'run'
      id = rules.run.pose
    } else if (dist) {
      state = 'move'
      id = rules.walk[walk]
    }
    if (id !== this.id || state !== this.state) this.start(state, id)
    if (state === 'run') {
      const { loopStart } = this.clip
      if (this.f >= this.length)
        this.f = loopStart + ((this.f - this.length) % (this.length - loopStart))
      const { accel, drag, lateral } = rules.run
      const limit = rules.run.limit * ((this.bonus(5) || 100) / 100)
      // Ground drive falls off with the fourth power of the speed ratio.
      const v = this.runSpeed + dt * accel * (1 - (this.runSpeed / limit) ** 4)
      this.runSpeed = v - dt * drag * v * v
      const runHeading = moveYaw + Math.atan(Math.tan(rel) * lateral)
      const advance = direction(runHeading)
      // Repeated projections at contact amplify even sin(pi)'s rounding error
      // into a sidestep. Preserve a straight approach along the contact line.
      const toOther = other.p.clone().sub(this.p).setZ(0)
      if (toOther.lengthSq() > 0 && toOther.normalize().dot(advance) > 1 - 1e-10)
        advance.copy(toOther)
      this.move(advance.multiplyScalar(dt * this.runSpeed))
      return
    }
    if (state === 'air' || state === 'land') this.f = Math.min(this.length, this.f)
    else this.f %= this.length
    if (dist && !this.jumps && !guard)
      this.move(
        move.clone().multiplyScalar(dt * rules.walkSpeed[walk] * ((this.bonus(5) || 100) / 100)),
      )
  }
  check(other: Fighter, probe?: Probe, replay = false, afterConfirm?: (() => void)[]) {
    const dummy = probe === 'stationary-test-target'
    if (this.state !== 'attack' || this.enteringAction || other.hp <= 0) return
    const frame = this.clip.start + this.f
    // Use the latest open interval when a POS entry extends past the
    // next interval (notably 562). Never extend a window past its pose.
    let active = -1
    for (const [i, [a, b]] of this.clip.hits.entries()) {
      if (frame + 1e-6 >= a && frame < b + 1 - 1e-6) active = i
    }
    if (this.id === 367) {
      if (active < 0 || this.hits.size || other.id === 367) return
      const delta = other.p.clone().sub(this.p)
      delta.z += other.jump - this.jump
      // 9.07.16: reaches 24 on entry, 36 after ~106 ms and misses 54.
      // Interpolate only between measured radii inside the POS interval.
      if (delta.length() > Math.min(45, 24 + 120 * this.time)) return
      const [, , fallback, push, , stun, front, back, left, right] = this.clip.hits[active]
      const side = incomingSide(diff(angle(delta) + Math.PI, other.face))
      this.hits.add(active)
      other.start('launch', [front, right, left, back][side] || fallback, 30, 0, stun)
      other.reactionScale = push
      other.chain = other.chainTime = 0
      return
    }
    const spin = this.id === 293,
      thrust = this.id === 294
    if (!replay)
      for (const [from, to, duration, r, g, b] of this.clip.drags) {
        if (this.f > 0 && frame >= from && frame < to + 1) {
          if (spin || thrust)
            streak(
              this.oldEdge,
              this.oldTip,
              this.edge,
              this.tip,
              (r << 16) | (g << 8) | b,
              duration,
            )
          else
            streak(
              this.oldHilt,
              this.oldTip,
              this.hilt,
              this.tip,
              (r << 16) | (g << 8) | b,
              duration,
            )
        }
      }
    // A separate launcher or combo can have its own contact envelope.
    const airStrike = edition === '9.07' && !this.liftChain && !this.linkedEntry &&
      (airPose(this.id) || this.id === 342)
    // During the late pivot on 287 the padded shaft touches before
    // the visible weapon. Check the same skin for the arm and shaft.
    const turningThrust = edition === '9.07' && this.id === 287 &&
      this.link?.early && this.link.frame >= 20
    // During a close pass the padded shoulder can still overlap
    // after the sword or descending twin spike has cleared the skin.
    const skinContact = turningThrust || this.passingThrust || this.linkedPlunge
    // A change of POS interval is not an exit. Keep observing an
    // existing overlap until the weapon actually clears the target.
    const touching = () => this.sensor.touching || this.leftSensor.touching
    const sweep = (activeStrike = true) => {
      const pairedOverlap =
        !!this.rig.model.left && (this.sensor.touching || this.leftSensor.touching)
      // The passing cut of 299 and off-hand sweep of 523 graze a moving
      // target. The recorded contacts are single impacts on these paths.
      // 560/561 also sweep across adjacent triangles without clearing
      // the body. Require a separating plane before another entry.
      const grazingCut = airStrike || [299, 523, 560, 561].includes(this.id) ||
        (edition === '9.07' && (this.id === 234 || this.id === 418))
      // During a plunge the padded attack box can extend beyond the
      // visible blade or fist. Use the model bounds on both hands.
      const visibleOnly =
        skinContact ||
        // P08 at 01:34.1 shows both contacts on a full, unbranched
        // right cut. When already pivoting into a pursuit, the second
        // pass can clip the fall with the padded box alone. An
        // immediate sidestep into a cut carries the wider sweep
        // for about three extra keys (two ticks per key).
        (edition === '9.07' && ((this.id === 302 && active === 1 && this.link &&
          other.state === 'down' && (this.approachStep < 2 || this.link.frame > 8 + 1.5 * this.approachStep)) ||
          (this.id === 239 && this.linkedEntry &&
            (other.state === 'rise' || (other.roseToIdle && other.time < reactionBlend))))) ||
        (edition === '9.07' && this.id === 253 && this.linkedEntry) ||
        (airStrike && [342, 410, 478].includes(this.id))
      // The second 287 interval is the forward thrust (reaction 98).
      const shaftOnly = this.id === 282 || (this.id === 287 && this.linkedEntry && active === 0)
      const right = this.sensor.sweep(
        partIndex(this.rig.model),
        other.rig,
        this.oldHilt,
        this.hilt,
        this.oldRotation,
        this.bladeRotation,
        activeStrike && !shaftOnly && !visibleOnly,
        grazingCut,
      )
      if (!this.rig.model.left) return right
      const left = this.leftSensor.sweep(
        partIndex(this.rig.model.left),
        other.rig,
        this.oldLeftHilt,
        this.leftHilt,
        this.oldLeftRotation,
        this.leftRotation,
        activeStrike && !visibleOnly,
        grazingCut,
      )
      return {
        point: right.point ?? left.point,
        // Both hands participate in the same authored cut. A second tip
        // touching while the first stays inside is still one crossing.
        entered: !pairedOverlap && (right.entered || left.entered),
        overlap: right.overlap ?? left.overlap,
      }
    }
    if (active < 0 || (spin && !this.f)) {
      const reentered = touching() && sweep(false).entered
      if (reentered || !touching()) this.clearContact()
      return
    }
    const zones = this.clip.zones[active] || []
    const charging = this.id === 310,
      landing = this.id === 331
    const delta = other.p.clone().sub(this.p),
      w = this.tigerDraw || this.tigerKick ? weapons[7] : this.weapon
    const wave = landing ? landingWave(this.clipTime(), this.rig.group) : null
    const canCut = zones.includes('weapon') && !charging
    // When POS explicitly includes both weapon and legs, the generic
    // limb capsules would otherwise inflate the whole swept volume.
    // In the 282 → 283 vault this can hit a target the foot clears.
    const linkedStrike = edition === '9.07' && this.linkedEntry
    const narrow =
      (linkedStrike && (this.narrowLink || [253, 414, 417, 433, 471, 472].includes(this.id))) ||
      (airStrike && !airKick(this.id)) ||
      (this.plantedKick && other.state !== 'guard') ||
      other.state === 'down' ||
      other.state === 'feign' ||
      (canCut && (zones.includes(7) || zones.includes(3)))
    let cut = canCut ? sweep() : null
    // The 9.07 airborne gauntlet dive passes over an extended shin
    // without connecting. Require the fist to reach the body column on
    // a standing target. Keep the moving surface for fallen opponents.
    if (airStrike && this.id === 410 && cut && other.free && !other.jumps) {
      const p = cut.point ?? cut.overlap
      if (p && Math.hypot(p.x - other.p.x, p.y - other.p.y) > bodyGap) cut = null
    }
    if (!canCut) {
      this.sensor.reset()
      this.leftSensor.reset()
    }
    // Downed and rising opponents still have a moving skinned surface.
    // Neither state makes a real weapon crossing disappear.
    const prone = other.state === 'down' || other.state === 'feign' || other.state === 'rise'
    // Check the linked 232 hand against the moving skin as well.
    // During a committed kick pivot, test the whole shin against
    // the skin. The ankle envelope alone reaches around the torso.
    const limbSurface = skinContact || this.jabExtension || (this.narrowLink && this.id !== 438) ||
      (this.turningKick && this.link?.early)
    const meshBox = prone || limbSurface || (linkedStrike && [414, 433, 471].includes(this.id))
    const heel = linkedStrike && this.id === 249 && !this.plantedKick
    let hit =
      meshBox && zones.includes('effect') ? this.poseFx?.boxContact(this.sensor, other.rig) : null
    if (!hit && zones.includes('effect') && this.lingering)
      hit = this.lingering.boxContact(this.sensor, other.rig)
    if (!hit)
      for (const [bone, radius] of [
        [13, 7],
        [11, 9],
        [2, 9],
        [0, 9],
        [4, 6],
        [8, 6],
      ]) {
        const p = new V().setFromMatrixPosition(other.rig.bones[bone].matrixWorld)
        if (
          (spin || (thrust && this.time + 1e-8 >= this.sphereReadyAt)) &&
          this.spear.contains(p, radius)
        ) {
          hit = p
          break
        }
        if (charging) {
          if (
            this.clipTime() >= this.clip.fx.AttackWave01.keys[0][0] &&
            this.bladeFinish?.chargeContact(p, radius)
          ) {
            hit = p
            break
          }
          continue
        }
        if (!hit && wave && wave(p, radius)) hit = p
        if (
          !hit &&
          this.bladeSpin &&
          zones.includes('effect') &&
          this.bladeFinish?.waveContact(p, radius)
        )
          hit = p
        if (!hit)
          for (const zone of zones) {
            if (typeof zone !== 'number') continue
            // A weapon and its gripping arm share the same striking surface.
            if (airStrike && canCut && zone >= 15) continue
            const sourceBone = this.rig.bones[zone]
            const joint = new V().setFromMatrixPosition(sourceBone.matrixWorld)
            const parent = new V().setFromMatrixPosition(sourceBone.parent.matrixWorld)
            // Use the narrower limb envelope during a fall. Weapon
            // sweeps and effect boxes still test the moving skin.
            // The leading knee in a long stance protrudes well beyond
            // the torso. Use its lower-leg radius for a landing cut.
            const leg = bone === 4 || bone === 8
            const shin = (airStrike && this.id === 342) || (linkedStrike && this.id === 472)
            const targetRadius = leg && shin ? 3 : radius
            const extension = linkedStrike && (
              (this.id === 417 && zone === 17) ||
              ((this.id === 292 || this.id === 471) && (zone === 5 || zone === 9))
            )
            // The last POS joint is the ankle or wrist. The toe and
            // knuckle extend past it. Check both segments in the active
            // pose, whether or not a next command is already queued.
            if (extension || (heel && zone === 5)) {
              const end = zone === 17 ? 20 : zone + 1
              const tip = new V().setFromMatrixPosition(this.rig.bones[end].matrixWorld)
              if (segmentDistance(tip, joint, p) <= targetRadius + 2 &&
                  (!heel || this.sensor.limbContact(other.rig, tip, joint))) {
                hit = p
                break
              }
            }
            const distance = segmentDistance(joint, parent, p)
            const reach = narrow ? (extension ? 3 : 2) : 5
            if (distance <= targetRadius + reach) {
              // At the outer edge require a surface crossing. A heel
              // fully inside the body can already be past the skin.
              const surface = limbSurface || (heel && distance > targetRadius - 2)
              if (surface && !this.sensor.limbContact(other.rig, joint, parent)) continue
              hit = p
              break
            }
          }
        if (
          !hit &&
          zones.includes('effect') &&
          (this.poseFx?.contact(p, radius, meshBox) || this.lingering?.contact(p, radius))
        )
          hit = p
        if (hit) break
      }
    // Coalesce simultaneous body, weapon and effect contacts.
    if (this.id === 468 && this.hits.has(active)) return
    // 253 changes the lift coefficient between two adjacent POS windows.
    // A forearm remaining inside the same victim must not cause a second
    // launch. Keep fresh blade crossings eligible.
    if (this.id === 253 && active === 1 && this.hits.has(0) && other.id === 100 && !cut?.entered)
      return
    const enter = cut?.entered && (!this.inContact || this.hadWeapon)
    // P07 and P08: a continuous strike can overlap through several
    // weapon sweeps, body parts or effects. Recheck live contact each time.
    // The pulse clock ends with this pose. Basic stabs use actual re-entry.
    const poleContact =
      (this.id >= 283 && this.id <= 291) || spin || thrust || [562, 563, 571].includes(this.id)
    // 356 and 358 each drain 19 units twice in most VM traces.
    const pairedSlash = this.id === 356 || this.id === 358
    const sustained =
      [
        226, 230, 231, 235, 239, 240, 244, 258, 262, 267, 271, 272, 273, 274, 276, 277, 319, 325,
        326, 327, 368, 369, 372, 420, 422, 423, 424, 425, 426, 444, 466, 472, 473, 474, 556, 566,
        570,
      ].includes(this.id) ||
      (edition === '9.07' && (this.id === 569 || (this.lateralStep && this.linkedEntry))) ||
      pairedSlash ||
      poleContact ||
      charging ||
      landing ||
      this.bladeSpin ||
      this.id === 565 ||
      this.id === 572
    // The wrist and forearm can trail the edge through the same cut.
    // Only a fresh weapon crossing may repeat that cut in its POS window.
    // Generic POS zones often list effect without an EF attack volume.
    // An arm in such a move must not score again as its fist follows.
    const effectHitbox =
      zones.includes('effect') &&
      // 301 lists effect in POS but its EF has no attack volume. The
      // trailing forearm is part of the same swing as the blade.
      ((this.wi < 3 && !this.tigerDraw && this.id !== 301) ||
        this.poseFx?.volumes.length ||
        this.lingering?.volumes.length)
    const limbOnly = this.hits.has(active) && !effectHitbox && (!canCut || this.wi >= 2)
    // Each independently authored strike in the shadow cuts, thrusts and
    // hammer follow-through is allowed to make contact in its own window.
    // 255 has two distinct stabs. The hand and blade share a stab.
    const windowHit =
      this.id === 255 ||
      (!pairedSlash && this.id >= 350 && this.id <= 364) ||
      (this.id >= 451 && this.id <= 456) ||
      this.id === 487
    const fresh = windowHit
      ? !this.hits.has(active) && !!(hit || cut?.point || cut?.overlap)
      : sustained
        ? !!(hit || cut?.point || (poleContact && cut?.overlap)) &&
          this.time + 1e-8 >= this.pulseAt &&
          ((this.id !== 572 && this.id !== 565) ||
            !this.hits.size ||
            this.poseFx.volumes.some((layer) => layer.active))
        : enter || (!limbOnly && !this.inContact && !!hit)
    if (cut?.entered) this.hadWeapon = true
    // If the forearm arrived first, keep that overlap until the limb clears
    // or the weapon takes over. A subsequent blade exit still re-arms it.
    this.inContact = touching() || (!!hit && (!limbOnly || (this.inContact && !this.hadWeapon)))
    if (!this.inContact) this.hadWeapon = false
    // A guard reaction is one impact while the weapon remains inside the
    // defender. Sustained attacks may pulse for damage, but they must not
    // restart the same block pose every frame. A fresh surface crossing
    // still re-arms the hit, matching the native collision rule.
    if (other.state === 'block' && this.hits.has(active) && this.inContact && !cut?.entered)
      return
    // The first punch of a linked 420 can brush a raised arm before
    // the glove reaches the body. Require entry on the extension, not
    // the trailing arm. In the two guarded captures the damaging punch
    // arrived at ~36 units, leaving the victim in 121 through the flurry.
    if (linkedStrike && this.id === 420) {
      if (active === 0 && other.state === 'guard' &&
          (!cut?.entered || frame >= this.clip.hits[active][1] || delta.length() > 34)) return
      if (other.id === 121 && delta.length() > 35) return
    }
    if (!fresh || (other.state === 'dodge' && other.time < 0.31)) return
    hit = cut?.point ?? hit ?? cut?.overlap
    if (!hit) return
    // 276 alternates at 207–233 ms in the recorded 9.07 sequences.
    // Require the first sample past the pulse boundary for that sweep.
    // At the movement stop the opening blow of 565 pins the victim
    // through the next pulse. P08 and the wider 36-unit run instead
    // carry the victim away on the first contact.
    if (this.id === 565 && !this.hits.size) this.closeWave = delta.setZ(0).length() < 20
    if (sustained) {
      // Three pulses of 7.6 in the close 304 pursuit. Preserve the
      // standalone wave's period and recheck contact for every pulse.
      const extra = (this.id === 565 && linkedStrike) || this.id === 276 ||
        this.id === 472 || this.id === 556 || this.closeWave
      // In 18 native 566 traces the two HP drops were a median 268 ms
      // apart. The second falls on the launch reaction, pose 109.
      // 569 has two distinct contacts about a quarter-second apart.
      // Linked 572 pulses were about 0.23 s apart. Leave the P08
      // standalone cadence and the separate finishing slash intact.
      // Nine of ten close 562 recordings had two HP drops before
      // 563. The median separation was just over 0.30 s. Keep
      // testing the rising spear and the final slam independently.
      const period = this.id === 562 && this.poleLift > 0 ? 18 * dt :
        this.id === 566 ? 16 * dt :
        linkedStrike && this.id === 572 ? 14 * dt :
        this.id === 569 ? 15 * dt : rules.contactPeriod + (extra ? dt : 0)
      this.pulseAt = this.time + period
    }
    // A second blade crossing during the same whirlwind parry renews
    // guard stun. Only one impulse fits the observed 17-unit slide.
    // After returning to guard a new parry can push again.
    const continuingParry = edition === '9.07' && this.id === 374 &&
      this.hits.has(active) && other.state === 'block'
    this.hits.add(active)
    const [, , fallback, , pierce, , front, back, left, right, guardMove, guardHold] =
      this.clip.hits[active]
    // A vaulting body strike can already straddle the target on its
    // first active sample. Use the incoming trajectory in that overlap.
    const incoming = this.id === 292 && delta.length() < 19 ? this.face : angle(delta)
    const side = incomingSide(diff(incoming + Math.PI, other.face))
    const pose = [front, right, left, back][side] || fallback
    const previousPose = other.id,
      previousState = other.state
    const guarding =
      (other.state === 'guard' && other.time + 1e-8 >= other.guardReadyAt) ||
      (other.state === 'block' && (edition !== '9.07' || other.time < other.coverUntil - 1e-8))
    const blocked = guarding && !pierce
    const result = settleHit(
      w.stats.attack + this.bonus(3),
      (other.weapon?.stats.defense ?? 0) + other.bonus(4),
      this.clip.combat,
      other.hpUnits,
      other.rage,
      blocked,
    )
    this.damageUnits += result.lost
    this.strikes++
    other.hpUnits -= result.lost
    const priorRage = other.rage
    if (result.lost || !other.castingUltimate) other.rage = result.rage
    if (!blocked) {
      this.chain++
      this.chainTime = 1.24
    }
    if (blocked) {
      // Four frontal variations, then right, left and back. Hold the last frame
      // during guard stun. Keeping guard held returns directly to the stance.
      const chosen =
        other.weapon.guard.poses[
          side === 0 ? (this.guardVariant ?? Math.floor(rand() * 4)) : side + 3
        ]
      const guardAge = other.state === 'guard' ? other.time : 0
      // Include the current step when the next guard starts before
      // the previous one has expired.
      const remaining = other.state === 'block' ? other.coverUntil - other.time + dt : 0
      other.start('block', chosen)
      if (edition === '9.07') {
        // 9.07 replays show the same ~200 ms floor for 0 and 100 ms
        // holds. Longer holds overlap the six-key reaction. Live 9.07.16
        // guard-to-idle samples include about 100 ms of transition time,
        // part of which is already spent in the shared impact pause.
        const recovery = Math.max(other.length / 30, guardHold) + 1 / 30
        other.span = recovery + reactionBlend - guardStopTicks() * dt
        // 9.07.16 samples lose flag 0x1000 around one native update
        // before leaving the parry. Approximate that phase with two
        // POS keys. An overlapping guard keeps its remaining time.
        // Neither this estimate nor the return blend permits early input.
        const poll = 2 / 30
        const delay = Math.max(0, guardAge - Math.floor((guardAge + 1e-8) / poll) * poll)
        const carry = remaining > 0 ? remaining : Math.max(0, guardHold - guardAge)
        // Only the intermediate hold has a measured mid-pose gap.
        // For other durations preserve coverage to the return blend.
        other.coverUntil = guardHold <= 0.2 || guardHold > 0.3
          ? other.span
          : Math.min(other.span, guardHold - guardStopTicks() * dt + delay + carry)
        // Estimate the guard re-entry separately from counterattack
        // recovery. A side turn or a long slide takes longer to settle.
        const readyTicks = side === 0
          ? (guardAge >= 8 * dt && guardMove > 0 ? 2 : 0)
          : side !== 3 ? 4 : guardMove >= 5 ? 7 : 0
        other.guardReadyAt = readyTicks * dt
      } else other.span += guardHold
      other.reactionScale = continuingParry ? 0 : guardReactionScale(other.clip, guardMove)
      // Place the flash and steel impact on the defending weapon.
      const edge = other.tip.clone().sub(other.hilt)
      const u = clamp(hit.clone().sub(other.hilt).dot(edge) / (edge.lengthSq() || 1), 0, 1)
      hit = other.hilt.clone().addScaledVector(edge, u)
      const flash = other.clip.flash
      if (afterConfirm) afterConfirm.push(() => guardFlash(hit, flash))
      else guardFlash(hit, flash)
    } else this.applyHitReaction(other, active, pose, result.lost, dummy)
    // POS090 etc. describe the victim's flash and particles. W07BL
    // chooses a different impact sound for staggers, falls and launches.
    const impact = w === weapons[1] && !blocked ? data.fx.spearImpacts[pose] : undefined
    if (impact && other.id === pose) {
      other.poseFx = new PoseFx(other.rig, impact)
      other.poseFx.update(0)
    } else if (afterConfirm) afterConfirm.push(() => spark(hit, blocked))
    else spark(hit, blocked)
    this.emit(
      'sound',
      impact?.sound ??
        'w' +
          String(w.id).padStart(2, '0') +
          (blocked ? 'grd0' + (1 + Math.floor(rand() * 3)) : 'hit01'),
    )
    this.emit('hit', {
      other,
      attackPose: this.id,
      previousPose,
      previousState,
      window: active,
      frame,
      amount: result.lost / rules.hpScale,
      rageLost: Math.max(0, priorRage - other.rage),
      point: hit,
      blocked,
      spin,
      breakGuard: guarding && !blocked,
    })
    // In 9.07 the instantaneous HP effect of 468 resolves on contact,
    // including a successful parry. A miss still has the 469 fallback.
    if (edition === '9.07' && this.id === 468) {
      this.hp = 0
      this.start('dead', 98, 25)
    }
  }
  // Also used by the POS audit to measure a single unguarded contact
  // with the same source-specific timing as a live hit.
  applyHitReaction(other: Fighter, active: number, pose: number, lost: number, dummy = false) {
    const [, , , push, , stun] = this.clip.hits[active]
    const spin = this.id === 293
    if ((!other.castingUltimate || lost > 0 || !other.hp) && pose >= 103 && pose <= 106) {
      // A horizontal launch can interrupt a vertical one. Keep the victim
      // at the contact height so the impact cannot teleport them to the floor.
      if ((other.id === 100 || other.id === 118) && other.jump > 0 && other.launchPeak) {
        other.jumps = 1
        other.drift.set(0, 0, 0)
      } else if (
        !other.jumps ||
        !(other.state === 'air' || other.state === 'attack' || other.airborneLaunch)
      )
        other.jump = other.jumps = other.vz = 0
      other.start('launch', pose, 30, 0, stun)
      // For the two hammer blows the launch starts late in the strike.
      if (this.id === 322 || this.id === 323) other.reactionLead = 10 * dt
      if ((spin || this.closeWave) && !other.airborneLaunch) {
        // The victim is suspended through the first part of each P07
        // sphere impact. Allow one AMB step before the next live check.
        // Timing estimate from 6676–6694. Keep the full unbroken launch.
        other.reactionLead = rules.contactPeriod - (this.closeWave ? 0 : 1 / other.speed)
        other.span += other.reactionLead - reactionBlend
      }
      other.reactionScale = push
      if (edition === '9.07' && !other.airborneLaunch) {
        // The slam and both stages of the draw briefly suspend the
        // victim. Preserve the full launch after the stationary keys.
        if (this.id === 375 || this.id === 568 || this.id === 569) {
          other.reactionLead += 0.1
          other.span += 0.1
        }
        // The opening pass crosses the opponent before the flight
        // settles. 36 frontal 415 launches travelled a median 31 units.
        // 318 reaches ~10 units of knockback 200 ms after contact
        // and ~64 total. Delay the launch without cutting the last keys.
        if (this.id === 318) {
          other.reactionScale *= 0.94
          other.reactionLead += 3 * dt
          other.span += 3 * dt
        }
        if (this.id === 415 && !this.linkedEntry) other.reactionScale *= 0.5
        // The planted launch leaves about 139 units at the handoff.
        if (this.plantedHammer && this.locked && this.link?.target === 566) other.reactionScale *= 1.1
      }
    } else if (!other.hp && !dummy) {
      other.start('dead', 98, 25)
      other.jump = other.jumps = other.vz = 0
    } else if (lost > 0 || !other.castingUltimate) {
      const knockdown = !dummy && pose >= 95 && pose <= 99
      if (knockdown) {
        // A midair knockdown keeps the victim at the contact height.
        // This also applies to the last turn of 562 before the slam.
        const carry =
          ((other.id === 100 || other.id === 118) && (other.launchPeak || this.id === 562)) ||
          (other.state === 'down' && other.jumps)
        const drop = carry ? other.jump : 0
        other.start('down', pose, 30, 0, stun)
        other.jump = drop
        other.vz = 0
        other.jumps = drop > 0 ? 1 : 0
        if (drop) other.drift.set(0, 0, 0)
        // 274 starts the second kick while the first fall is still
        // sliding. HP leads the 95 reaction on the VM by 2–3 frames.
        if (this.id === 572 && this.closeWhirlwind && (pose === 97 || pose === 98))
          other.reactionLead = 0.23
        if (this.id === 274 && active === 0) other.reactionLead += 2 / 30
      } else {
        const motion = data.moves[pose] ? pose : 91
        // During the paired lift the second damage tick and the kick
        // share one flight. Replaying 100 from ground level drops the
        // victim instantly, then launches them again.
        const carried =
          motion === 100 &&
          (this.id === 356 || this.id === 357) &&
          (other.id === 100 || other.id === 118)
        if (!carried) other.start('hurt', motion, 30, 0, stun, this.id)
        // Eight 253 lifts: first HP loss precedes pose 100 by a median
        // 59.5 ms. Preserve the recorded flight from the first reaction.
        if (this.id === 253 && motion === 100) {
          other.reactionLead = 4 * dt
          other.launchLead += other.reactionLead
          other.span += other.reactionLead
        }
        // Only delay the start of the push. Its recovery timer stays on
        // the original POS clock, even when another hit interrupts it.
        if (motion >= 90 && motion <= 94) {
          if (this.wi === 0 && !this.tigerDraw) other.reactionLead = 0
          if (this.id === 276) other.reactionLead = 1 / 6
          if (this.id === 407 || this.id === 408) other.reactionLead = 0.15
          if (edition === '9.07') {
            if (this.id === 433 && this.linkedEntry) other.reactionLead = 0.15
            if (this.id === 461 && !this.tigerKick) other.reactionLead = 0.15
          }
        }
      }
      // The stance change displaces the receiver by ~36, not 30.
      other.reactionScale = dummy ? 0 : this.id === 431 ? push * 1.2 : push
      if (edition === '9.07') {
        if (!dummy && (pose === 109 || pose === 110)) {
          if (this.id === 233) other.recoil = 6
          if (this.id === 250) other.recoil = 4
          if (this.id === 352) other.recoil = -5
        }
        // After the dive the grounded victim stays near the impact
        // position for ~0.2 s. Keep the original fall clock.
        if (this.id === 559 && pose >= 95 && pose <= 99) other.reactionLead += 6 * dt
        // The last jab leaves a 36–42 unit gap at the draw.
        if (this.id === 409 && this.linkedEntry) other.reactionScale *= 0.9
        if (this.id === 244) other.reactionScale *= 0.84
        if (this.id === 231 && this.link?.target === 232 && this.narrowLink) {
          const windup = this.link.frame
          // A command on the thrust's contact key comes too late to
          // carry the previous footwork into the defender's recoil.
          const lead = clamp((5 - windup) * 2, 0, 1)
          other.reactionScale *= 1 + this.jabCarry * lead * clamp((Math.abs(windup - 3) - 0.5) * 2, 0, 1)
        }
        // Five 24-unit starts of the spear sweep gave a median
        // 65-unit gap before pursuit. At 36, preserve P07's full fall.
        if (this.id === 290 && pose === 96 && !this.linkedEntry && this.locked)
          other.reactionScale *= 1 - 0.2 * clamp(
            (36 - Math.hypot(other.p.x - this.p.x, other.p.y - this.p.y)) / 12, 0, 1,
          )
        // Recoil and step are measured separately from the 24-unit
        // starts. Delay the slide from 248 without adding guard stun.
        if (this.id === 370) other.reactionScale *= this.stride > 1 ? 1.5 : 1.4
        if (this.id === 248 && !this.linkedEntry) other.reactionLead += 5 * dt
        if (this.id === 442 && this.link?.target === 443 && this.link.early && this.approachStep && this.link.frame > 4)
          other.reactionLead += 2 * dt
        if (this.id === 438 && this.link?.target === 434) other.reactionScale *= 1.3
        if (this.id === 263 && this.linkedEntry && this.link?.target === 560) {
          const timing = this.link.frame
          const impact = this.clip.hits[0][0] - this.clip.start
          // The early draw and a late handoff both shorten the push.
          // Preserve the full stride when pivoting into the active cut.
          if (timing <= this.clip.intro * 30 + 1e-6 || timing >= impact - 3 - 1e-6)
            other.reactionScale *= 0.6
        }
        if (this.id === 275) other.reactionScale *= 1.14 + 0.06 * this.entryPressure
        if (this.id === 430 && !this.linkedEntry) other.reactionScale *= 1.1
        if (this.tigerDraw) other.reactionScale *= 1.23
      }
    }
    // The 293 vortex already accounts for the suspension above. Its
    // measured 176 roll input precedes the next sphere contact.
    if (edition === '9.07' && lost > 0 && !dummy && !spin && other.id === pose && fallMs[pose]) {
      // Aerial carries and longer source-specific suspensions may
      // outlast the measured ground transition. Never shorten them.
      other.span = Math.max(other.span, Math.round(fallMs[pose] / (1000 * dt)) * dt)
    }
  }
  ai(other: Fighter, level: number): Input {
    const delta = other.p.clone().sub(this.p),
      d = delta.length(),
      aim = angle(delta)
    const input: Input = { move: new V(), aim }
    if (level === 0 || !this.hp) return input
    const delay = [0, 0.48, 0.30, 0.18][level]
    const cue = this.prone ? 'rise' :
      ['hurt', 'block', 'launch'].includes(this.state) ? 'pressure' :
      ['guard', 'block'].includes(other.state) ? 'guard' :
      other.jumps ? 'air' : other.state === 'attack' ? 'attack' :
      ['hurt', 'rise', 'land', 'switch'].includes(other.state) ? 'opening' : 'neutral'
    // A change in the opponent's intent takes time to notice. Moving
    // between the guard pose and a parry does not restart that delay.
    if (cue !== this.observed) {
      this.observed = cue
      this.notice = cue === 'neutral' ? 0 : delay + rand() * 0.07
      if (this.notice) this.think = this.notice
    }
    this.notice -= dt
    if (this.prone) {
      this.think -= dt
      if (this.think <= 0) input.command = 'light'
      return input
    }
    // React to a nearby airborne opponent using the same input and physics.
    if (this.hold) {
      input.jumpHeld = true
      return input
    }
    this.think -= dt
    if (cue === 'guard' && !this.free) return input
    if (this.think <= 0 && this.notice <= 0) {
      const r = rand()
      this.think = [0, 0.74, 0.46, 0.27][level] * (0.65 + rand() * 0.7)
      if (rand() < 0.25) this.lateral *= -1
      if (
        this.free &&
        !this.jumps &&
        other.state === 'air' &&
        other.vz > 0 &&
        d <= this.weapon.range
      ) {
        this.plan = ''
        input.command = 'jump'
        input.jumpHeld = other.vz > rules.jump.short
        return input
      }
      if (cue === 'pressure' && this.rage >= 60 && d <= 38 && r < 0.25 * level) {
        this.plan = ''
        input.command = 'burst'
        return input
      }
      if (cue === 'guard' && this.free && !this.jumps && d <= Math.min(48, this.weapon.range)) {
        // Search affordable, legal entries in this form, including automatic
        // follow-ups. Piercing comes from the original POS Attack records.
        const entries = listFor(this.wi, this.rig.form).filter(([, id, , cost]) => {
          if ((cost && cost > this.rage) || d > (guardRange[id] ?? 48)) return false
          for (let p = id; p; p = follow[p])
            if (data.moves[p].hits.some((h) => h[4])) return true
          return false
        })
        const choice = entries[Math.floor(rand() * entries.length)]
        const breaker = choice?.[1] ?? (this.wi === 6 ? (this.rig.form ? 441 : 431) : 0)
        if (breaker) {
          this.plan = ''
          input.command = '@' + breaker
          return input
        }
      }
      if (cue === 'opening' && d <= this.weapon.range) this.plan = 'light'
      else if (other.state === 'attack' && d < 58 && r < 0.17 * level) {
        this.plan = rand() < 0.27 ? 'dodge' : 'guard'
      } else if (d > this.weapon.range - 4) this.plan = d < 76 && r < 0.21 * level ? 'thrust' : 'in'
      else if (this.rage >= rules.ultimateCost) this.plan = 'ult'
      else
        this.plan =
          r < 0.08 ? 'out' : r < 0.23 ? 'side' : r < 0.38 ? 'guard' : r < 0.55 ? 'heavy' : 'light'
      if (['thrust', 'dodge', 'ult', 'heavy', 'light'].includes(this.plan))
        input.command = this.plan
    }
    if (this.plan === 'guard') input.guard = true
    if (this.plan === 'in' && d > 30) input.move = direction(aim)
    if (this.plan === 'side') input.move = direction(aim + this.lateral * 1.57)
    if (this.plan === 'out') input.move = direction(aim + Math.PI)
    return input
  }
}
// The replay tracks the origin at the feet. A running fighter leans
// well in front of it. Use the last synchronized pelvis, spine and head
// to keep the bodies apart while ignoring the weapon and reaching arms.
function lean(f: Fighter, axis: T.Vector3, sign: number) {
  if (!f.free && f.state !== 'hurt' && f.state !== 'block' && !normalCut(f.id)) return 0
  const origin = f.rig.group.position
  let extent = 0
  for (const bone of [0, 11, 13]) {
    const world = f.rig.bones[bone].matrixWorld.elements
    extent = Math.max(
      extent,
      sign * ((world[12] - origin.x) * axis.x + (world[13] - origin.y) * axis.y),
    )
  }
  return extent
}
// In 9.07 a successful 299/470 continues through the launch lead-in.
// Both foot origins can cross (cup-001 at 111.8 s). The launch track
// already moves the victim, so pushing either body here changes its range.
function followsLaunch(a: Fighter, b: Fighter) {
  return (a.id === 299 || a.id === 470) && a.hits.size > 0 && b.state === 'launch'
}
export function separate(a: Fighter, b: Fighter, probe?: Probe) {
  const fixed = probe === 'stationary-test-target'
  const axis = b.p.clone().sub(a.p).setZ(0)
  let d = axis.length()
  // A forward run compresses the pair. In 24 stop-and-jump trials
  // both fighters eased apart for ~0.7 s after W was released. Only
  // restore spacing after an actual push, never on spawn or a hit.
  const resting = (f: Fighter) => f.state === 'idle'
  const running = a.state === 'run' || b.state === 'run'
  const canRecover = !fixed && edition === '9.07' &&
    (resting(a) || a.state === 'run') && (resting(b) || b.state === 'run')
  const restoring = canRecover && !running && a.runContact && b.runContact && d < 23.95
  if (!canRecover || (!restoring && !running)) a.runContact = b.runContact = false
  if (
    (Math.abs(a.jump - b.jump) >= 28 && a.id !== 356 && b.id !== 356) ||
    followsLaunch(a, b) ||
    followsLaunch(b, a)
  )
    return
  if (!d) axis.subVectors(b.previousPosition, a.previousPosition).setZ(0)
  if (!axis.lengthSq()) axis.set(1, 0, 0)
  axis.normalize()
  const sweep = wideSweep(a.id) || wideSweep(b.id)
  const drive = a.state === 'run' || b.state === 'run' || normalCut(a.id) || normalCut(b.id)
  const previousGap = Math.hypot(
    a.previousPosition.x - b.previousPosition.x,
    a.previousPosition.y - b.previousPosition.y,
  )
  // A change of posture alone must not generate a push. In particular,
  // don't snap to a wide sweep radius when starting at close quarters.
  // 556 drives the victim in front through the paired stabs, then
  // passes the target as the launch begins in the second POS window.
  const rush = a.id === 556 || b.id === 556
  const shadow = a.id === 355 || a.id === 356 || b.id === 355 || b.id === 356
  // In 27 frontal 566 routes the hammer and target end the step
  // about 24 units apart. Resolve the advance on both bodies before
  // the second blow. Keeping the ordinary 7-unit gap overshoots 316.
  const slam = edition === '9.07' && (a.id === 566 || b.id === 566)
  const pressing = slam || a.driving || b.driving || shadow || rush || swordDrive(a.id) || swordDrive(b.id)
  // 271 closes to about 16 units. During the alternating cuts of 276
  // the sideways recoil crosses the attack axis. Resolve pressure along
  // the attacker's heading so a lateral stagger cannot turn into a shove.
  const lead = a.id === 276 ? a : b.id === 276 ? b : null
  if (lead?.locked) {
    const forward = direction(lead.face).multiplyScalar(lead === a ? 1 : -1)
    const projection = axis.dot(forward)
    if (projection > Math.SQRT1_2) {
      d *= projection
      axis.copy(forward)
    }
  }
  // The falling body still displaces a nearby opponent. On a forward
  // recovery keep tangential motion so the roll can pass down either side.
  const slipping = a.feignRoll || b.feignRoll
  const envelope =
    a.state === 'feign' || b.state === 'feign' || slipping
      ? 20
      : shadow
        ? 14
        : rush
          ? 12
          : pressing
            ? (slam ? 21 : 16)
            : sweep
              ? 19
              : drive
                ? bodyGap + lean(a, axis, 1) + lean(b, axis, -1)
                : bodyGap
  const gap = restoring
    ? Math.max(bodyGap, d + (24 - d) * (1 - Math.exp(-4 * dt)))
    : clamp(previousGap, bodyGap, envelope)
  if (d >= gap) return
  if (running && canRecover) a.runContact = b.runContact = true
  // A pole vault and a travelling spin can cross the target. Keep the
  // weapon collision active even when skipping horizontal body separation.
  if (
    [a, b].some(
      (f) =>
        crossesTarget(f) ||
        (f.id === 292 && !f.chaseLift && f.clip.start + f.f <= f.clip.hits[0][1]) ||
        (f.bladeSpin &&
          f.f + f.clip.start >= f.clip.hits[0][0] &&
          f.f + f.clip.start <= f.clip.hits[0][1]),
    )
  )
    return
  // Resolve the approach along its normal only. Tangential motion is
  // untouched. The guard absorbs pressure even when there is no weapon hit.
  const depth = gap - d
  const approach = (f: Fighter) => f.p.clone().sub(f.previousPosition).dot(axis)
  const driveA = Math.max(0, approach(a))
  const driveB = Math.max(0, -approach(b))
  let shareB = depth / 2
  // Once the weapon has connected, the receiver's own reaction track
  // supplies the push. Do not apply the same drive a second time.
  if (!sweep && !pressing && driveA > driveB + 1e-6)
    shareB = normalCut(a.id) && a.hits.size ? 0 : Math.min(shareB, pushSpeed * dt)
  if (!sweep && !pressing && driveB > driveA + 1e-6)
    shareB = depth - (normalCut(b.id) && b.hits.size ? 0 : Math.min(shareB, pushSpeed * dt))
  if (fixed) shareB = 0
  const correct = (f: Fighter, amount: number) => {
    const start = f.p.clone()
    f.move(axis.clone().multiplyScalar(amount))
    return f.p.clone().sub(start).dot(axis)
  }
  // If the edge of the floor stops one fighter, the other has to yield.
  const pushed = shareB ? correct(b, shareB) : 0
  const left = depth - pushed + correct(a, pushed - depth)
  if (!fixed && left > 1e-6) correct(b, left)
}

export function endingDuration(player: Fighter, rival: Fighter) {
  let duration = 0.95
  for (const f of [player, rival]) {
    if (f.hp && f.castingUltimate && (!player.hp || !rival.hp)) {
      let remaining = f.span - f.time
      // Include the same transition time and step rounding used in tick().
      // Otherwise a lethal early strike truncates the longer Tai Chi chain.
      for (let id = f.id; follow[id]; id = follow[id]) {
        const next = follow[id]
        const blend = autoBlendSeconds(id)
        const span = automaticSpan(next, blend)
        remaining += Math.ceil(span / dt - 1e-8) * dt
      }
      duration = Math.max(duration, remaining + 0.08)
    }
  }
  return duration
}

export function tickEnding(player: Fighter, rival: Fighter) {
  // Finish the active strike without accepting inputs, AI or new hits.
  for (const f of [player, rival]) {
    if (f.hp && !f.castingUltimate) continue
    f.link = undefined
    f.tick({ move: new V() }, f === player ? rival : player)
    f.sync()
  }
}
