// The bubble on the Leads tab: leads whose follow-up date has come, with nothing logged since.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueLeadCount, dueLeads } from '../src/lib/leadsDue.ts'

const DAY = '2026-12-07'
const L = (id: string, follow_up_on: string | null, sphere: 'lead' | 'client' | 'recruit' = 'lead') => ({ id, follow_up_on, sphere })
const T = (contact_id: string, occurred_on: string) => ({ contact_id, occurred_on })

test('follow-up today counts, yesterday counts, tomorrow does not, no date does not', () => {
  const leads = [L('today', DAY), L('yesterday', '2026-12-06'), L('tomorrow', '2026-12-08'), L('none', null)]
  assert.deepEqual(dueLeads(leads, [], DAY).map((c) => c.id), ['today', 'yesterday'])
  assert.equal(dueLeadCount(leads, [], DAY), 2)
})

test('a lead moved to the sphere no longer counts (and only leads ever count)', () => {
  assert.equal(dueLeadCount([L('jerry', DAY)], [], DAY), 1)
  assert.equal(dueLeadCount([L('jerry', DAY, 'client')], [], DAY), 0)
  assert.equal(dueLeadCount([L('r', DAY, 'recruit')], [], DAY), 0)
})

test('logging a touch on or after the follow-up date takes the lead out; an older touch does not', () => {
  const jerry = [L('jerry', '2026-12-07')]
  assert.equal(dueLeadCount(jerry, [T('jerry', '2026-12-04')], DAY), 1, 'touch from before the date still leaves it due')
  assert.equal(dueLeadCount(jerry, [T('jerry', '2026-12-07')], DAY), 0, 'touch on the day clears it')
  assert.equal(dueLeadCount([L('old', '2026-12-01')], [T('old', '2026-12-03')], DAY), 0, 'touch after a past date clears it')
  assert.equal(dueLeadCount(jerry, [T('someone-else', DAY)], DAY), 1, 'touches on other people do not count')
})

test('moving the date forward or clearing it takes the lead out; the day arriving brings it in', () => {
  assert.equal(dueLeadCount([L('jerry', '2026-12-10')], [], DAY), 0)
  assert.equal(dueLeadCount([L('jerry', null)], [], DAY), 0)
  // Jerry, added Dec 4 with a follow-up for Monday Dec 7
  const jerry = [L('jerry', '2026-12-07')]
  assert.equal(dueLeadCount(jerry, [], '2026-12-04'), 0)
  assert.equal(dueLeadCount(jerry, [], '2026-12-06'), 0)
  assert.equal(dueLeadCount(jerry, [], '2026-12-07'), 1)
})
