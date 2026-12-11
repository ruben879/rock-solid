// Office calendar privacy filter, default deny (Dec 11, 2026). Every name and address here is invented: the cases have
// the same shapes as the real Dec 7 and Dec 8 items, but no real client data goes into this repo to prove a filter.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { buildOfficeEvents, filterOfficeEvents, officeTitle, OFFICE_FILTER_VERSION, publishable, type CalEvent, type OfficeEvent } from '../src/lib/office.ts'
import { EVENT_LIST_FIELDS } from '../api/_google.ts'
import { officeEvents } from '../api/office-events.ts'

// ---------- The filter, title in, verdict out ----------
const PUBLISH: [string, string][] = [
  ['CRR Sales Meeting', 'CRR Sales Meeting'], ['CRR Power Hour', 'CRR Power Hour'], ['CRR Tour of Homes', 'CRR Tour of Homes'],
  ['CRR Contracts Lab', 'CRR Contracts Lab'], // a brand-new CRR series, never seen before: no code change needed
  ['Foundation Group Coaching', 'Foundation Group Coaching'], ['Partner Agent Coaching', 'Partner Agent Coaching'],
  ['Clear Rock Christmas Party', 'Clear Rock Christmas Party'],
  ['[Office] Guest speaker: lender panel', 'Guest speaker: lender panel'], ['Guest speaker: lender panel [Office]', 'Guest speaker: lender panel'],
  ['[office]   Holiday potluck', 'Holiday potluck'], ['Holiday potluck [OFFICE]', 'Holiday potluck'],
  ['crr   sales   meeting', 'crr sales meeting'], ['  CRR Lunch & Learn - Hub City Title  ', 'CRR Lunch & Learn - Hub City Title'],
]
const SKIP: unknown[] = [
  'Jordan Vale - Lease deadline', 'Lease deadline: Jordan Vale', // a client-named lease deadline (the Dec 8 shape)
  'Casey Morrow - Breakfast', 'Breakfast with Casey Morrow',       // a person-named breakfast (the Dec 7 shape)
  'Closing - 4512 Larkspur Ave', 'Option ends 1907 Quail Run Dr', 'CLOSING 88 Mesa Verde Ct', // address titles
  'Property tour with a buyer', 'Forms due Friday', 'Coaching', 'Office', 'Meeting', 'Tour', 'Forms', 'Breakfast', 'Sales meeting',
  'Closing, CRR side', 'Sales Meeting, CRR', 'Clearrock closing', 'Foundation repair inspection',
  '', '   ', '\n\t', '[Office]', ' [office] ', null, undefined, 42, {}, ['CRR Sales Meeting'],
]

test('office series and tagged events publish; the tag comes off the title shown', () => {
  for (const [t, shown] of PUBLISH) assert.equal(officeTitle(t), shown, t)
})
test('individual items, generic words, misplaced CRR, and anything odd are left out, without throwing', () => {
  for (const t of SKIP) assert.equal(officeTitle(t), null, String(t))
})
test('case and extra spaces never change a verdict', () => {
  for (const t of ['CRR Power Hour', 'Foundation Group Coaching', 'Jordan Vale - Lease deadline', 'Coaching']) {
    const v = officeTitle(t) !== null
    for (const w of [t.toUpperCase(), t.toLowerCase(), `  ${t.replace(/ /g, '   ')}  `]) assert.equal(officeTitle(w) !== null, v, w)
  }
})

const at = (day: string) => ({ dateTime: `${day}T09:30:00-06:00` })
const E = (id: string, summary: unknown, day = '2026-12-14', x: Partial<CalEvent> = {}) => ({ id, summary, start: at(day), end: at(day), ...x }) as CalEvent
test('dates never matter: past or far-future closings and option ends stay out, whatever window anyone sets', () => {
  const evs = [E('a', 'Closing - 4512 Larkspur Ave', '2024-03-01'), E('b', 'Option ends 1907 Quail Run Dr', '2031-07-04'), E('c', 'CRR Sales Meeting', '2019-01-08')]
  const { events, skipped } = filterOfficeEvents(evs)
  assert.deepEqual(events.map((e) => e.id), ['c']); assert.equal(skipped, 2)
  assert.deepEqual(buildOfficeEvents(evs, [], []).map((e) => e.id), ['c'], 'the builder applies the filter too')
})
test('a sheet row can never bring back a left-out event, even with a matching title and day', () => {
  const sheet = [['Date', 'Track', 'Match', 'Topic'], ['12/14/2026', 'Breakfast', 'Breakfast', 'Anything']]
  assert.deepEqual(buildOfficeEvents([E('x', 'Casey Morrow - Breakfast')], sheet, []), [])
})
test('a cache saved before the filter (or under older rules) is checked again before anyone sees it', () => {
  const ev = (id: string, title: string) => ({ id, title, day: '2026-12-14', start: '2026-12-14', end: null, allDay: true, location: null, track: null, topic: null, presenter: null, meeting: null, links: [], detailFrom: null }) as OfficeEvent
  const old = { events: [ev('1', 'CRR Power Hour'), ev('2', 'Jordan Vale - Lease deadline'), ev('3', '[Office] Holiday potluck')] }
  assert.deepEqual(publishable(old).map((e) => [e.id, e.title]), [['1', 'CRR Power Hour'], ['3', 'Holiday potluck']])
  assert.deepEqual(publishable({ ...old, filter: OFFICE_FILTER_VERSION - 1 }).map((e) => e.id), ['1', '3'])
  assert.deepEqual(publishable(null), [])
})
test('the calendar list never asks Google for descriptions or attendees', () => {
  assert.ok(!/description|attendee/.test(EVENT_LIST_FIELDS))
  assert.ok(/summary/.test(EVENT_LIST_FIELDS) && /location/.test(EVENT_LIST_FIELDS) && /conferenceData/.test(EVENT_LIST_FIELDS))
})

// ---------- The sync itself, with Google and the database faked ----------
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
process.env.GOOGLE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'sync@test.invalid', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) })
type Row = { fetched_at: string; payload: unknown }
function fakeDb(row: Row | null = null) {
  const s = { row, upserts: 0 }
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: s.row }), upsert: async (r: Row & { brokerage_id: string }) => { s.row = { fetched_at: r.fetched_at, payload: JSON.parse(JSON.stringify(r.payload)) }; s.upserts++; return { error: null } } }
  return { db: { from: () => q } as never, s }
}
const PRIVATE = 'Terms: 30-day option, $4,000 earnest money, tenant Jordan Vale'
let cal: Record<string, unknown>[] = []
let calendarDown = false
const asked: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string) => {
  const u = String(url); asked.push(u)
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 })
  if (u.startsWith('https://oauth2.googleapis.com/token')) return ok({ access_token: 'tok' })
  if (u.includes('/events?')) return calendarDown ? new Response('{}', { status: 500 }) : ok({ items: cal })
  const one = u.match(/\/events\/([^?]+)\?fields=description/)
  if (one) return ok({ description: (cal.find((e) => e.id === decodeURIComponent(one[1])) as { description?: string } | undefined)?.description })
  if (u.includes('sheets.googleapis.com')) return ok({ values: [] })
  return new Response('{}', { status: 404 })
}) as typeof fetch
const OFFICE = { calendar_id: 'office@test.invalid', event_sheet_id: 'sheet1', lunch_sheet_id: 'sheet2' }
const quiet = <T>(f: () => Promise<T>) => async () => {
  const said: string[] = []
  const orig = [console.log, console.info, console.warn, console.error]
  console.log = console.info = console.warn = console.error = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try { return { r: await f(), said } } finally { [console.log, console.info, console.warn, console.error] = orig }
}
const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
const G = (id: string, summary: string | null, x: Record<string, unknown> = {}) => ({ id, summary, start: { dateTime: `${day}T09:30:00-06:00` }, end: { dateTime: `${day}T10:30:00-06:00` }, ...x })

test('a mixed batch: office events publish, the rest are left out and only counted; nothing private is kept or said', async () => {
  // Even if Google sent descriptions and attendees with the list (it is asked not to), they never reach the cache.
  cal = [
    G('sales', 'CRR Sales Meeting', { description: `Join: https://us02web.zoom.us/j/123456789 ${PRIVATE}`, attendees: [{ email: 'agent@test.invalid' }] }),
    G('found', 'Foundation Group Coaching', { hangoutLink: 'https://meet.google.com/abc-defg-hij' }),
    G('party', '[Office] Holiday potluck'),
    G('lease', 'Jordan Vale - Lease deadline', { description: PRIVATE, attendees: [{ email: 'client@test.invalid' }] }),
    G('bfast', 'Casey Morrow - Breakfast', { location: '12 Elm St' }),
    G('close', 'Closing - 4512 Larkspur Ave'), G('coach', 'Coaching'), G('blank', '   '), G('none', null),
  ]
  asked.length = 0
  const { db, s } = fakeDb()
  const { r, said } = await quiet(() => officeEvents(db, 'b1', OFFICE, true))()
  assert.deepEqual(r.events.map((e) => e.title).sort(), ['CRR Sales Meeting', 'Foundation Group Coaching', 'Holiday potluck'])
  assert.equal(r.skipped, 6)
  const cached = JSON.stringify(s.row)
  for (const bad of ['Jordan Vale', 'Casey Morrow', 'Larkspur', '12 Elm', '"title":"Coaching"', 'earnest', 'description', 'attendee', 'client@', 'agent@']) assert.ok(!cached.includes(bad), `cache holds no "${bad}"`)
  assert.equal((s.row!.payload as { skipped: number }).skipped, 6, 'only the count is kept')
  assert.equal((s.row!.payload as { filter: number }).filter, OFFICE_FILTER_VERSION)
  // the list asked for no descriptions or attendees; descriptions were asked for the office events only
  const list = asked.find((u) => u.includes('/events?'))!
  assert.ok(new URL(list).searchParams.get('fields') === EVENT_LIST_FIELDS)
  const descFor = asked.filter((u) => u.includes('fields=description')).map((u) => decodeURIComponent(u.match(/\/events\/([^?]+)/)![1])).sort()
  assert.deepEqual(descFor, ['found', 'party', 'sales'])
  // the meeting link written on an office event still works; the text around it is not kept
  assert.deepEqual(r.events.find((e) => e.id === 'sales')!.meeting, { kind: 'zoom', url: 'https://us02web.zoom.us/j/123456789' })
  assert.deepEqual(said, [], 'the sync logs nothing')
})

test('skipped means gone: a retitled event or a removed tag disappears from the cache on the next sync', async () => {
  const { db, s } = fakeDb()
  cal = [G('sales', 'CRR Sales Meeting'), G('party', '[Office] Holiday potluck'), G('found', 'Foundation Group Coaching')]
  await officeEvents(db, 'b1', OFFICE, true)
  assert.equal((s.row!.payload as { events: unknown[] }).events.length, 3)
  cal = [G('sales', 'Jordan Vale - Lease deadline'), G('party', 'Holiday potluck'), G('found', 'Foundation Group Coaching')]
  const r = await officeEvents(db, 'b1', OFFICE, true)
  assert.deepEqual(r.events.map((e) => e.id), ['found'])
  assert.deepEqual((s.row!.payload as { events: { id: string }[] }).events.map((e) => e.id), ['found'])
  assert.equal(r.skipped, 2)
  // and an event deleted in Google goes the same way it always did
  cal = []
  assert.deepEqual((await officeEvents(db, 'b1', OFFICE, true)).events, [])
})

test('a cache from before the filter is cleaned on every path: fresh read, and Google down', async () => {
  const ev = (id: string, title: string) => ({ id, title, day, start: `${day}T09:30:00-06:00`, end: null, allDay: false, location: null, track: null, topic: null, presenter: null, meeting: null, links: [], detailFrom: null })
  const before = { events: [ev('1', 'CRR Power Hour'), ev('2', 'Jordan Vale - Lease deadline')] } // no filter version: saved before Dec 11
  const fresh = fakeDb({ fetched_at: new Date().toISOString(), payload: before })
  assert.deepEqual((await officeEvents(fresh.db, 'b1', OFFICE)).events.map((e) => e.id), ['1'])
  calendarDown = true
  try {
    const stale = fakeDb({ fetched_at: '2026-01-01T00:00:00Z', payload: before })
    const r = await officeEvents(stale.db, 'b1', OFFICE, true)
    assert.ok(r.stale, 'Google failed, so the last copy is shown')
    assert.deepEqual(r.events.map((e) => e.id), ['1'], 'but never the left-out event in it')
    assert.equal(stale.s.upserts, 0, 'a failed sync writes nothing')
    // no cache at all and Google down: an error, never an unfiltered fallback
    await assert.rejects(officeEvents(fakeDb().db, 'b1', OFFICE, true))
  } finally { calendarDown = false }
})

test('one malformed event in a good batch is just left out; the rest publish', async () => {
  cal = [G('ok', 'CRR Power Hour'), { id: 'weird', summary: { nested: true }, start: null } as never, null as never, G('noid', 'CRR Sales Meeting', { id: undefined })]
  const r = await officeEvents(fakeDb().db, 'b1', OFFICE, true)
  assert.deepEqual(r.events.map((e) => e.id), ['ok'])
  assert.equal(r.skipped, 3)
})

test.after(() => { globalThis.fetch = realFetch })
