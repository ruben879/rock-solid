import type { SupabaseClient } from '@supabase/supabase-js'
import { admin } from './_push.js'
import { calendarEvents, eventDescription, googleToken, serviceAccount, sheetValues } from './_google.js'
import { buildOfficeEvents, filterOfficeEvents, OFFICE_FILTER_VERSION, publishable, type CalEvent, type OfficeEvent } from '../src/lib/office.js'

// GET /api/office-events (signed in): the office calendar for the caller's brokerage, with details from the two sheets.
// The calendar is the schedule and the sheets are the details; nothing is written back to either. Results are kept for
// 15 minutes in office_cache, so Google is asked at most 4 times an hour per brokerage.
//
// Privacy, default deny (Dec 11, 2026): only events whose titles are recognizably office events are published (see
// officeTitle in src/lib/office.ts). The list never asks Google for descriptions or attendees. Each sync rewrites the
// whole cached list from the filtered events, so anything that stops passing (retitled, tag removed, rules tightened)
// is gone on the next sync, the same way an event deleted in Google is. Only a count of what was left out is kept, and
// only the broker sees it. A cache saved under older rules is checked again before it is shown, on every path,
// including when Google is down. There is no path that publishes unfiltered events.

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; query?: Record<string, string | string[] | undefined> }
type Res = { status: (n: number) => { json: (b: unknown) => void }; setHeader: (k: string, v: string) => void }
const FRESH_MS = 15 * 60_000
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'private, no-store')
  try {
    const db = admin()
    const who = await caller(db, one(req.headers.authorization))
    if (!who) return res.status(401).json({ error: 'Sign in again.' })
    const { data: b } = await db.from('brokerages').select('id, settings').eq('id', who.brokerage_id).single()
    const office = ((b as { settings?: { office?: { calendar_id?: string; event_sheet_id?: string; lunch_sheet_id?: string } } } | null)?.settings?.office) ?? null
    if (!office?.calendar_id) return res.status(200).json({ configured: false, events: [] })
    const { skipped, ...result } = await officeEvents(db, who.brokerage_id, office, one(req.query?.refresh) === '1')
    // The count of events left out is for the broker only (never titles; there are none to give).
    return res.status(200).json(who.role === 'broker' && typeof skipped === 'number' ? { ...result, skipped } : result)
  } catch (e) {
    return res.status(200).json({ events: [], error: (e as Error).message })
  }
}

async function caller(db: SupabaseClient, auth: string) {
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data } = await db.auth.getUser(token)
  if (!data?.user) return null
  const { data: p } = await db.from('profiles').select('id, brokerage_id, role').eq('id', data.user.id).maybeSingle()
  return (p as { id: string; brokerage_id: string; role?: string } | null) ?? null
}

type Payload = { events: OfficeEvent[]; filter?: number; skipped?: number }

/** Description text for the office events only, a few at a time. A miss just means no links from the description. */
async function withDescriptions(token: string, calendarId: string, events: CalEvent[]): Promise<CalEvent[]> {
  const out = [...events]
  let next = 0
  const worker = async () => {
    while (next < out.length) {
      const i = next++
      const d = await eventDescription(token, calendarId, out[i].id).catch(() => '')
      if (d) out[i] = { ...out[i], description: d }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, out.length) }, worker))
  return out
}

export async function officeEvents(db: SupabaseClient, brokerageId: string, office: { calendar_id?: string; event_sheet_id?: string; lunch_sheet_id?: string }, force = false) {
  const { data: cached } = await db.from('office_cache').select('fetched_at, payload').eq('brokerage_id', brokerageId).maybeSingle()
  const c = cached as { fetched_at: string; payload: Payload } | null
  const skippedOf = (p: Payload | undefined) => (p?.filter === OFFICE_FILTER_VERSION && typeof p.skipped === 'number' ? p.skipped : undefined)
  if (c && !force && Date.now() - new Date(c.fetched_at).getTime() < FRESH_MS) return { configured: true, events: publishable(c.payload), fetched_at: c.fetched_at, skipped: skippedOf(c.payload) }
  const sa = serviceAccount()
  if (!sa) return { configured: false, events: publishable(c?.payload), setup: 'Add GOOGLE_SERVICE_ACCOUNT in Vercel to turn on the office calendar.' }
  try {
    const token = await googleToken(sa)
    const from = new Date(Date.now() - 86_400_000), to = new Date(Date.now() + 60 * 86_400_000)
    const [listed, schedule, lunch] = await Promise.all([
      calendarEvents(token, office.calendar_id!, from.toISOString(), to.toISOString()),
      office.event_sheet_id ? sheetValues(token, office.event_sheet_id, 'event schedule sheet') : Promise.resolve([]),
      office.lunch_sheet_id ? sheetValues(token, office.lunch_sheet_id, 'Lunch & Learn sheet') : Promise.resolve([]),
    ])
    // Default deny, before anything else touches the events. Only the count of the rest is kept.
    const { events: passing, skipped } = filterOfficeEvents(listed)
    const built = buildOfficeEvents(await withDescriptions(token, office.calendar_id!, passing), schedule, lunch)
    const fetched_at = new Date().toISOString()
    const payload: Payload = { filter: OFFICE_FILTER_VERSION, events: built, skipped }
    await db.from('office_cache').upsert({ brokerage_id: brokerageId, fetched_at, payload })
    return { configured: true, events: built, fetched_at, skipped }
  } catch (e) {
    // Google trouble: keep showing the last good copy (checked again under today's rules) rather than an empty calendar.
    if (c) return { configured: true, events: publishable(c.payload), fetched_at: c.fetched_at, stale: (e as Error).message, skipped: skippedOf(c.payload) }
    throw e
  }
}
