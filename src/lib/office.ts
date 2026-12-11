// The office calendar for the Brokerage Hub: Google Calendar is the schedule, two Google Sheets are the details.
// No imports: the server (api/office-events.ts) builds events with this, the app reads the same types.

/**
 * One event as the Calendar API returns it (singleEvents=true), trimmed to what we use. Attendees are never requested.
 * The description is never requested in the list either; since Dec 11, 2026 it is fetched only for an event that has
 * already passed the office filter, only to find its meeting links, and it is never cached, logged or returned.
 */
export type CalEvent = {
  id: string
  summary?: string
  description?: string
  location?: string
  start: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  hangoutLink?: string
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
  status?: string
}
export type MeetingKind = 'zoom' | 'meet' | 'teams'
export type OfficeLink = { label: string; url: string }
export type OfficeEvent = {
  id: string
  title: string
  day: string            // YYYY-MM-DD, Lubbock time
  start: string          // ISO date-time, or the day for all-day events
  end: string | null
  allDay: boolean
  location: string | null
  track: string | null
  topic: string | null
  presenter: string | null
  meeting: { kind: MeetingKind; url: string } | null   // one tap opens the meeting
  links: OfficeLink[]                                  // resources and video
  detailFrom: 'schedule' | 'lunch' | null              // which sheet the details came from (null: calendar only)
}

type Row = Record<string, string>
const clean = (v: unknown) => String(v ?? '').trim()
const norm = (v: string) => v.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

/** "8/4/2026" → "2026-08-04" (also accepts 2026-08-04). Anything else → null. */
export function sheetDate(v: string): string | null {
  const s = clean(v)
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? s : null
}

/** Sheet values (rows of cells) → objects keyed by lowercased header, starting at the row that has a "Date" header. */
export function sheetRows(values: unknown[][]): Row[] {
  const h = values.findIndex((r) => r.some((c) => clean(c).toLowerCase() === 'date'))
  if (h < 0) return []
  const head = values[h].map((c) => clean(c).toLowerCase())
  return values.slice(h + 1).map((r) => Object.fromEntries(head.map((k, i) => [k, clean(r[i])]).filter(([k]) => k))).filter((r) => sheetDate(r.date ?? ''))
}

/** Lubbock calendar day of an event start. */
export function eventDay(e: CalEvent): string {
  if (e.start.date) return e.start.date
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(e.start.dateTime as string))
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/g
/** A Zoom, Google Meet or Teams join link, if this URL is one. */
export function meetingKind(url: string): MeetingKind | null {
  if (/^https:\/\/([a-z0-9-]+\.)*zoom\.us\/(j|my|w)\//i.test(url)) return 'zoom'
  if (/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i.test(url)) return 'meet'
  if (/^https:\/\/teams\.microsoft\.com\/l\/meetup-join\//i.test(url)) return 'teams'
  return null
}
const httpsOnly = (u: string) => (/^https?:\/\//i.test(u) ? u.replace(/[.,;]+$/, '') : null)

/**
 * Which schedule row goes with a calendar event on the same day. The schedule's "Match" column holds a word from the
 * calendar title (Sales, Foundation, Market, Forms, Group Coaching); when it doesn't, any longer word of the Track
 * counts ("Broker Tour" ↔ "CRR Tour of Homes"). Highest score wins; a tie goes to the word that comes first in the title.
 */
export function matchScheduleRow(title: string, rows: Row[]): Row | null {
  const t = ` ${norm(title)} `
  let best: { row: Row; score: number; at: number } | null = null
  for (const row of rows) {
    const m = norm(row.match ?? '')
    let score = 0, at = Infinity
    if (m && t.includes(` ${m} `)) { score = 3; at = t.indexOf(` ${m} `) }
    else {
      for (const w of norm(row.track ?? '').split(' ').filter((x) => x.length >= 4 && !['meeting', 'zoom'].includes(x))) {
        const i = t.indexOf(` ${w} `)
        if (i >= 0) { score = 2; at = Math.min(at, i) }
      }
    }
    if (score && (!best || score > best.score || (score === best.score && at < best.at))) best = { row, score, at }
  }
  return best?.row ?? null
}

const isLunch = (title: string) => /lunch\s*(&|and)\s*learn/i.test(title)

// ---------- Privacy filter, default deny (Dec 11, 2026) ----------
// An admin calendar event reaches Rock Solid's office calendar only if its title is recognizably an office event.
// Everything else is left out, whoever put it on the admin calendar and however wide the sync window gets.
// Patterns name office series, never generic words: "tour", "forms", "coaching", "meeting", "office" or "breakfast"
// alone match nothing. An [Office] tag at either end of a title publishes a genuine one-off office event on purpose.

/** Bumped whenever the rules change, so a cache saved under older rules is checked again before anyone sees it. */
export const OFFICE_FILTER_VERSION = 1
/** The office series. Case-insensitive, on the title with the tag taken off and spaces squeezed. */
export const OFFICE_SERIES: RegExp[] = [
  /^crr\b/i,                         // CRR as the opening word: CRR Sales Meeting, CRR Power Hour, CRR Tour of Homes...
  /\bclear rock\b/i,                 // Clear Rock anywhere
  /\bfoundation group coaching\b/i,
  /\bpartner agent\b/i,
]
const TAG_START = /^\[office\]\s*/i, TAG_END = /\s*\[office\]$/i

/**
 * The title to show if this is an office event, or null to leave it out. The [Office] tag is taken off the shown title.
 * Anything odd (no title, blank, not text) is left out, never published on the benefit of the doubt.
 */
export function officeTitle(raw: unknown): string | null {
  try {
    if (typeof raw !== 'string') return null
    let t = raw.replace(/\s+/g, ' ').trim(), tagged = false
    if (TAG_START.test(t)) { t = t.replace(TAG_START, ''); tagged = true }
    if (TAG_END.test(t)) { t = t.replace(TAG_END, ''); tagged = true }
    t = t.trim()
    if (!t) return null
    return tagged || OFFICE_SERIES.some((r) => r.test(t)) ? t : null
  } catch {
    return null
  }
}

/**
 * Splits what the calendar sent into office events and a count of the rest. Only the count is kept. Titles are left as
 * they came (the builder checks them again and takes the [Office] tag off for display).
 */
export function filterOfficeEvents(events: unknown[]): { events: CalEvent[]; skipped: number } {
  const out: CalEvent[] = []
  let skipped = 0
  for (const e of events) {
    const ok = !!e && typeof (e as CalEvent).id === 'string' && officeTitle((e as CalEvent).summary) !== null
    if (ok) out.push(e as CalEvent)
    else skipped++
  }
  return { events: out, skipped }
}

/** A cached office calendar, checked again if it was saved under older rules (or before there were any). */
export function publishable(payload: { filter?: number; events?: OfficeEvent[] } | null | undefined): OfficeEvent[] {
  const events = payload?.events ?? []
  if (payload?.filter === OFFICE_FILTER_VERSION) return events
  return events.flatMap((e) => { const t = officeTitle(e?.title); return t ? [{ ...e, title: t }] : [] })
}

/** Calendar events + the two sheets → what the hub shows. Cancelled events are dropped; the calendar decides what exists. */
export function buildOfficeEvents(events: CalEvent[], scheduleValues: unknown[][], lunchValues: unknown[][]): OfficeEvent[] {
  const byDay = (rows: Row[]) => {
    const m = new Map<string, Row[]>()
    for (const r of rows) { const d = sheetDate(r.date)!; m.set(d, [...(m.get(d) ?? []), r]) }
    return m
  }
  const schedule = byDay(sheetRows(scheduleValues)), lunch = byDay(sheetRows(lunchValues))
  // The privacy filter runs here too, so nothing that skips it can ever be built into an office event.
  return events.filter((e) => e.status !== 'cancelled' && e.start && (e.start.dateTime || e.start.date) && officeTitle(e.summary)).map((e) => {
    const title = officeTitle(e.summary) as string
    const day = eventDay(e)
    let row: Row | null = null, from: OfficeEvent['detailFrom'] = null
    if (isLunch(title)) { row = lunch.get(day)?.find((r) => r.presenter || r.company || r.topic) ?? null; if (row) from = 'lunch' }
    else { row = matchScheduleRow(title, schedule.get(day) ?? []); if (row) from = 'schedule' }

    // The meeting: the event's own Meet link first, then a Zoom/Meet link written on the event, then the sheet's video link.
    const eventUrls = [e.hangoutLink, ...(e.conferenceData?.entryPoints ?? []).filter((p) => p.entryPointType === 'video').map((p) => p.uri), ...(clean(e.location) + ' ' + clean(e.description)).match(URL_RE) ?? []]
      .map((u) => (u ? httpsOnly(u) : null)).filter((u): u is string => !!u)
    const sheetVideo = row ? httpsOnly(row['video link'] ?? '') : null
    const sheetRes = row ? httpsOnly(row['resources link'] ?? '') : null
    const meetingUrl = eventUrls.find((u) => meetingKind(u)) ?? (sheetVideo && meetingKind(sheetVideo) ? sheetVideo : null)
    const links: OfficeLink[] = []
    if (sheetRes) links.push({ label: 'Resources', url: sheetRes })
    if (sheetVideo && sheetVideo !== meetingUrl) links.push({ label: meetingKind(sheetVideo) ? 'Meeting link' : 'Video', url: sheetVideo })
    for (const u of eventUrls) if (u !== meetingUrl && !links.some((l) => l.url === u) && !/tel\.meet|google\.com\/calendar/.test(u)) links.push({ label: 'Link', url: u })

    const presenter = row ? [row.presenter, from === 'lunch' && row.company && row.company !== row.presenter ? row.company : ''].filter(Boolean).join(', ') : ''
    return {
      id: e.id, title, day,
      start: e.start.dateTime ?? (e.start.date as string), end: e.end?.dateTime ?? e.end?.date ?? null, allDay: !e.start.dateTime,
      location: clean(e.location) && !/^https?:/i.test(clean(e.location)) ? clean(e.location) : null,
      track: from === 'schedule' ? row?.track || null : from === 'lunch' ? 'Lunch & Learn' : null,
      topic: row ? row.topic || (from === 'lunch' ? row.company || null : null) : null,
      presenter: presenter || null,
      meeting: meetingUrl ? { kind: meetingKind(meetingUrl)!, url: meetingUrl } : null,
      links, detailFrom: from,
    }
  }).sort((a, b) => a.start.localeCompare(b.start))
}
