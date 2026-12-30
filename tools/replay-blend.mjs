import { airPose, data } from './harness.mjs'

const guardTicks = {
  '226-235': 7, '463-466': 7, '232-242': 7, '252-370': 12, '263-264': 5, '275-266': 5, '276-273': 10,
  '280-292': 6, '407-415': 10, '407-417': 6, '409-413': 8, '430-442': 4, '430-443': 8,
}

// Independent check of the 9.07 wall clock against the transition field
// in the recording. Never substitute the effective time for the raw POS
// value when looking up a recorded chain.
export const blendMs = (from, to, authored, afterIntro = 0) => {
  // Additional transition time measured against first contact, in
  // 60 Hz ticks. Keep the independent POS inversion in windows.mjs.
  const extra = guardTicks[from + '-' + to] ?? 0
  // At the earliest 304 exit two ticks of 565 overlap the cut.
  // After two intro keys, 565 retains a tick of overlap during the cut.
  // Late recordings use the full authored 350 ms handoff.
  if (authored && from === 304 && to === 565) {
    const keys = afterIntro * 30
    const overlap = Math.min(1, Math.max(0, (11.5 - keys) * 2)) +
      Math.min(1, Math.max(0, (13 - keys) * 2))
    return authored - (overlap * 1000) / 60
  }
  if (authored) authored += extra * 1000 / 60
  if (!authored || airPose(from) || airPose(to) || !data.moves[to].hits.length ||
      from >= 550 || to >= 550 || [295, 296, 297].includes(to) ||
      (to === from + 1 && [279, 432].includes(from))) return authored
  if (from === 290 && to === 288) return authored
  // Observed 9.07 contact gaps include the handoff after these pivots.
  if (from === 262 && to === 263) return authored + 1000 / 30
  if ((from === 250 && to === 251) || (from === 266 && to === 273)) return authored + 50
  if (from === 263 && to === 272) return authored + 11000 / 60
  if (from === 420 && to === 414) return authored + 150
  if (from === 461 && to === 462) return authored + 1000 / 30
  if (from === 249 && to === 371) return authored + 150
  if (from === 462 && to === 472) return authored + 1000 / 6
  if (to === 276 || to === 309) return authored + 1000 / 30
  if (to === 305 || (from === 231 && to === 232)) return authored + 50
  return authored + 1000 / 15
}

export function sameEntry(row, sourceBlend, entries) {
  const prev = row.route.at(-2)?.id
  return entries.find(([entry]) =>
    (prev && !row.route.at(-1).auto ? Math.round(blendMs(prev, row.id, entry)) : entry) ===
      Math.round(sourceBlend * 1000))
}
