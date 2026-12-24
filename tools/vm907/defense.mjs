import { dual, replay } from './compare.mjs'
import { cases } from './spec.mjs'

// Native guard is an NPC order with a scheduling delay. Preserve the strict
// held-guard test and run a separate, labelled input control only when the
// trace records a particular recovery before the follow-up contact.
export function waitForObservedRise(row) {
  const v = row.take
  if (!row.guard || !dual(v) || dual(row.match) || row.match?.error) return
  const from = v.commands.at(-2)[2] - v.commands[0][2]
  const end = v.events.find((e) => e[1] === 1)[0]
  const last = v.events.findLast((e) => !e[1] && e[4] > 0)[0]
  const index = v.recovery.findIndex(([ms]) => ms - from > last && ms - from < end)
  if (index < 0) return
  const [at, pose] = v.recovery[index]
  const result = replay(cases.get(row.key), { ...v, waitForRise: index }, v.input, row.match.window)
  if (result.error) throw new Error(row.key + ' ' + result.error)
  const contact = result.events.find((e) => e[1] === 1)?.[0] ?? Infinity
  // Allow the same six-frame input retry budget as combo-lab plus one
  // frame for sampling. Do not count a roll after the follow-up hit.
  const performed = result.reactions.find(
    ([t, id]) => id === pose && t < contact && Math.abs(t - (at - from)) <= 117,
  )
  return { at: at - from, pose, result, performedAt: performed?.[0] ?? null }
}
