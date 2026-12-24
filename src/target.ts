// 9.07.16 sn13, distances in horizontal arena units. Q succeeded at 188
// but failed at 206. A selected target survived 232 and was lost by 250.
// The forward half-plane brackets the measured 85° / 97° acquisition tests.
export const acquisition = 200
export const releaseRange = 240
export function canTarget(distance: number, relativeYaw: number) {
  return distance <= acquisition && Math.cos(relativeYaw) >= 0
}
// Close combat is viewed almost side-on. At long range the view moves
// behind the player. Choose a side once and only swap it on a crossover.
export function sideAngle(distance: number) {
  return Math.atan2(90, Math.max(28, distance - 16))
}

// The native locked shot tilts up against the arena wall. On this open
// arena use the walkable rim as the horizontal limit, preserving the
// camera-to-subject distance as the view rises toward an overhead shot.
export function rimPitch(pitch: number, radius: number, onDeck: (distance: number) => boolean) {
  let hi = radius * Math.cos(pitch)
  if (onDeck(hi) || !onDeck(0)) return pitch
  let lo = 0
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2
    if (onDeck(mid)) lo = mid
    else hi = mid
  }
  return Math.min(1.47, Math.acos(lo / radius))
}
