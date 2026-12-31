import { addDays, daysBetween, parse, today, weekStart, ymd } from './dates.js'
import { openOn, type FollowUp } from './followUps.js'
export type { FollowUp } from './followUps.js'

export type Role = 'agent' | 'coach' | 'broker'
export type Tier = 'A' | 'B' | 'C' | 'D' | 'U'
export type TouchKind = 'call' | 'text' | 'card' | 'popby' | 'facetoface' | 'email' | 'newsletter' | 'event'
  | 'coffee' | 'intel' | 'congrats' | 'invite' | 'social' | 'checkin' | 'capchat' | 'win' | 'oneonone' | 'stage'

export interface Brokerage {
  id: string
  name: string
  settings: {
    prizes?: number[]
    touch_goal?: number
    touch_mix?: Record<string, number>
    monthly_goals?: { call?: number; text?: number; card?: number }
    morning_note?: { id: string; text: string; from: string; starts: string; ends: string } | null
    /** People (besides brokers) the broker has given the Agents view (recruiting and retention). */
    recruiters?: string[]
    /** Besides the broker and coaches, who can post office announcements (admin, like Sarah and Haley). */
    office_posters?: string[]
    /** Where the office calendar comes from (set in SQL): the Google Calendar and the two schedule sheets. */
    office?: { calendar_id?: string; event_sheet_id?: string; lunch_sheet_id?: string }
  }
}

export interface Profile {
  id: string
  brokerage_id: string
  full_name: string | null
  email: string
  role: Role
  coach_id: string | null
  tier_days: Record<Tier, number>
  daily_goal: number
  weekly_goal: number
  card_rule: boolean
  plan: Record<string, number>
}

export interface Contact {
  id: string
  agent_id: string
  brokerage_id: string
  first_name: string
  last_name: string
  phone: string | null
  email: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  tier: Tier
  notes: string | null
  birthday: string | null
  home_anniversary: string | null
  wedding_anniversary?: string | null
  prior_touches: number
  added_on: string
  last_touch_on: string | null
  skip_until: string | null
  // Follow-ups live in their own table since Dec 7, 2026 (see followUps.ts). The old follow_up_on / follow_up_note
  // columns are still in the database but the app no longer reads or writes them.
  /** How to celebrate their birthday: text on the day (default), a card a few days early, both, or none. */
  birthday_plan?: BirthdayPlan | null
  home_plan?: BirthdayPlan | null
  wedding_plan?: BirthdayPlan | null
  /** Set while someone from an entry form import is a New person (not yet Kept). */
  import_batch_id?: string | null
  /** Spouse or partner (linked both ways). One card addressed to both counts for both. */
  partner_id?: string | null
  /** Recruit mode: 'recruit' people live only in the broker's Recruiting views. */
  sphere?: 'client' | 'recruit' | 'lead'
  current_brokerage?: string | null
  years_licensed?: number | null
  /** Agents view: the day they got their license (a congratulations card every year). */
  licensed_on?: string | null
  production_note?: string | null
  temperature?: 'A' | 'B' | 'watch' | null
  stage?: 'cold' | 'warm' | 'talking' | 'meeting' | 'joined' | 'nofit' | null
  stage_on?: string | null
  /** Frequency dial (Dec 30, 2026): -2 Much less, -1 Less, 0 Standard, 1 More, 2 Much more. Missing means Standard. */
  touch_dial?: number | null
  meeting_on?: string | null
  joined_on?: string | null
  source: string | null
}

export type BirthdayPlan = 'text' | 'card' | 'both' | 'none'


export interface Touch {
  id: string
  agent_id: string
  contact_id: string | null
  kind: TouchKind
  is_group: boolean
  note: string | null
  occurred_on: string
  created_at?: string
}

export interface Card {
  id: string
  agent_id: string
  contact_id: string | null
  recipient_name: string
  relationship: string | null
  occasion: string | null
  note: string | null
  sent_on: string
  counts_for_challenge: boolean
}

export interface Tally {
  agent_id: string
  month: string
  kind: string
  count: number
}

export const TIER_NAMES: Record<Tier, string> = {
  A: 'VIP',
  B: 'Advocates',
  C: 'Advocates',
  D: 'Advocates',
  U: 'Needs a tag',
}
/** The tiers agents pick from (plus ? for not tagged yet). C and D only exist in older data and behave like B. */
export const TIERS: Tier[] = ['A', 'B']
export const DEFAULT_TIER_DAYS: Record<Tier, number> = { A: 14, B: 30, C: 30, D: 30, U: 30 }

export const KIND_LABEL: Record<TouchKind, string> = {
  call: 'Call',
  text: 'Text',
  card: 'Card',
  popby: 'Pop-by',
  facetoface: 'Face to face',
  email: 'Email',
  newsletter: 'Newsletter',
  event: 'Event',
  coffee: 'Coffee or meal',
  intel: 'Market intel sent',
  congrats: 'Closing congrats',
  invite: 'Event invite',
  social: 'Social touch',
  checkin: 'Check-in',
  capchat: 'Cap progress chat',
  win: 'Win celebrated',
  oneonone: 'One-on-one',
  stage: 'Stage change',
}

export const fullName = (c: Pick<Contact, 'first_name' | 'last_name'>) => `${c.first_name} ${c.last_name}`.trim()
export const telOf = (p: string) => p.replace(/[^0-9+]/g, '')

// ---------- Rotation ----------
export function tierDays(p: Profile | null, t: Tier) {
  return (p?.tier_days?.[t] ?? DEFAULT_TIER_DAYS[t]) || DEFAULT_TIER_DAYS[t]
}

// ---------- Frequency dial (Dec 30, 2026) ----------
export type Dial = -2 | -1 | 0 | 1 | 2
/** The five stops, left to right. `x` scales the person's tier interval: Much less waits twice as long, Much more half as long. */
export const DIAL_STOPS: { v: Dial; label: string; x: number }[] = [
  { v: -2, label: 'Much less', x: 2 },
  { v: -1, label: 'Less', x: 1.5 },
  { v: 0, label: 'Standard', x: 1 },
  { v: 1, label: 'More', x: 0.75 },
  { v: 2, label: 'Much more', x: 0.5 },
]
/** Where this person's dial sits. Never touched (or anything unexpected) is Standard, so they behave exactly as before. */
export function dialOf(c: Pick<Contact, 'touch_dial'>): Dial {
  const v = Number(c.touch_dial)
  return (Number.isInteger(v) && v >= -2 && v <= 2 ? v : 0) as Dial
}
export const dialFactor = (c: Pick<Contact, 'touch_dial'>) => DIAL_STOPS.find((s) => s.v === dialOf(c))!.x
/**
 * Days between this person's cadence touches: their tier's interval times their dial. This is the one number
 * next due, coldness and coldest-first all run on. Changing tier keeps the dial; the dial scales the current tier.
 */
export function intervalDays(c: Pick<Contact, 'tier' | 'touch_dial'>, p: Profile | null) {
  return tierDays(p, c.tier) * dialFactor(c)
}
/** "About every 20 days · about 18 touches a year" for a given interval. */
export function intervalWords(days: number) {
  const every = Math.max(1, Math.round(days)), year = Math.round(365 / days)
  return `About every ${every} ${every === 1 ? 'day' : 'days'} · about ${year} ${year === 1 ? 'touch' : 'touches'} a year`
}

/** When this contact next comes up. Never-touched contacts are due now. The interval includes their dial, rounded to whole days. */
export function nextDue(c: Contact, p: Profile | null): Date {
  if (!c.last_touch_on) return parse(c.added_on)
  return addDays(parse(c.last_touch_on), Math.round(intervalDays(c, p)))
}

const TIER_ORDER: Record<Tier, number> = { A: 0, B: 1, U: 1, C: 2, D: 2 }

/** Each person's last one-on-one touch. Group emails and mailouts don't count: they're not "touching base". */
export function lastPersonal(touches: Touch[]) {
  const m = new Map<string, string>()
  for (const t of touches) if (!t.is_group && t.contact_id && (m.get(t.contact_id) ?? '') < t.occurred_on) m.set(t.contact_id, t.occurred_on)
  return m
}

/**
 * How "cold" someone is: time since their last one-on-one touch compared with how often they should hear from you
 * (their tier's interval times their frequency dial).
 * 1 = right on time, 2 = twice as long as it should be. Never touched counts as 1.5.
 */
export function coolness(c: Contact, p: Profile | null, last: Map<string, string>, plusDays = 0) {
  const d = last.get(c.id)
  if (!d) return 1.5
  return (daysBetween(parse(d), today()) + plusDays) / intervalDays(c, p)
}

/** Coolness at or above this is "severely cold": they outrank unfinished carryover on Today (Dec 10, 2026, provisional). */
export const SEVERELY_COLD = 1.5

export type Ranked = { c: Contact; cool: number; pastDays: number; due: boolean }

/**
 * Coldest first (Dec 10, 2026). The one order Today takes rotation people in, with no randomness anywhere:
 * higher coolness first (today's exact ratio; never touched is exactly 1.5), then more days past their interval
 * (never touched counts as 0 here, so at equal coolness someone with a real last touch goes first), then A before B,
 * then name A to Z ignoring case, then id, so the same inputs always give the same list.
 */
export function coldestFirst(a: Ranked, b: Ranked) {
  const an = fullName(a.c).toLowerCase(), bn = fullName(b.c).toLowerCase()
  return b.cool - a.cool || b.pastDays - a.pastDays || TIER_ORDER[a.c.tier] - TIER_ORDER[b.c.tier] ||
    (an < bn ? -1 : an > bn ? 1 : 0) || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0)
}

/**
 * Everyone who could take a rotation spot on Today, coldest first. Only one-on-one touches move someone's next turn:
 * a group email or mailed newsletter counts toward their 36, but they still get their personal call, text or card.
 * Who is eligible is unchanged: due by the end of this week, not reached since Monday, not skipped to next week.
 * `due` people come first; after them, whoever is closest to due (also coldest first), used only when too few are due.
 */
export function rankPool(contacts: Contact[], p: Profile | null, touches: Touch[], touchedThisWeek: Set<string>, exclude: Set<string>): Ranked[] {
  const last = lastPersonal(touches)
  const t = ymd(today())
  const left = Math.max(0, daysBetween(today(), addDays(weekStart(), 6)))
  const open = contacts.filter((c) => !exclude.has(c.id) && !touchedThisWeek.has(c.id) && (!c.skip_until || c.skip_until <= t))
  const scored = open.map((c): Ranked => {
    const d = last.get(c.id)
    return { c, cool: coolness(c, p, last), pastDays: d ? daysBetween(parse(d), today()) - intervalDays(c, p) : 0, due: coolness(c, p, last, left) >= 1 }
  })
  return [...scored.filter((x) => x.due).sort(coldestFirst), ...scored.filter((x) => !x.due).sort(coldestFirst)]
}

/**
 * Who comes up next on Today: the `want` coldest eligible people (see rankPool). Until Dec 10, 2026 this was a seeded
 * weighted lottery, so a very cold person could lose the draw day after day; now the coldest always come first.
 * If fewer than `want` are due, it fills with whoever is closest to due (unchanged).
 */
export function rotation(contacts: Contact[], p: Profile | null, touches: Touch[], touchedThisWeek: Set<string>, exclude: Set<string>, want: number) {
  return rankPool(contacts, p, touches, touchedThisWeek, exclude).slice(0, Math.max(0, want)).map((x) => x.c)
}

export function duePool(contacts: Contact[], p: Profile | null, touchedThisWeek: Set<string>, exclude: Set<string>) {
  const end = addDays(weekStart(), 6)
  const t = ymd(today())
  return contacts
    .filter((c) => !exclude.has(c.id) && !touchedThisWeek.has(c.id))
    .filter((c) => !c.skip_until || c.skip_until <= t)
    .filter((c) => nextDue(c, p) <= end)
    .sort(
      (a, b) =>
        nextDue(a, p).getTime() - nextDue(b, p).getTime() ||
        TIER_ORDER[a.tier] - TIER_ORDER[b.tier] ||
        fullName(a).localeCompare(fullName(b)),
    )
}

/** Repeating mix so each day's list blends calls and texts with a card or two (roughly the 6 / 6 / 2 personal-touch split). */
const MIX: Array<'call' | 'text' | 'card'> = ['call', 'text', 'card', 'text', 'call', 'text', 'call']

/**
 * Suggest the touch type this person is shortest on over the last 12 months, relative to the 6 calls / 6 texts / 2 cards mix.
 * When several types are equally short (for example, someone with no touches yet), the list position decides,
 * so a day's list comes out mixed instead of all calls. Any logged touch counts toward the 36 regardless of the suggestion.
 */
export function suggestKind(c: Contact, touches: Touch[], slot = 0): 'call' | 'text' | 'card' {
  const since = ymd(addDays(today(), -365))
  const n = { call: 0, text: 0, card: 0 }
  for (const t of touches) if (t.contact_id === c.id && t.occurred_on >= since && t.kind in n) n[t.kind as 'call']++
  const want = { call: 6, text: 6, card: 2 }
  const ratio = (k: keyof typeof n) => n[k] / want[k]
  const best = Math.min(ratio('call'), ratio('text'), ratio('card'))
  const tied = (['call', 'text', 'card'] as const).filter((k) => ratio(k) - best < 1e-9)
  if (tied.length === 1) return tied[0]
  for (let i = 0; i < MIX.length; i++) {
    const k = MIX[(slot + i) % MIX.length]
    if (tied.includes(k)) return k
  }
  return tied[0]
}

// ---------- Daily goal from the people you actually have ----------
/** One-on-one touches a year your people need: A's every 14 days, B's every 30 (or whatever your tier days are). */
export function yearlyTouches(contacts: Contact[], p: Profile | null) {
  return contacts.reduce((s, c) => s + 365 / tierDays(p, c.tier), 0)
}
/** Touches a workday (260 a year) to keep everyone in your database on schedule. */
export function dailyFromPeople(contacts: Contact[], p: Profile | null) {
  return contacts.length ? Math.min(30, Math.max(1, Math.ceil(yearlyTouches(contacts, p) / 260))) : 0
}
/** The daily goal a bigger database would need: the same mix of A's and B's, scaled to `people`. */
export function dailyForPeople(people: number, contacts: Contact[], p: Profile | null) {
  const avg = contacts.length ? yearlyTouches(contacts, p) / contacts.length : 365 / tierDays(p, 'B')
  return Math.min(30, Math.max(1, Math.ceil((people * avg) / 260)))
}

// ---------- Rolling 12-month thermometer ----------
export type Heat = 'hot' | 'warm' | 'cold' | 'new'
export const HEAT_NAME: Record<Heat, string> = { hot: 'On pace', warm: 'Behind', cold: 'Urgent', new: 'New' }
export const HEAT_ICON: Record<Heat, string> = { hot: '✓', warm: '–', cold: '!', new: '•' }

export function windowDays(c: Contact) {
  return Math.min(365, Math.max(0, daysBetween(parse(c.added_on), today())))
}

export function touchCounts(touches: Touch[]): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const t of touches) {
    if (!t.contact_id) continue
    const arr = m.get(t.contact_id)
    if (arr) arr.push(t.occurred_on)
    else m.set(t.contact_id, [t.occurred_on])
  }
  return m
}

export function score(c: Contact, byContact: Map<string, string[]>) {
  const start = ymd(addDays(today(), -windowDays(c)))
  const dates = byContact.get(c.id) ?? []
  return (c.prior_touches || 0) + dates.filter((d) => d >= start).length
}

export function target(c: Contact, goal: number) {
  return (goal * Math.max(30, windowDays(c))) / 365
}

/**
 * Status is about timing, not the yearly total:
 *  - On pace: touched recently enough for their tier.
 *  - Behind: due now, or past due by less than one more cycle.
 *    Also anyone with 6+ months of history who is under half their 36-touch pace.
 *  - Urgent: more than two full cycles since the last touch.
 *  - New: added in the last 30 days and not touched yet.
 */
export function heat(c: Contact, byContact: Map<string, string[]>, goal: number, days: Record<Tier, number> = DEFAULT_TIER_DAYS): Heat {
  const n = score(c, byContact)
  const age = daysBetween(parse(c.added_on), today())
  if (age < 30 && n === 0) return 'new'
  const every = (days[c.tier] || DEFAULT_TIER_DAYS[c.tier]) * dialFactor(c)
  const lastSeen = (byContact.get(c.id) ?? []).reduce((m, d) => (d > m ? d : m), c.last_touch_on ?? '')
  const since = daysBetween(parse(lastSeen || c.added_on), today())
  if (since > every * 2) return 'cold'
  if (since > every) return 'warm'
  if (age >= 182 && n / target(c, goal) < 0.5) return 'warm'
  return 'hot'
}

/**
 * Signal strength, 0 to 5, like phone bars: how long since your last one-on-one touch compared with their tier.
 * Pass each person's personal (non-group) touch dates, so a newsletter doesn't make everyone look freshly contacted.
 * Bars drop steadily as time passes: 5 right after a touch, 3 when they're due, 1 when it's been twice as long.
 * 0 = no personal touch yet.
 */
export function signal(c: Contact, byContact: Map<string, string[]>, days: Record<Tier, number> = DEFAULT_TIER_DAYS): number {
  const lastSeen = (byContact.get(c.id) ?? []).reduce((m, d) => (d > m ? d : m), '')
  if (!lastSeen) return 0
  const every = (days[c.tier] || DEFAULT_TIER_DAYS[c.tier]) * dialFactor(c)
  const r = daysBetween(parse(lastSeen), today()) / every
  return r <= 0.35 ? 5 : r <= 0.7 ? 4 : r <= 1 ? 3 : r <= 1.5 ? 2 : 1
}

// ---------- Goals ----------
export function countBetween(touches: Touch[], cards: Card[], from: string, to: string) {
  const t = touches.filter((x) => !x.is_group && x.occurred_on >= from && x.occurred_on <= to).length
  return t
}

export function cardWithin12Months(cards: Card[], name: string, before?: string) {
  const n = name.toLowerCase().replace(/\s+/g, ' ').trim()
  const from = ymd(addDays(today(), -365))
  return [...cards]
    .filter((c) => c.recipient_name.toLowerCase().replace(/\s+/g, ' ').trim() === n && c.sent_on >= from && (!before || c.sent_on < before))
    .sort((a, b) => b.sent_on.localeCompare(a.sent_on))[0]
}

// ---------- Card a Day coverage ----------
/**
 * Days covered by Card a Day. A day with a card written on it is "written".
 * Extra cards written on the same day cover nearby empty days: first catching up on missed days
 * in the 6 days before (never before their first card), then banking ahead on the next open days.
 */
export function cardCoverage(cards: Card[]) {
  const counting = cards.filter((c) => c.counts_for_challenge)
  const byDay = new Map<string, Card[]>()
  for (const c of counting) {
    if (!byDay.has(c.sent_on)) byDay.set(c.sent_on, [])
    byDay.get(c.sent_on)!.push(c)
  }
  const written = new Set(byDay.keys())
  // Nothing before someone's very first card can be "caught up": they hadn't started yet.
  const firstDay = [...written].sort()[0] ?? ''
  const covered = new Map<string, string>() // covered day -> day the card was actually written
  const coveredBy = new Map<string, Card>() // covered day -> the extra card that covers it
  for (const day of [...byDay.keys()].sort()) {
    const extras = byDay.get(day)!.slice(1) // the first card counts for its own day
    const base = parse(day)
    const tryDay = (n: number) => {
      const k = ymd(addDays(base, n))
      if (extras.length && k >= firstDay && !written.has(k) && !covered.has(k)) { covered.set(k, day); coveredBy.set(k, extras.shift() as Card) }
    }
    for (let n = -1; n >= -6 && extras.length; n--) tryDay(n)
    // Banked cards always sit on the next open days. Write a card on a banked day and the bank slides forward.
    for (let n = 1; n <= 60 && extras.length; n++) tryDay(n)
  }
  const has = (k: string) => written.has(k) || covered.has(k)
  return { written, covered, coveredBy, byDay, has }
}

// ---------- The yearly plan ----------
/** Take-home goal to closings to people needed. */
export function planNumbers(plan: Record<string, number> | undefined) {
  const p = { income: 80000, cap: 0, price: 275000, rate: 2.7, conversion: 12, ...(plan ?? {}) }
  const gci = p.income + p.cap
  const perDeal = p.price * (p.rate / 100)
  const deals = perDeal > 0 ? Math.ceil(gci / perDeal) : 0
  const dbNeeded = p.conversion > 0 ? Math.ceil(deals / (p.conversion / 100)) : 0
  return { gci, perDeal, deals, dbNeeded }
}

// ---------- Birthdays and anniversaries on Today ----------
/** Birthdays and wedding anniversaries can be saved without a year. They're stored with this placeholder year (a leap year, so Feb 29 works). */
export const NO_YEAR = '1904'
export const hasYear = (d: string | null | undefined) => !!d && !d.startsWith(NO_YEAR)
export type Occasion = 'birthday' | 'home' | 'wedding'
export const OCCASION_META: Record<Occasion, { field: 'birthday' | 'home_anniversary' | 'wedding_anniversary'; plan: 'birthday_plan' | 'home_plan' | 'wedding_plan'; name: string; icon: string; card: string; years: boolean }> = {
  birthday: { field: 'birthday', plan: 'birthday_plan', name: 'Birthday', icon: '🎂', card: 'Birthday', years: false },
  home: { field: 'home_anniversary', plan: 'home_plan', name: 'Home anniversary', icon: '🏡', card: 'Home Anniversary', years: true },
  wedding: { field: 'wedding_anniversary', plan: 'wedding_plan', name: 'Wedding anniversary', icon: '💍', card: 'Wedding Anniversary', years: true },
}
export const OCCASION_LIST: Occasion[] = ['birthday', 'home', 'wedding']
/** Card prompts show this many days before the day, until a card is logged. */
export const CARD_EARLY = { from: 5, to: 3 }
export const planOf = (c: Contact, o: Occasion): BirthdayPlan => (c[OCCASION_META[o].plan] as BirthdayPlan | null | undefined) ?? 'text'
/**
 * What a newly added birthday or anniversary starts as on Today. Existing dates keep whatever they have
 * (a blank plan on an existing date still means 'text', see planOf), so this is only written when a date is new.
 */
export const NEW_DATE_PLAN: BirthdayPlan = 'both'
/** Plan fields for the dates in a brand-new contact row (import), set to NEW_DATE_PLAN for each date it has. */
export function newDatePlans(row: { birthday?: string | null; home_anniversary?: string | null; wedding_anniversary?: string | null }) {
  const out: Partial<Record<'birthday_plan' | 'home_plan' | 'wedding_plan', BirthdayPlan>> = {}
  for (const o of Object.values(OCCASION_META)) if (row[o.field]) out[o.plan] = NEW_DATE_PLAN
  return out
}
export const birthdayPlanOf = (c: Contact) => planOf(c, 'birthday')

/** This year's date (or next year's if it already passed more than a week ago), at noon. */
export function nextOccasion(date: string | null | undefined, from = today()): Date | null {
  if (!date) return null
  const b = parse(date)
  // The most recent one still being worked on (up to LOOKBACK days ago), otherwise the next one.
  for (const y of [from.getFullYear() - 1, from.getFullYear(), from.getFullYear() + 1]) {
    const d = new Date(y, b.getMonth(), b.getDate(), 12)
    if (daysBetween(from, d) >= -LOOKBACK) return d
  }
  return null
}
/** A missed birthday or anniversary stays on Today until it's handled, for up to this many days after. */
export const LOOKBACK = 30
export const nextBirthday = (c: Contact, from = today()) => nextOccasion(c.birthday, from)
/** Years since the original date, on this year's date (home and wedding anniversaries). */
export function yearsOn(c: Contact, o: Occasion, on: string) {
  const v = c[OCCASION_META[o].field]
  if (!v || !hasYear(v)) return 0
  return parse(on).getFullYear() - parse(v).getFullYear()
}

/** A follow-up note that means "no card this year, just remind me on the day". */
export const SKIP_CARD_NOTE = 'No card this year.'
// A birthday or anniversary choice made for one year is kept as an open follow-up on that day.
const remindOn = (c: Contact, on: string, fus: FollowUp[]) => openOn(fus, c.id, on).length > 0
const skippedCard = (c: Contact, on: string, fus: FollowUp[]) => openOn(fus, c.id, on).some((f) => !!f.note?.startsWith(SKIP_CARD_NOTE))

export type BdayEntry = { id: string; kind: 'day' | 'card'; on: string; occ?: Occasion; also?: Occasion[] }

/** Is a birthday or anniversary entry still right for this person? (The date or the choice may have changed since.) */
export function entryStillValid(c: Contact, e: BdayEntry, fus: FollowUp[] = []) {
  const occ = e.occ ?? 'birthday'
  const d = nextOccasion(c[OCCASION_META[occ].field])
  if (!d || ymd(d) !== e.on) return false
  if (c.skip_until && c.skip_until > ymd(today())) return false
  const plan = planOf(c, occ)
  return e.kind === 'card' ? (plan === 'card' || plan === 'both') && !skippedCard(c, e.on, fus) : plan === 'text' || plan === 'both' || remindOn(c, e.on, fus)
}
/**
 * Who has a birthday or anniversary to celebrate today: day-of texts (plan text or both, or a "remind me on the day"
 * follow-up), and card prompts 5 to 3 days before (plan card or both) until a card is logged.
 */
export function birthdaysToday(contacts: Contact[], touches: Touch[], fus: FollowUp[] = []): BdayEntry[] {
  const now = today()
  const t = ymd(now)
  const out: BdayEntry[] = []
  for (const c of contacts) {
    if (c.skip_until && c.skip_until > t) continue
    const mine: BdayEntry[] = []
    for (const occ of OCCASION_LIST) {
      const d = nextOccasion(c[OCCASION_META[occ].field], now)
      if (!d) continue
      const on = ymd(d)
      const left = daysBetween(now, d)
      const plan = planOf(c, occ)
      // Day-of: on the day, and after it until they've been reached (a happy belated text).
      const reached = touches.some((x) => x.contact_id === c.id && !x.is_group && x.occurred_on >= on)
      const dayOk = plan === 'text' || plan === 'both' || remindOn(c, on, fus)
      if (dayOk && (left === 0 || (left < 0 && !reached))) mine.push({ id: c.id, kind: 'day', on, occ })
      // Card: from 5 days before until a card is logged or skipped, even after the day (a belated card).
      if (left <= CARD_EARLY.from && (plan === 'card' || plan === 'both') && !skippedCard(c, on, fus)) {
        const since = ymd(addDays(d, -10))
        const sent = touches.some((x) => x.contact_id === c.id && !x.is_group && x.kind === 'card' && x.occurred_on >= since)
        // Once the day has come, reaching them any way (a text on the day, a call) settles it too.
        if (!sent && !(left <= 0 && reached)) mine.push({ id: c.id, kind: 'card', on, occ })
      }
    }
    // One spot per person. If several land together (birthday and anniversary the same day), they share it.
    if (mine.length) {
      const first = mine.find((x) => x.kind === 'day') ?? mine[0]
      const also = mine.filter((x) => x !== first && x.kind === first.kind && x.on === first.on).map((x) => x.occ!)
      out.push(also.length ? { ...first, also } : first)
    }
  }
  // Today's first, then the nearest cards.
  return out.sort((a, b) => (a.kind === b.kind ? a.on.localeCompare(b.on) : a.kind === 'day' ? -1 : 1))
}

// ---------- Recruiting: a second sphere, on its own rhythm ----------
export type Stage = NonNullable<Contact['stage']>
export type Temp = NonNullable<Contact['temperature']>
export const STAGES: Stage[] = ['cold', 'warm', 'talking', 'meeting', 'joined', 'nofit']
export const STAGE_NAME: Record<Stage, string> = { cold: 'Cold', warm: 'Warm', talking: 'In conversation', meeting: 'Meeting set', joined: 'Joined', nofit: 'Not a fit' }
export const STAGE_HINT: Record<Stage, string> = {
  cold: 'Met once, no real conversation yet',
  warm: 'A real conversation has happened',
  talking: 'Active back-and-forth about their business',
  meeting: 'Coffee, lunch or a call is on the calendar',
  joined: "They're on the team",
  nofit: 'Kept on file, no touches scheduled',
}
export const TEMP_NAME: Record<Temp, string> = { A: 'Target A', B: 'Target B', watch: 'Watch' }
/** Days between touches for each stage. Watch is every 60 days no matter the stage. */
export const STAGE_DAYS: Partial<Record<Stage, number>> = { talking: 7, warm: 21, cold: 45, meeting: 7 }
/** Pipeline touch types, and the lighter set for agents who've joined. */
export const RECRUIT_KINDS: TouchKind[] = ['call', 'text', 'coffee', 'intel', 'congrats', 'invite', 'card', 'social']
export const RETAIN_KINDS: TouchKind[] = ['checkin', 'capchat', 'win', 'oneonone', 'call', 'text', 'coffee', 'card']
/** Sort order on Recruiting Today: the warmest conversations first. */
const HEAT: Record<Stage, number> = { talking: 0, meeting: 1, warm: 2, cold: 3, joined: 4, nofit: 9 }

/** The last real touch (stage changes don't count). */
export function lastRecruitTouch(c: Contact, touches: Touch[]) {
  let last = ''
  for (const t of touches) if (t.contact_id === c.id && t.kind !== 'stage' && !t.is_group && t.occurred_on > last) last = t.occurred_on
  return last || null
}

/** When this recruit (or joined agent) is next due, or null when nothing is scheduled. */
export function recruitDue(c: Contact, touches: Touch[]): { due: string; retention: boolean } | null {
  const stage = c.stage ?? 'cold'
  if (stage === 'nofit') return null
  const last = lastRecruitTouch(c, touches)
  const latest = (...ds: (string | null | undefined)[]) => ds.filter(Boolean).sort().at(-1) as string
  if (stage === 'joined') {
    const j = c.joined_on ?? c.stage_on ?? c.added_on
    const base = latest(last, j)
    // A check-in every 30 days for the first 90 days on the team, then every 60.
    const early = daysBetween(parse(j), parse(base)) < 90
    return { due: ymd(addDays(parse(base), early ? 30 : 60)), retention: true }
  }
  const base = latest(last, c.stage_on, c.added_on)
  if (c.temperature === 'watch') return { due: ymd(addDays(parse(base), 60)), retention: false }
  if (stage === 'meeting' && c.meeting_on) {
    // Follow up within 2 days of the meeting (unless they've been reached since).
    const after = ymd(addDays(parse(c.meeting_on), 2))
    return { due: last && last >= c.meeting_on ? ymd(addDays(parse(last), 7)) : after, retention: false }
  }
  return { due: ymd(addDays(parse(base), STAGE_DAYS[stage] ?? 45)), retention: false }
}

/** Who's due on Recruiting Today: pipeline first (by heat, then most overdue), retention separately. */
export function recruitQueue(recruits: Contact[], touches: Touch[]) {
  const t = ymd(today())
  const rows = recruits
    .map((c) => ({ c, d: recruitDue(c, touches) }))
    .filter((x) => x.d && x.d.due <= t) as { c: Contact; d: { due: string; retention: boolean } }[]
  const byHeat = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    HEAT[a.c.stage ?? 'cold'] - HEAT[b.c.stage ?? 'cold'] || a.d.due.localeCompare(b.d.due)
  return {
    pipeline: rows.filter((x) => !x.d.retention).sort(byHeat),
    retention: rows.filter((x) => x.d.retention).sort((a, b) => a.d.due.localeCompare(b.d.due)),
  }
}

/** Join anniversaries today (the year is real, so it counts the years). */
export function joinAnniversaries(recruits: Contact[]) {
  const md = ymd(today()).slice(5)
  const y = today().getFullYear()
  return recruits
    .filter((c) => c.stage === 'joined' && c.joined_on && c.joined_on.slice(5) === md && Number(c.joined_on.slice(0, 4)) < y)
    .map((c) => ({ c, years: y - Number(c.joined_on!.slice(0, 4)) }))
}

/** The Agents view (recruiting and retention) is for brokers and anyone the broker turns it on for. */
export const canRecruit = (me: Profile, b: Brokerage | null) => me.role === 'broker' || !!b?.settings?.recruiters?.includes(me.id)

/**
 * License anniversaries to celebrate with a card: from 5 days before until 14 days after,
 * until a card is logged. Year 0 is someone newly licensed.
 */
export function licenseCards(recruits: Contact[], touches: Touch[]) {
  const now = today()
  const out: { c: Contact; on: string; years: number; left: number }[] = []
  for (const c of recruits) {
    if (!c.licensed_on || c.stage === 'nofit') continue
    const d = nextOccasion(c.licensed_on, now)
    if (!d) continue
    const left = daysBetween(now, d)
    if (left > CARD_EARLY.from || left < -14) continue
    const on = ymd(d)
    const years = d.getFullYear() - Number(c.licensed_on.slice(0, 4))
    if (years < 0) continue
    const since = ymd(addDays(d, -10))
    if (touches.some((t) => t.contact_id === c.id && t.kind === 'card' && !t.is_group && t.occurred_on >= since)) continue
    out.push({ c, on, years, left })
  }
  return out.sort((a, b) => a.on.localeCompare(b.on))
}

/** "Tom & Jane Smith", or "Tom Smith & Jane Doe" when the last names differ. */
export function coupleName(a: Contact, b: Contact) {
  return a.last_name && a.last_name === b.last_name ? `${a.first_name} & ${b.first_name} ${a.last_name}` : `${fullName(a)} & ${fullName(b)}`
}
