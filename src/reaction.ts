// 9.07 P0.POS. Loop bounds relative to Start, Action speed, Blend speed.
// tools/verify_source.py checks these against every actor's POS sections.
export const reactionLoops: Record<number, number[]> = {
  90: [7, 7, 1, 1],
  91: [7, 7, 1, 1],
  92: [7, 7, 1, 1],
  93: [7, 7, 1, 1],
  94: [7, 7, 1, 1],
  109: [20, 52, 2, 2],
  110: [3, 9, 1, 1.5],
  118: [4, 4, 1, 1],
  121: [23, 23, 1, 2],
}

// The timer runs within the action, before the exit blend. Single-key
// loops hold that key. Longer loops finish a cycle before playing the tail.
export function reactionTrack(id: number, last: number, targetValue: number) {
  const [first, end, action, blend] = reactionLoops[id]
  const fps = 30 * action
  const cycle = (end - first) / fps
  const exit = (end + 1) / fps
  const repeat = cycle
    ? Math.max(0, Math.ceil((targetValue - exit) / cycle - 1e-8)) * cycle
    : Math.max(0, targetValue - end / fps)
  return {
    seconds: exit + repeat + (last - end) / (30 * blend),
    frame(time: number) {
      if (time >= exit + repeat) return Math.min(last, end + 1 + (time - exit - repeat) * 30 * blend)
      if (time < end / fps) return time * fps
      if (!cycle || time >= end / fps + repeat) return end
      return first + ((time - end / fps) % cycle) * fps
    },
  }
}
