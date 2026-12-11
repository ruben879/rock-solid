// A Sympathy card's quiet day (Dec 11, 2026): a week-long milestone it hid comes back once on a later day of the
// same week, if still true. Day-long ones are not held. Local YYYY-MM-DD dates only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heldStoreKey, heldVerdict, holdOnQuiet, readHeld, type Held } from '../src/lib/celebrate.ts'
import { addDays, parse, weekStart, ymd } from '../src/lib/dates.ts'

const WK = '2026-12-07' // Monday
const met = { weekCount: 40, weeklyGoal: 40, waiting: 0 }

test('a week-long hit while quiet is held; a day-long one is not', () => {
  assert.deepEqual(holdOnQuiet(`week-${WK}`, null, '2026-12-09', WK), { key: `week-${WK}`, kind: 'week', week: WK, on: '2026-12-09' })
  assert.deepEqual(holdOnQuiet(`caught-${WK}`, null, '2026-12-09', WK), { key: `caught-${WK}`, kind: 'caught', week: WK, on: '2026-12-09' })
  assert.equal(holdOnQuiet('day-2026-12-09', null, '2026-12-09', WK), null)
  assert.equal(holdOnQuiet('card-2026-12-09', null, '2026-12-09', WK), null)
  assert.equal(holdOnQuiet(`week-2026-11-30`, null, '2026-12-09', WK), null, 'a key for another week is never held')
})

test('one record at most: the first held one stays, with its own day', () => {
  const first = holdOnQuiet(`week-${WK}`, null, '2026-12-09', WK)!
  assert.equal(holdOnQuiet(`caught-${WK}`, first, '2026-12-09', WK), first)
  assert.equal(holdOnQuiet(`week-${WK}`, first, '2026-12-10', WK), first, 'a second Sympathy card the next morning does not move it')
})

test('back the next local day, not the same day: compared as dates, never hours', () => {
  const h = holdOnQuiet(`week-${WK}`, null, '2026-12-09', WK)!
  assert.equal(heldVerdict(h, '2026-12-09', WK, met), 'wait', 'same day, however late')
  assert.equal(heldVerdict(h, '2026-12-10', WK, met), 'show', 'next day, at any hour (an 11:55 p.m. card shows after midnight)')
  assert.equal(heldVerdict(h, '2026-12-08', WK, met), 'wait', 'a clock that went back a day only waits, never fires twice')
  // the dates come from the phone's own calendar: a card at 12:05 a.m. waits for the following day
  const at1205 = ymd(new Date(2026, 11, 9, 0, 5)), at2355 = ymd(new Date(2026, 11, 9, 23, 55))
  assert.equal(at1205, '2026-12-09'); assert.equal(at2355, '2026-12-09')
  assert.equal(ymd(addDays(parse('2026-12-09'), 1)), '2026-12-10')
})

test('week boundary: Saturday shows Sunday; Sunday shows nothing Monday; a past week is dropped', () => {
  const sat = holdOnQuiet(`week-${WK}`, null, '2026-12-12', WK)!
  assert.equal(heldVerdict(sat, '2026-12-13', ymd(weekStart(parse('2026-12-13'))), met), 'show')
  const sun = holdOnQuiet(`week-${WK}`, null, '2026-12-13', WK)!
  assert.equal(heldVerdict(sun, '2026-12-14', ymd(weekStart(parse('2026-12-14'))), met), 'drop')
  assert.equal(ymd(weekStart(parse('2026-12-13'))), WK, 'Sunday is still the Monday-start week')
})

test('skipped day: held Wednesday, Today first opened Friday of the same week, still true: shows', () => {
  const h = holdOnQuiet(`week-${WK}`, null, '2026-12-09', WK)!
  assert.equal(heldVerdict(h, '2026-12-11', WK, met), 'show')
})

test('still true, checked at show time: weekly needs the count; caught-up needs nobody waiting', () => {
  const w = holdOnQuiet(`week-${WK}`, null, '2026-12-09', WK)!, c = holdOnQuiet(`caught-${WK}`, null, '2026-12-09', WK)!
  assert.equal(heldVerdict(w, '2026-12-10', WK, { ...met, weekCount: 39 }), 'drop', 'back under goal (an undo): dropped, not held')
  assert.equal(heldVerdict(c, '2026-12-10', WK, { ...met, waiting: 1 }), 'drop', 'someone waiting again: dropped')
  assert.equal(heldVerdict(c, '2026-12-10', WK, { ...met, weekCount: 0, waiting: 0 }), 'show', "caught-up does not need today's list done, only nobody waiting")
})

test('old or odd phone state is just "nothing held", never an error', () => {
  for (const x of [null, undefined, 0, '', 'week', [], {}, { key: `week-${WK}` }, { key: `week-${WK}`, kind: 'week', week: WK, on: 'yesterday' },
    { key: `week-${WK}`, kind: 'caught', week: WK, on: '2026-12-09' }, { key: `day-2026-12-09`, kind: 'week', week: WK, on: '2026-12-09' },
    { key: `week-2026-11-30`, kind: 'week', week: WK, on: '2026-12-09' }]) assert.equal(readHeld(x), null, JSON.stringify(x))
  const ok: Held = { key: `caught-${WK}`, kind: 'caught', week: WK, on: '2026-12-09' }
  assert.deepEqual(readHeld(JSON.parse(JSON.stringify(ok))), ok)
  assert.equal(heldStoreKey('agent-1'), 'rs-cele-deferred-agent-1')
})
