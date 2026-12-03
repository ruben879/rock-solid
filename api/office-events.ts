import type { SupabaseClient } from '@supabase/supabase-js'
import { admin } from './_push.js'
import { calendarEvents, googleToken, serviceAccount, sheetValues } from './_google.js'
import { buildOfficeEvents, type CalEvent, type OfficeEvent } from '../src/lib/office.js'

// GET /api/office-events (signed in): the office calendar for the caller's brokerage, with details from the two sheets.
// The calendar is the schedule and the sheets are the details; nothing is written back to either. Results are kept for
// 15 minutes in office_cache, so Google is asked at most 4 times an hour per brokerage.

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
    const result = await officeEvents(db, who.brokerage_id, office, one(req.query?.refresh) === '1')
    return res.status(200).json(result)
  } catch (e) {
    return res.status(200).json({ events: [], error: (e as Error).message })
  }
}

async function caller(db: SupabaseClient, auth: string) {
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data } = await db.auth.getUser(token)
  if (!data?.user) return null
  const { data: p } = await db.from('profiles').select('id, brokerage_id').eq('id', data.user.id).maybeSingle()
  return (p as { id: string; brokerage_id: string } | null) ?? null
}

export async function officeEvents(db: SupabaseClient, brokerageId: string, office: { calendar_id?: string; event_sheet_id?: string; lunch_sheet_id?: string }, force = false) {
  const { data: cached } = await db.from('office_cache').select('fetched_at, payload').eq('brokerage_id', brokerageId).maybeSingle()
  const c = cached as { fetched_at: string; payload: { events: OfficeEvent[] } } | null
  if (c && !force && Date.now() - new Date(c.fetched_at).getTime() < FRESH_MS) return { configured: true, events: c.payload.events, fetched_at: c.fetched_at }
  const sa = serviceAccount()
  if (!sa) return { configured: false, events: c?.payload.events ?? [], setup: 'Add GOOGLE_SERVICE_ACCOUNT in Vercel to turn on the office calendar.' }
  try {
    const token = await googleToken(sa)
    const from = new Date(Date.now() - 86_400_000), to = new Date(Date.now() + 60 * 86_400_000)
    const [events, schedule, lunch] = await Promise.all([
      calendarEvents(token, office.calendar_id!, from.toISOString(), to.toISOString()),
      office.event_sheet_id ? sheetValues(token, office.event_sheet_id, 'event schedule sheet') : Promise.resolve([]),
      office.lunch_sheet_id ? sheetValues(token, office.lunch_sheet_id, 'Lunch & Learn sheet') : Promise.resolve([]),
    ])
    const built = buildOfficeEvents(events as CalEvent[], schedule, lunch)
    const fetched_at = new Date().toISOString()
    await db.from('office_cache').upsert({ brokerage_id: brokerageId, fetched_at, payload: { events: built } })
    return { configured: true, events: built, fetched_at }
  } catch (e) {
    // Google trouble: keep showing the last good copy rather than an empty calendar.
    if (c) return { configured: true, events: c.payload.events, fetched_at: c.fetched_at, stale: (e as Error).message }
    throw e
  }
}
