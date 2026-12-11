// A celebration held over a quiet day (Dec 11, 2026, Ruben: "Celebration back the next day").
// Logging a Sympathy card keeps Today quiet. If that quiet hides a week-long milestone (all caught up, or the weekly
// goal), it is not lost for the week: it is remembered here and shown once, on a later local day of the same week,
// the first time Today opens and it is still true. Day-long milestones (the daily goal, Card a Day) are not held:
// their words would be wrong the next morning, and the next day earns its own.
// Pure decisions only (keys, local YYYY-MM-DD dates, the week, the recheck numbers); Today does the showing.

export type HeldKind = 'caught' | 'week'
/** What is kept on the phone, per agent: never the words (the weekly count in them would be stale). */
export type Held = { key: string; kind: HeldKind; week: string; on: string }

export const heldStoreKey = (agentId: string) => `rs-cele-deferred-${agentId}`

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const kindOf = (key: string): HeldKind | null => (key.startsWith('caught-') ? 'caught' : key.startsWith('week-') ? 'week' : null)

/** A held record read back from the phone, or null if there is none or it is not one we wrote (never an error). */
export function readHeld(x: unknown): Held | null {
  if (!x || typeof x !== 'object') return null
  const r = x as Record<string, unknown>
  if (typeof r.key !== 'string' || typeof r.week !== 'string' || typeof r.on !== 'string') return null
  if (!DAY_RE.test(r.week) || !DAY_RE.test(r.on)) return null
  const kind = kindOf(r.key)
  if (!kind || r.kind !== kind || r.key !== `${kind}-${r.week}`) return null
  return { key: r.key, kind, week: r.week, on: r.on }
}

/**
 * Today just found the one milestone this log completed (`hitKey`), while quiet. What to keep: a week-long one is held
 * for a later day, unless one is already held (the first one stays, with its own day). A day-long one is not held.
 * Returns the record to keep (possibly the existing one), or null when nothing is held.
 */
export function holdOnQuiet(hitKey: string, existing: Held | null, day: string, week: string): Held | null {
  if (existing) return existing
  const kind = kindOf(hitKey)
  if (!kind || hitKey !== `${kind}-${week}`) return null
  return { key: hitKey, kind, week, on: day }
}

/**
 * Today is open: what to do with a held celebration.
 *  - 'wait': it's still the day it was held (or the clock went back a day). Keep it.
 *  - 'drop': a new week, or it isn't true anymore (weekly count back under goal, or people waiting again). Forget it.
 *  - 'show': show it now, once.
 * Dates are compared as local YYYY-MM-DD strings, never times, so "next day" means the next calendar day.
 */
export function heldVerdict(h: Held, day: string, week: string, now: { weekCount: number; weeklyGoal: number; waiting: number }): 'wait' | 'drop' | 'show' {
  if (h.week !== week) return 'drop'
  if (day <= h.on) return 'wait'
  if (h.kind === 'week') return now.weekCount >= now.weeklyGoal ? 'show' : 'drop'
  return now.waiting === 0 ? 'show' : 'drop'
}
