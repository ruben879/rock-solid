import { addDays, parse, today, weekStart, ymd } from './dates.js'
import { birthdaysToday, dailyFromPeople, rankPool, rotation, SEVERELY_COLD, type BdayEntry, type Contact, type Profile, type Touch } from './model.js'
import { dueContactIds, type FollowUp } from './followUps.js'

/*
  The rules that make a day's Today list, in one place so the phone (Today) and the server (the morning nudge)
  run the same code. Nothing here touches the network or the phone's storage: callers pass in what they have.
*/

// ---------- The daily goal Today works from ----------
export const STARTER_DAILY_GOAL = Math.ceil((100 * 16) / 52 / 5)
const DB_DEFAULT_DAILY = 5
/** A profile as the app reads it: a never-set goal becomes the starter goal, and the week is 5 workdays. */
export function withGoals<P extends Profile>(p: P): P {
  const untouched = p.plan?.income === undefined
  const daily = untouched && p.daily_goal === DB_DEFAULT_DAILY ? STARTER_DAILY_GOAL : p.daily_goal
  return { ...p, daily_goal: daily, weekly_goal: daily * 5 }
}
/** The agent Today works from: the daily goal follows their people unless they set their own number. */
export function todayAgent<P extends Profile>(p: P, todayContacts: Contact[]): P {
  const auto = p.plan?.auto_goals !== 0
  const fromPeople = todayContacts.length ? dailyFromPeople(todayContacts, p) : 0
  return auto && fromPeople ? { ...p, daily_goal: fromPeople, weekly_goal: fromPeople * 5 } : p
}
/** Today's people: My Sphere only (no recruits, no leads), without New people still waiting from an entry import. Their touches drop out too. */
export function todaySphere(contacts: Contact[], touches: Touch[]) {
  const others = new Set(contacts.filter((c) => c.sphere === 'recruit' || c.sphere === 'lead').map((c) => c.id))
  return {
    contacts: contacts.filter((c) => c.sphere !== 'recruit' && c.sphere !== 'lead' && !c.import_batch_id),
    touches: others.size ? touches.filter((t) => !t.contact_id || !others.has(t.contact_id)) : touches,
  }
}

export const touchedSince = (touches: Touch[], since: string) =>
  new Set(touches.filter((t) => !t.is_group && t.contact_id && t.occurred_on >= since).map((t) => t.contact_id as string))

/**
 * A new day's list of rotation people (after the birthdays and follow-ups at the top, which keep first dibs and are
 * passed in as `top`). Coldest first since Dec 10, 2026, with no randomness anywhere:
 *   1. People already reached today, in the list and using spots (unchanged).
 *   2. Severely cold (coolness 1.5 or more), coldest first. Someone carried over from the last list who is this cold
 *      takes their coldness place in line, no bonus, no penalty.
 *   3. Whoever wasn't reached on the last list, in that list's order, if spots remain.
 *   4. Everyone else eligible, coldest first, until the goal is met.
 * A follow-up or occasion person is never also a rotation pick, however cold.
 */
export function newDayIds(a: {
  contacts: Contact[]; touches: Touch[]; agent: Profile; touchedThisWeek: Set<string>
  top: string[]; size: number; day: string; last: { day: string; ids: string[] } | null
}): string[] {
  const { contacts, touches, agent, touchedThisWeek, top, size, day, last } = a
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const doneToday = [...new Set(touches.filter((t) => !t.is_group && t.contact_id && t.occurred_on === day && byId.has(t.contact_id)).map((t) => t.contact_id as string))].filter((id) => !top.includes(id)).slice(0, size)
  const picked = [...doneToday]
  const has = new Set(picked)
  const take = (id: string) => { if (picked.length < size && !has.has(id)) { picked.push(id); has.add(id) } }
  const ranked = rankPool(contacts, agent, touches, touchedThisWeek, new Set([...top, ...doneToday]))
  for (const x of ranked) if (x.due && x.cool >= SEVERELY_COLD) take(x.c.id)
  if (last && last.day < day) {
    const reached = new Set(touches.filter((t) => !t.is_group && t.contact_id && t.occurred_on >= last.day).map((t) => t.contact_id as string))
    for (const id of last.ids) {
      const c = byId.get(id)
      if (c && !reached.has(id) && (!c.skip_until || c.skip_until <= day) && !top.includes(id)) take(id)
    }
  }
  for (const x of ranked) take(x.c.id)
  return picked
}

/**
 * Is this person on Today done? Birthdays need a touch today (or the card); everyone else, a touch this week.
 * Someone there for follow-ups (Dec 7, 2026) is done only once none of their follow-ups are still due: a touch
 * never finishes a follow-up, only its own Done does. `fuStillDue` says whether any open one is due today or earlier.
 */
export function doneOnToday(c: Contact, bd: BdayEntry | undefined, isFu: boolean, touches: Touch[], day: string, touchedThisWeek: Set<string>, touchedToday: Set<string>, fuStillDue = false) {
  if (bd) {
    if (bd.kind === 'card') {
      const since = ymd(addDays(parse(bd.on), -10))
      const cardSent = touches.some((t) => t.contact_id === c.id && !t.is_group && t.kind === 'card' && t.occurred_on >= since)
      const reachedSince = bd.on <= day && touches.some((t) => t.contact_id === c.id && !t.is_group && t.occurred_on >= bd.on)
      return cardSent || reachedSince
    }
    return touchedToday.has(c.id)
  }
  return isFu ? !fuStillDue : touchedThisWeek.has(c.id)
}

/**
 * The people still waiting on Today, in Today's order, for a day the phone hasn't built yet.
 * Same steps Today takes on the first open of a day: birthdays (at most half the spots), follow-ups, then the rotation.
 */
export function freshQueue(allContacts: Contact[], allTouches: Touch[], profile: Profile, last: { day: string; ids: string[] } | null, followUps: FollowUp[] = []): string[] {
  const { contacts, touches } = todaySphere(allContacts, allTouches)
  const agent = todayAgent(withGoals(profile), contacts)
  const day = ymd(today())
  const full = Math.min(30, Math.max(1, agent.daily_goal || 5))
  const touchedThisWeek = touchedSince(touches, ymd(weekStart()))
  const touchedToday = new Set(touches.filter((t) => !t.is_group && t.occurred_on === day && t.contact_id).map((t) => t.contact_id as string))
  const bdays = birthdaysToday(contacts, touches, followUps).slice(0, Math.max(1, Math.floor(full / 2)))
  const bdIds = bdays.map((e) => e.id)
  const fuDue = dueContactIds(followUps, day)
  // Each person once, however many of their follow-ups are due.
  const fuIds = contacts.filter((c) => fuDue.has(c.id) && !(c.skip_until && c.skip_until > day)).map((c) => c.id).filter((id) => !bdIds.includes(id))
  const size = Math.max(0, full - bdIds.length)
  let ids = newDayIds({ contacts, touches, agent, touchedThisWeek, top: [...bdIds, ...fuIds], size, day, last })
  if (ids.length > 0 && ids.length < size)
    ids = [...ids, ...rotation(contacts, agent, touches, touchedThisWeek, new Set([...ids, ...bdIds, ...fuIds]), size - ids.length).map((c) => c.id)]
  const byId = new Map(contacts.map((c) => [c.id, c]))
  return [...bdIds, ...fuIds, ...ids].filter((id) => {
    const c = byId.get(id)
    return c && !doneOnToday(c, bdays.find((e) => e.id === id), fuIds.includes(id), touches, day, touchedThisWeek, touchedToday, fuDue.has(id))
  })
}

// ---------- The morning nudge's words ----------
const ROTATION_START = Date.UTC(2026, 0, 1)
/** The two people the nudge names on this Lubbock date: two places further along each day, wrapping around. */
export function namedPair<T>(queue: T[], day: string): T[] {
  if (queue.length <= 2) return queue.slice(0, 2)
  const [y, m, d] = day.split('-').map(Number)
  const days = Math.round((Date.UTC(y, m - 1, d) - ROTATION_START) / 86_400_000)
  const start = (((days * 2) % queue.length) + queue.length) % queue.length
  return [queue[start], queue[(start + 1) % queue.length]]
}
const nameOf = (c: Pick<Contact, 'first_name' | 'last_name'>) => [c.first_name, c.last_name].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')
/** The nudge body for this queue, or null when the queue is empty (the caller keeps its usual words). */
export function queueBody(queue: Pick<Contact, 'first_name' | 'last_name'>[], day: string): string | null {
  if (!queue.length) return null
  if (queue.length === 1) return `${nameOf(queue[0])} is waiting to hear from you.`
  const [a, b] = namedPair(queue, day).map(nameOf)
  if (queue.length === 2) return `${a} and ${b} are waiting to hear from you.`
  const n = queue.length - 2
  return `${a}, ${b} and ${n} ${n === 1 ? 'other' : 'others'} are waiting to hear from you.`
}
