// Brokerage Hub: matching office calendar events to schedule-sheet rows (titles and rows as in Clear Rock's real data).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildOfficeEvents, meetingKind, sheetDate, type CalEvent } from '../src/lib/office.ts'

const ZOOM = 'https://us02web.zoom.us/j/4018301425?pwd=TWpPUW9CeGJuRmhqRzMrZUVrMVdIQT09#success'
const schedule = [
  ['Date', 'Track', 'Topic', 'Presenter', 'Resources Link', 'Video Link', 'Match'],
  ['8/11/2026', 'Market Update', "July '26 Market Numbers", 'Ruben', 'https://drive.google.com/file/d/15MNl/view?usp=sharing', ZOOM, 'Market'],
  ['8/11/2026', 'Foundation', 'The Co-Agent Process', 'Ruben', '', ZOOM, 'Foundation'],
  ['12/1/2026', 'Sales Meeting', '', '', '', '', 'Sales'],
  ['12/1/2026', 'Foundation', 'Year-End Business Planning Basics', '', '', '', 'Foundation'],
  ['12/3/2026', 'All-Agent', 'Casting Vision for 2027', '', '', '', 'Group Coaching'],
  ['12/8/2026', 'Market Update', '', '', '', '', 'Market'],
  ['12/8/2026', 'Foundation', 'Foundations Review — Your 2026 Wins', '', '', '', 'Foundation'],
  ['12/15/2026', 'Contracts & Forms', '', '', '', '', 'Forms'],
  ['12/15/2026', 'Foundation', 'Sphere & Systems Tune-Up — Prepping Your Top 100 for 2027', '', '', '', 'Foundation'],
  ['12/22/2026', 'Broker Tour', '', '', '', '', 'Broker'],
  ['12/22/2026', 'Foundation', 'Tech & Tools — Setting Up Your 2027 Systems Now', '', '', '', 'Foundation'],
  ['', '', 'Optional Light Session — Year-End Reflection Journaling', '', '', '', ''],
]
const lunch = [
  ['Presenter', 'Company', 'Topic', 'Date', 'Point of Contact', 'Stage', 'Type', 'Notes'],
  ['Tavia Bryant', 'Hub City Title', 'Title commitments, start to close', '12/14/2026', 'Ruben', 'Confirmed', 'Confirmed', ''],
]
const at = (d: string, t: string) => ({ dateTime: `${d}T${t}:00-06:00` })
const ev = (id: string, summary: string, d: string, t: string, x: Partial<CalEvent> = {}): CalEvent => ({ id, summary, start: at(d, t), end: at(d, t), location: '611 Broadway St', ...x })
const meet = (code: string) => ({ hangoutLink: `https://meet.google.com/${code}`, conferenceData: { entryPoints: [{ entryPointType: 'video', uri: `https://meet.google.com/${code}` }, { entryPointType: 'phone', uri: 'tel:+1-224-701-0501' }] } })
const cal: CalEvent[] = [
  ev('mkt-aug', 'CRR Market Update', '2026-08-11', '09:30'),
  ev('sales', 'CRR Sales Meeting', '2026-12-01', '09:30'),
  ev('found1', 'Foundation Group Coaching', '2026-12-01', '13:30', { location: '611 Broadway, Lubbock, TX 79401, USA' }),
  ev('power', 'CRR Power Hour', '2026-12-02', '10:00', meet('ruc-ttth-ync')),
  ev('gc', 'CRR Group Coaching', '2026-12-03', '13:30', meet('zfj-gruw-gmm')),
  // An individual item someone put on the admin calendar (invented name): the privacy filter leaves it out.
  ev('brk', 'Casey Morrow - Breakfast', '2026-12-07', '09:30', { location: undefined }),
  ev('guest', '[Office] Guest speaker: lender panel', '2026-12-09', '11:00', { location: undefined }),
  ev('mkt', 'CRR Market Update', '2026-12-08', '09:30', meet('ecf-mnss-gcb')),
  ev('found8', 'Foundation Group Coaching', '2026-12-08', '13:30'),
  ev('lnl', 'CRR Lunch & Learn - Hub City Title', '2026-12-14', '12:00', { description: 'Lunch & Learn hosted by Hub City Title.', ...meet('bod-zurw-iwy') }),
  ev('forms', 'CRR Forms & Contracts', '2026-12-15', '09:30', meet('rmw-bzkm-xot')),
  ev('tour', 'CRR Tour of Homes', '2026-12-22', '09:30', meet('jaf-zjgs-zqx')),
  ev('gone', 'CRR Group Coaching', '2026-12-10', '13:30', { status: 'cancelled' }),
]
const out = buildOfficeEvents(cal, schedule, lunch)
const byId = Object.fromEntries(out.map((e) => [e.id, e]))

test('each calendar event finds its sheet row by date plus the Match word or the Track', () => {
  assert.equal(byId.sales.track, 'Sales Meeting')
  assert.equal(byId.found1.topic, 'Year-End Business Planning Basics')          // same day as Sales: Foundation wins
  assert.equal(byId.gc.topic, 'Casting Vision for 2027')                         // "Group Coaching"
  assert.equal(byId.mkt.track, 'Market Update')                                   // not the Foundation row that day
  assert.equal(byId.found8.topic, 'Foundations Review — Your 2026 Wins')
  assert.equal(byId.forms.track, 'Contracts & Forms')
  assert.equal(byId.tour.track, 'Broker Tour')                                    // Track word "Tour" (Match "Broker" isn't in the title)
  assert.equal(byId['mkt-aug'].topic, "July '26 Market Numbers")
  assert.equal(byId['mkt-aug'].presenter, 'Ruben')
})

test('Lunch & Learn events take details from the Lunch & Learn sheet', () => {
  assert.equal(byId.lnl.detailFrom, 'lunch')
  assert.equal(byId.lnl.track, 'Lunch & Learn')
  assert.equal(byId.lnl.topic, 'Title commitments, start to close')
  assert.equal(byId.lnl.presenter, 'Tavia Bryant, Hub City Title')
})

test('events with no sheet row still show, from the calendar alone', () => {
  assert.equal(byId.power.detailFrom, null)
  assert.equal(byId.power.title, 'CRR Power Hour')
  assert.equal(byId.guest.detailFrom, null)
  assert.equal(byId.guest.title, 'Guest speaker: lender panel')
  assert.equal(byId.guest.meeting, null)
})

test('an individual item on the admin calendar never becomes an office event (Dec 11 privacy filter)', () => {
  assert.equal(byId.brk, undefined)
  assert.ok(!out.some((e) => /breakfast/i.test(e.title)))
})

test('one-tap meeting links: the event Meet link, or the sheet Zoom link when the event has none', () => {
  assert.deepEqual(byId.gc.meeting, { kind: 'meet', url: 'https://meet.google.com/zfj-gruw-gmm' })
  assert.deepEqual(byId.power.meeting, { kind: 'meet', url: 'https://meet.google.com/ruc-ttth-ync' })
  assert.deepEqual(byId['mkt-aug'].meeting, { kind: 'zoom', url: ZOOM })
  assert.deepEqual(byId['mkt-aug'].links, [{ label: 'Resources', url: 'https://drive.google.com/file/d/15MNl/view?usp=sharing' }])
  assert.ok(!byId.gc.links.some((l) => l.url.startsWith('tel')), 'phone dial-ins are not shown as links')
})

test('the calendar decides what exists: cancelled events drop out, sheet-only rows never appear', () => {
  assert.equal(byId.gone, undefined)
  assert.equal(out.length, cal.length - 2, 'the cancelled one and the individual item drop out')
  assert.ok(!out.some((e) => e.topic?.startsWith('Optional Light Session')))
  assert.deepEqual(out.map((e) => e.start), [...out.map((e) => e.start)].sort())
})

test('meeting link and date helpers', () => {
  assert.equal(meetingKind(ZOOM), 'zoom')
  assert.equal(meetingKind('https://meet.google.com/zfj-gruw-gmm'), 'meet')
  assert.equal(meetingKind('https://docs.google.com/presentation/d/1x/edit'), null)
  assert.equal(sheetDate('8/4/2026'), '2026-08-04')
  assert.equal(sheetDate('12/22/26'), '2026-12-22')
  assert.equal(sheetDate('Date'), null)
})
