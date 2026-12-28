import { airPose, data } from './harness.mjs'

// Independent check of the 9.07 wall clock against the transition field
// in the recording. Never substitute the effective time for the raw POS
// value when looking up a recorded chain.
export const blendMs = (from, to, authored) => {
  if (!authored || airPose(from) || airPose(to) || !data.moves[to].hits.length ||
      from >= 550 || to >= 550 || [295, 296, 297].includes(to) ||
      (to === from + 1 && [279, 432].includes(from))) return authored
  if (from === 290 && to === 288) return authored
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
