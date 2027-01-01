// Per-person frequency dial (Dec 30, 2026): five stops scale a person's tier interval; the scaled interval feeds
// next due, coldness and coldest-first. Follow-ups and occasions are untouched; today's saved list never redraws.
// Names are made up (this repo is public).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DIAL_STOPS, coolness, dialOf, heat, intervalDays, intervalWords, lastPersonal, nextDue, rankPool, signal, yearlyTouches, type Contact, type Profile, type Touch } from '../src/lib/model.ts'
import { freshQueue, newDayIds } from '../src/lib/todayQueue.ts'
import { addDays, parse, today, ymd } from '../src/lib/dates.ts'
import type { FollowUp } from '../src/lib/followUps.ts'

const D = (k: number) => ymd(addDays(today(), k))
const prof = (A: number, B: number) => ({ id: 'me', brokerage_id: 'b', full_name: 'Test Agent', email: 'a@example.test', role: 'agent', coach_id: null,
  tier_days: { A, B, U: B }, daily_goal: 8, weekly_goal: 40, card_rule: true, plan: { income: 1, auto_goals: 0 } } as unknown as Profile)
const P = (id: string, name: string, tier: 'A' | 'B', x: Partial<Contact> = {}): Contact => {
  const [first, ...rest] = name.split(' ')
  return { id, agent_id: 'me', brokerage_id: 'b', first_name: first, last_name: rest.join(' '), phone: null, email: null, address: null, city: null, state: null, zip: null,
    tier, notes: null, birthday: null, home_anniversary: null, prior_touches: 0, added_on: '2025-01-01', last_touch_on: null, skip_until: null, sphere: 'client', ...x } as Contact
}
let tn = 0
const T = (contact_id: string, occurred_on: string): Touch => ({ id: `t${++tn}`, agent_id: 'me', contact_id, kind: 'text', is_group: false, note: null, occurred_on } as Touch)

test('five stops, in order, with the pinned factors; Standard is the center and the default', () => {
  assert.deepEqual(DIAL_STOPS.map((s) => [s.label, s.x]), [['Much less', 2], ['Less', 1.5], ['Standard', 1], ['More', 0.75], ['Much more', 0.5]])
  assert.equal(DIAL_STOPS[2].v, 0)
  for (const odd of [undefined, null, 3, -3, 0.5, 'x' as unknown as number]) assert.equal(dialOf({ touch_dial: odd }), 0)
})

test('worked example: a 10-day cadence, last touched Dec 20: Standard Dec 30, Much less Jan 9, Much more Dec 25', () => {
  const p = prof(10, 10)
  const at = (touch_dial: number) => ymd(nextDue(P('x', 'Pat Lowe', 'B', { last_touch_on: '2026-12-20', touch_dial }), p))
  assert.equal(at(0), '2026-12-30')
  assert.equal(at(-2), '2027-01-09')
  assert.equal(at(2), '2026-12-25')
  assert.equal(intervalWords(intervalDays(P('x', 'Pat Lowe', 'B', { touch_dial: -2 }), p)), 'About every 20 days · about 18 touches a year')
})

test('an untouched dial behaves exactly as before (same coolness and next due as the bare tier interval)', () => {
  const p = prof(21, 40), last = new Map([['a', D(-30)]])
  const c = P('a', 'Ann Vale', 'A')
  assert.equal(intervalDays(c, p), 21)
  assert.equal(coolness(c, p, last), 30 / 21)
  assert.equal(ymd(nextDue({ ...c, last_touch_on: D(-30) }, p)), D(-9))
})

test('the dial scales whatever the current tier is (changing tier keeps the dial)', () => {
  const p = prof(21, 40)
  assert.equal(intervalDays(P('a', 'Ann Vale', 'A', { touch_dial: -1 }), p), 31.5)
  assert.equal(intervalDays(P('a', 'Ann Vale', 'B', { touch_dial: -1 }), p), 60)
})

test('coldest-first uses the dial: Much more sorts a person up, Much less sorts them down', () => {
  const p = prof(10, 10)
  const cs = [P('a', 'Ann Vale', 'B'), P('b', 'Bo Reed', 'B', { touch_dial: 2 }), P('c', 'Cy Park', 'B', { touch_dial: -2 })]
  const ts = cs.map((c) => T(c.id, D(-12)))
  const order = rankPool(cs, p, ts, new Set(), new Set()).map((x) => x.c.id)
  assert.deepEqual(order, ['b', 'a', 'c'])
  const cool = new Map(rankPool(cs, p, ts, new Set(), new Set()).map((x) => [x.c.id, x.cool]))
  assert.equal(cool.get('b'), 12 / 5); assert.equal(cool.get('c'), 12 / 20)
})

test('Much less can take someone off Today entirely until they are actually due', () => {
  const p = prof(10, 10)
  const ts = [T('a', D(-12)), T('c', D(-12))]
  const base = [P('a', 'Ann Vale', 'B'), P('c', 'Cy Park', 'B')]
  const due = (cs: Contact[]) => rankPool(cs, p, ts, new Set(), new Set()).filter((x) => x.due).map((x) => x.c.id)
  assert.deepEqual(due(base), ['a', 'c'].sort((x, y) => (x < y ? -1 : 1)))
  const dialed = [base[0], { ...base[1], touch_dial: -2 }]
  assert.ok(!due(dialed).includes('c'), 'at Much less (20 days) a 12-day gap is not due this week unless the week runs out past day 20')
})

test('the Today queue build and skip/load-more see the dial (they all rank through rankPool)', () => {
  const p = prof(10, 10)
  const cs = Array.from({ length: 12 }, (_, i) => P(`p${i}`, `Person ${String.fromCharCode(65 + i)}`, 'B'))
  const ts = cs.map((c) => T(c.id, D(-11)))
  const muchMore = cs.map((c) => (c.id === 'p11' ? { ...c, touch_dial: 2 } : c))
  const fresh = freshQueue(muchMore, ts, p, null, [])
  assert.equal(fresh[0], 'p11', 'the Much more person (11 of 5 days) is coldest and leads a fresh list')
  assert.notEqual(freshQueue(cs, ts, p, null, [])[0], 'p11', 'at Standard the same person is not first')
})

test("today's saved list does not redraw: Today keeps saved.ids and builds only when the day has none (unchanged code)", () => {
  const src = readFileSync(new URL('../src/views/agent.tsx', import.meta.url), 'utf8')
  assert.match(src, /let ids = saved\.ids\.filter\(/)
  assert.match(src, /if \(ids\.length === 0\) \{[\s\S]{0,400}newDayIds\(/)
})

test('follow-ups are not touched by the dial: a follow-up still surfaces on its own date', () => {
  const p = prof(10, 10)
  const c = P('f', 'Fay Dunn', 'B', { touch_dial: -2 })
  const fu: FollowUp = { id: 'fu1', agent_id: 'me', brokerage_id: 'b', contact_id: 'f', due_on: D(0), note: 'Call about the lot', done_at: null }
  const ids = freshQueue([c, P('g', 'Gil Ames', 'B')], [T('f', D(-1)), T('g', D(-1))], p, null, [fu])
  assert.ok(ids.includes('f'), 'touched yesterday and dialed to Much less, Fay is still on today for her follow-up')
})

test('occasions are not touched by the dial: a birthday still surfaces on its date', () => {
  const p = prof(10, 10)
  const bday = D(0).replace(/^\d{4}/, '1985')
  const c = P('h', 'Hal Rusk', 'B', { touch_dial: -2, birthday: bday })
  const ids = freshQueue([c, P('g', 'Gil Ames', 'B')], [T('h', D(-1)), T('g', D(-1))], p, null, [])
  assert.ok(ids.includes('h'))
})

test('status and bars follow the dial: at Much less, 30 days on a 21-day A is on schedule, not slipping', () => {
  const p = prof(21, 40)
  const c = P('a', 'Ann Vale', 'A', { touch_dial: -2, added_on: '2024-01-01', prior_touches: 30 }) // on yearly pace, so only timing decides
  const by = new Map([['a', [D(-30)]]])
  assert.equal(signal({ ...c, touch_dial: 0 }, by, p.tier_days), 2)
  assert.equal(signal(c, by, p.tier_days), 3)
  assert.equal(heat({ ...c, touch_dial: 0 }, by, 36, p.tier_days), 'warm')
  assert.notEqual(heat(c, by, 36, p.tier_days), 'warm')
})

test('the daily goal suggestion is unchanged by the dial (brief: no change to the daily goal)', () => {
  const p = prof(21, 40)
  const cs = [P('a', 'Ann Vale', 'A'), P('b', 'Bo Reed', 'B')]
  assert.equal(yearlyTouches(cs.map((c) => ({ ...c, touch_dial: 2 })), p), yearlyTouches(cs, p))
})

test('the stops as the code computes them, for the record (A 21 / B 40 live, and the 14 / 30 defaults)', () => {
  const rows = (A: number, B: number) => DIAL_STOPS.map((s) => {
    const a = intervalDays(P('a', 'Ann Vale', 'A', { touch_dial: s.v }), prof(A, B)), b = intervalDays(P('b', 'Bo Reed', 'B', { touch_dial: s.v }), prof(A, B))
    return `${s.label}: A ${intervalWords(a)} | B ${intervalWords(b)}`
  })
  const live = rows(21, 40)
  assert.equal(live[0], 'Much less: A About every 42 days · about 9 touches a year | B About every 80 days · about 5 touches a year')
  assert.equal(live[4], 'Much more: A About every 11 days · about 35 touches a year | B About every 20 days · about 18 touches a year')
  console.log(['', 'Live tier days (A 21, B 40):', ...live, 'Defaults (A 14, B 30):', ...rows(14, 30)].join('\n'))
})

test('the dial is saved on the contact record in Supabase, never in device storage', () => {
  const data = readFileSync(new URL('../src/lib/data.ts', import.meta.url), 'utf8')
  assert.match(data, /from\('contacts'\)\.update\(\{ touch_dial: dial \}\)/)
  const dial = readFileSync(new URL('../src/views/dial.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(dial, /localStorage|sessionStorage|store\(/)
  const sql = readFileSync(new URL('../supabase/migrations/0026_touch_dial.sql', import.meta.url), 'utf8')
  assert.match(sql, /add column if not exists touch_dial smallint not null default 0/)
  assert.doesNotMatch(sql, /\bdrop\b(?! policy)|\bdelete\b|\bupdate public/i)
})

test('no em dashes in the dial copy', () => {
  for (const f of ['../src/views/dial.tsx', '../src/lib/model.ts']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /\u2014/)
})
// keep imports used
void newDayIds; void lastPersonal; void parse
