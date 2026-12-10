// The bubble on the Leads tab (rules as of Dec 7, 2026): leads with at least one open follow-up due today or earlier.
// A touch never changes the count; a lead drops out only when every due follow-up is marked done.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueLeadCount, dueLeads } from '../src/lib/leadsDue.ts'

const DAY = '2026-12-07'
const L = (id: string, sphere: 'lead' | 'client' | 'recruit' = 'lead') => ({ id, sphere })
const F = (contact_id: string, due_on: string, done_at: string | null = null) => ({ contact_id, due_on, done_at })

test('due today counts, overdue counts, tomorrow does not, no follow-up does not', () => {
  const leads = [L('today'), L('yesterday'), L('tomorrow'), L('none')]
  const fus = [F('today', DAY), F('yesterday', '2026-12-06'), F('tomorrow', '2026-12-08')]
  assert.deepEqual(dueLeads(leads, fus, DAY).map((c) => c.id), ['today', 'yesterday'])
})

test('a lead with three due follow-ups counts once', () => {
  assert.equal(dueLeadCount([L('jerry')], [F('jerry', '2026-12-01'), F('jerry', '2026-12-05'), F('jerry', DAY)], DAY), 1)
})

test('it stops counting only when every due follow-up is done; a later one does not keep it', () => {
  const lead = [L('jerry')]
  assert.equal(dueLeadCount(lead, [F('jerry', DAY, '2026-12-07T15:00:00Z'), F('jerry', '2026-12-05')], DAY), 1, 'one due still open')
  assert.equal(dueLeadCount(lead, [F('jerry', DAY, 'x'), F('jerry', '2026-12-05', 'x'), F('jerry', '2026-12-14')], DAY), 0, 'all due done; Dec 14 not due yet')
  assert.equal(dueLeadCount(lead, [F('jerry', DAY, 'x'), F('jerry', '2026-12-14')], '2026-12-14'), 1, 'Dec 14 arrives')
})

test('only leads count; moving a lead to the sphere takes them out', () => {
  assert.equal(dueLeadCount([L('a', 'client'), L('b', 'recruit')], [F('a', DAY), F('b', DAY)], DAY), 0)
})
