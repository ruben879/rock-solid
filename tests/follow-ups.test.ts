// Several follow-ups per person (Dec 7, 2026). Dates only, each open until its own Done; a touch never changes one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueContactIds, dueFor, nextFollowUp, openFor, openOn, type FollowUp } from '../src/lib/followUps.ts'
import { doneOnToday, freshQueue } from '../src/lib/todayQueue.ts'
import { birthdaysToday, type Contact, type Profile, type Touch } from '../src/lib/model.ts'
import { addDays, today, ymd } from '../src/lib/dates.ts'
import { dueLeadCount } from '../src/lib/leadsDue.ts'

let n = 0
const F = (contact_id: string, due_on: string, note: string | null = null, done_at: string | null = null): FollowUp =>
  ({ id: `f${++n}`, agent_id: 'me', brokerage_id: 'b', contact_id, due_on, note, done_at, created_at: `2026-12-0${(n % 9) + 1}T00:00:00Z` })
const done = (f: FollowUp): FollowUp => ({ ...f, done_at: '2026-12-07T16:00:00Z' })

test('a person holds three or more open follow-ups, earliest first, each with its own date and note', () => {
  const fus = [F('jerry', '2027-01-06', 'Check whether the Lubbock house is listed yet'), F('jerry', '2026-12-07'), F('jerry', '2026-12-14', 'If no answer, try his wife'), F('tara', '2026-12-01')]
  const list = openFor(fus, 'jerry')
  assert.deepEqual(list.map((f) => [f.due_on, f.note]), [['2026-12-07', null], ['2026-12-14', 'If no answer, try his wife'], ['2027-01-06', 'Check whether the Lubbock house is listed yet']])
  assert.equal(nextFollowUp(fus, 'jerry')!.due_on, '2026-12-07', 'the next follow-up date shown is the earliest open one')
  assert.equal(nextFollowUp(fus, 'nobody'), null)
})

test('marking one done leaves the others open and unchanged; done ones never come back', () => {
  const a = F('jerry', '2026-12-07'), b = F('jerry', '2026-12-14', 'If no answer, try his wife'), c = F('jerry', '2027-01-06', 'Check the listing')
  const after = [done(a), b, c]
  assert.deepEqual(openFor(after, 'jerry'), [b, c])
  assert.deepEqual(dueFor(after, 'jerry', '2026-12-07'), [])
  assert.equal(dueContactIds(after, '2026-12-07').has('jerry'), false)
  assert.equal(nextFollowUp(after, 'jerry'), b)
  assert.deepEqual(openOn(after, 'jerry', '2026-12-07'), [], 'a done follow-up does not count as a reminder on its day either')
})

test("worked example: Jerry's three follow-ups, a text, then Done on Dec 7", () => {
  const jerry = { id: 'jerry', sphere: 'lead' as const }
  const dec7 = F('jerry', '2026-12-07'), dec14 = F('jerry', '2026-12-14', 'If no answer, try his wife'), jan6 = F('jerry', '2027-01-06', 'Check whether the Lubbock house is listed yet')
  let fus = [dec7, dec14, jan6]
  assert.equal(dueLeadCount([jerry], fus, '2026-12-07'), 1)
  // The text on Dec 7 is a touch: the rules never look at touches, so nothing about the follow-ups changes.
  assert.equal(openFor(fus, 'jerry').length, 3)
  assert.equal(dueLeadCount([jerry], fus, '2026-12-07'), 1, 'still counted after the text')
  fus = [done(dec7), dec14, jan6]
  assert.deepEqual(openFor(fus, 'jerry').map((f) => [f.due_on, f.note]), [['2026-12-14', 'If no answer, try his wife'], ['2027-01-06', 'Check whether the Lubbock house is listed yet']])
  assert.equal(dueLeadCount([jerry], fus, '2026-12-07'), 0, 'badge stops counting him')
  assert.equal(dueLeadCount([jerry], fus, '2026-12-13'), 0)
  assert.equal(dueLeadCount([jerry], fus, '2026-12-14'), 1, '...until Dec 14 arrives')
})

// ---------- Today ----------
const D = (k: number) => ymd(addDays(today(), k))
const C = (id: string, x: Partial<Contact> = {}): Contact => ({
  id, agent_id: 'me', brokerage_id: 'b', first_name: id, last_name: 'X', phone: null, email: null, address: null, city: null, state: null, zip: null,
  tier: 'A', notes: null, birthday: null, home_anniversary: null, prior_touches: 0, added_on: '2026-01-01', last_touch_on: D(-1), skip_until: null, ...x,
} as Contact)
const me = { id: 'me', brokerage_id: 'b', full_name: 'Me', email: 'me@example.test', role: 'agent', coach_id: null, tier_days: { A: 14, B: 30, U: 30 }, daily_goal: 3, weekly_goal: 15, card_rule: true, plan: { auto_goals: 0, income: 1 } } as unknown as Profile
const T = (contact_id: string, occurred_on: string, kind: Touch['kind'] = 'text'): Touch => ({ id: `t-${contact_id}-${occurred_on}`, agent_id: 'me', contact_id, kind, is_group: false, note: null, occurred_on } as Touch)

test('two due follow-ups: the person is on Today once', () => {
  const people = [C('ann'), C('bob'), C('cy'), C('dee')]
  const q = freshQueue(people, [], me, null, [F('ann', D(0), 'Call about the inspection'), F('ann', D(-2), 'Send the comps')])
  assert.equal(q.filter((id) => id === 'ann').length, 1)
  assert.equal(q[0], 'ann', 'follow-ups come first')
  assert.equal(dueFor([F('ann', D(0)), F('ann', D(-2))], 'ann', D(0)).length, 2, 'both are listed on the card')
})

test('a touch today does not take a follow-up person off Today; Done on every due one does', () => {
  const people = [C('ann'), C('bob'), C('cy'), C('dee')]
  const a = F('ann', D(0)), b = F('ann', D(-1))
  const touched = [T('ann', D(0)), T('ann', D(0), 'call')]
  assert.ok(freshQueue(people, touched, me, null, [a, b]).includes('ann'), 'still waiting after a text and a call')
  assert.ok(freshQueue(people, touched, me, null, [done(a), b]).includes('ann'), 'one still due')
  assert.ok(!freshQueue(people, touched, me, null, [done(a), done(b)]).includes('ann'), 'gone once both are done')
  // the same rule the phone's Today uses
  const tt = new Set(['ann'])
  assert.equal(doneOnToday(people[0], undefined, true, touched, D(0), tt, tt, true), false)
  assert.equal(doneOnToday(people[0], undefined, true, [], D(0), new Set(), new Set(), false), true)
})

test('leads stay off Today even with a due follow-up (Dec 7 ruling); a future one surfaces no one', () => {
  const q = freshQueue([C('lee', { sphere: 'lead' }), C('ann'), C('bob')], [], me, null, [F('lee', D(0)), F('ann', D(3))])
  assert.ok(!q.includes('lee'))
  assert.notEqual(q[0], undefined)
  assert.equal(dueContactIds([F('ann', D(3))], D(0)).size, 0)
})

test('a "remind me on the day" birthday choice is an open follow-up on that day; once done, it no longer brings them up', () => {
  const bday = D(0).replace(/^\d{4}/, '1980')
  const kim = C('kim', { birthday: bday, birthday_plan: 'card' })
  const remind = F('kim', D(0), 'Wish them a happy birthday')
  assert.ok(birthdaysToday([kim], [], [remind]).some((e) => e.id === 'kim' && e.kind === 'day'))
  assert.ok(!birthdaysToday([kim], [], [done(remind)]).some((e) => e.kind === 'day'))
  assert.ok(!birthdaysToday([kim], [], []).some((e) => e.kind === 'day'))
})

test('a real follow-up on the birthday is not a skipped card; Skip adds its own, and the card prompt goes', () => {
  const bday = D(4).replace(/^\d{4}/, '1980')
  const rae = C('rae', { birthday: bday, birthday_plan: 'card' })
  const real = F('rae', D(4), "Bring the Hendersons' closing binder")
  assert.ok(birthdaysToday([rae], [], [real]).some((e) => e.kind === 'card'), 'the card prompt still shows with only the real one there')
  const skip = F('rae', D(4), 'No card this year. Wish them a happy birthday.')
  assert.ok(!birthdaysToday([rae], [], [real, skip]).some((e) => e.kind === 'card'), 'with a skip of its own beside it, no card prompt')
  assert.equal(openOn([real, skip], 'rae', D(4)).length, 2, 'both stay, the real note untouched')
})
