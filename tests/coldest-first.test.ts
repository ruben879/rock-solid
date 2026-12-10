// Coldest first Today (Dec 10, 2026): occasions and follow-ups keep first dibs; leftover rotation slots go to the
// coldest people, with no randomness anywhere; unfinished carryover yields to anyone at coolness 1.5 or more.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freshQueue, newDayIds, touchedSince } from '../src/lib/todayQueue.ts'
import { rankPool, rotation, SEVERELY_COLD, type Contact, type Profile, type Touch } from '../src/lib/model.ts'
import { addDays, today, weekStart, ymd } from '../src/lib/dates.ts'
import type { FollowUp } from '../src/lib/followUps.ts'

const D = (k: number) => ymd(addDays(today(), k))
const DAY = D(0)
// Live settings Dec 10: A every 21 days, B every 40. Goal 8, set by hand (not from people).
const me = { id: 'me', brokerage_id: 'b', full_name: 'Ruben Trujillo', email: 'r@example.test', role: 'broker', coach_id: null,
  tier_days: { A: 21, B: 40, U: 40 }, daily_goal: 8, weekly_goal: 40, card_rule: true, plan: { income: 1, auto_goals: 0 } } as unknown as Profile
const P = (id: string, name: string, tier: 'A' | 'B', x: Partial<Contact> = {}): Contact => {
  const [first, ...rest] = name.split(' ')
  return { id, agent_id: 'me', brokerage_id: 'b', first_name: first, last_name: rest.join(' '), phone: null, email: null, address: null, city: null, state: null, zip: null,
    tier, notes: null, birthday: null, home_anniversary: null, prior_touches: 0, added_on: '2025-01-01', last_touch_on: null, skip_until: null, sphere: 'client', ...x } as Contact
}
let tn = 0
const T = (contact_id: string, occurred_on: string, kind: Touch['kind'] = 'text', is_group = false): Touch =>
  ({ id: `t${++tn}`, agent_id: 'me', contact_id, kind, is_group, note: null, occurred_on } as Touch)
const F = (contact_id: string, due_on: string): FollowUp => ({ id: `f${++tn}`, agent_id: 'me', brokerage_id: 'b', contact_id, due_on, note: null, done_at: null })
const names = (ids: string[], cs: Contact[]) => ids.map((id) => { const c = cs.find((x) => x.id === id)!; return `${c.first_name} ${c.last_name}` })
const cool = (cs: Contact[], ts: Touch[], p: Profile = me) => new Map(rankPool(cs, p, ts, new Set(), new Set()).map((x) => [x.c.id, x.cool]))

// ---------- The Dec 10 worked example (same days and tiers as the real one; names made up, this repo is public) ----------
function dec10() {
  const cs = [
    P('dale', 'Dale Carver', 'B', { home_anniversary: D(5).replace(/^\d{4}/, '2019'), home_plan: 'card' }),
    P('greta', 'Greta Moss', 'A'), P('miles', 'Miles Kent', 'A'), P('cora', 'Cora Jean Wade', 'A'),
    P('blake', 'Blake Gray', 'A'), P('cami', 'Cami Shaw', 'A', { birthday: D(6).replace(/^\d{4}/, '1990'), birthday_plan: 'card' }),
    P('joel', 'Joel Reyes', 'A'), P('lane', 'Lane Wolfe', 'A'), P('toby', 'Toby Lund', 'A'),
    P('drew', 'Drew Tate', 'A'), P('rory', 'Rory Banks', 'A'),
    P('lyle', 'Lyle Rowe', 'B'), P('kira', 'Kira Fenn', 'B'), P('sasha', 'Sasha Mills', 'B'), P('jude', 'Jude Hart', 'B'),
    P('milo', 'Milo Stone', 'B'), P('kendall', 'Kendall Troy', 'B'),
  ]
  const ts = [
    T('dale', D(-10)), T('greta', D(-64)), T('miles', D(-50)), T('cora', D(-45), 'card'),
    ...['blake', 'cami', 'joel', 'lane', 'toby'].map((id) => T(id, D(-44))),
    T('drew', D(-35)), T('rory', D(-24)), T('lyle', D(-44)), T('milo', D(-30)), T('kendall', D(-38)),
    // Kira, Sasha and Jude only ever got the group newsletter: never touched for the queue
    T('kira', D(-20), 'email', true), T('sasha', D(-20), 'email', true), T('jude', D(-20), 'email', true),
  ]
  return { cs, ts }
}

test('the Dec 10 worked example: Dale Carver, then the seven coldest A clients; Toby Lund is first out', () => {
  const { cs, ts } = dec10()
  const c = cool(cs, ts)
  assert.equal(c.get('greta')!.toFixed(2), '3.05'); assert.equal(c.get('miles')!.toFixed(2), '2.38'); assert.equal(c.get('cora')!.toFixed(2), '2.14')
  assert.equal(c.get('toby')!.toFixed(2), '2.10'); assert.equal(c.get('drew')!.toFixed(2), '1.67'); assert.equal(c.get('lyle')!.toFixed(2), '1.10'); assert.equal(c.get('kira'), 1.5)
  // The saved Dec 9 list carried over unfinished (Dec 9 had zero touches): it no longer outranks the cold band.
  const last = { day: D(-1), ids: ['kira', 'sasha', 'lyle', 'milo', 'cami', 'kendall', 'jude'] }
  const q = freshQueue(cs, ts, me, last, [])
  assert.deepEqual(names(q, cs), ['Dale Carver', 'Greta Moss', 'Miles Kent', 'Cora Jean Wade', 'Blake Gray', 'Cami Shaw', 'Joel Reyes', 'Lane Wolfe'])
  // Toby Lund starts tomorrow's band, then Drew Tate, then the 1.5s (never touched, and B clients at 1.5)
  const rest = rankPool(cs, me, ts, new Set(), new Set(q)).map((x) => x.c.id)
  assert.deepEqual(rest.slice(0, 2), ['toby', 'drew'])
  assert.ok(!q.includes('lyle'), 'Lyle Rowe (1.10) never takes a slot while Greta (3.05) is eligible')
  assert.ok(!q.includes('cami') || q.indexOf('cami') === 5, 'Cami qualifies on coolness alone; her birthday 6 days out gives no boost')
})

test('determinism: same inputs, same list, same order, and no random source is touched', () => {
  const { cs, ts } = dec10()
  const rnd = Math.random
  Math.random = () => { throw new Error('Math.random used') }
  try {
    const a = freshQueue(cs, ts, me, null, []), b = freshQueue([...cs].reverse(), [...ts].reverse(), me, null, [])
    assert.deepEqual(a, b)
  } finally { Math.random = rnd }
  const src = readFileSync(new URL('../src/lib/todayQueue.ts', import.meta.url), 'utf8') + readFileSync(new URL('../src/lib/model.ts', import.meta.url), 'utf8')
  assert.ok(!/Math\.random|seeded\(|shuffled\(/.test(src), 'no lottery or shuffle left in the Today code')
})

test('tier alone buys nothing: a just-due A never beats a B at double interval', () => {
  const cs = [P('a', 'Just Due', 'A'), P('b', 'Double B', 'B')]
  const ts = [T('a', D(-22)), T('b', D(-80))]
  assert.deepEqual(rotation(cs, me, ts, new Set(), new Set(), 1).map((c) => c.id), ['b'])
})

// ---------- Tie-breakers, one per level ----------
test('tie 1: equal coolness goes to more days past interval', () => {
  const cs = [P('a', 'Amy A', 'A'), P('b', 'Bea B', 'B')]
  const ts = [T('a', D(-42)), T('b', D(-80))] // both 2.0; A is 21 days past, B 40
  assert.deepEqual(rotation(cs, me, ts, new Set(), new Set(), 2).map((c) => c.id), ['b', 'a'])
})
test('tie 2: equal coolness and days past goes A before B', () => {
  const p = { ...me, tier_days: { A: 30, B: 30, U: 30 } } as Profile
  const cs = [P('b', 'Aaron Bee', 'B'), P('a', 'Zed Aye', 'A')]
  const ts = [T('a', D(-60)), T('b', D(-60))]
  assert.deepEqual(rotation(cs, p, ts, new Set(), new Set(), 2).map((c) => c.id), ['a', 'b'])
})
test('tie 3: then name A to Z, ignoring case; tie 4: then id', () => {
  const cs = [P('z', 'bob Smith', 'A'), P('y', 'Adam Smith', 'A'), P('x2', 'Carl Jones', 'A'), P('x1', 'Carl Jones', 'A')]
  const ts = cs.map((c) => T(c.id, D(-44)))
  assert.deepEqual(rotation(cs, me, ts, new Set(), new Set(), 4).map((c) => c.id), ['y', 'z', 'x1', 'x2'])
})
test('the five-way 44-day tie resolves by name: Blake, Cami, Joel, Lane, Toby', () => {
  const { cs, ts } = dec10()
  const five = rankPool(cs, me, ts, new Set(), new Set()).filter((x) => x.cool.toFixed(2) === '2.10').map((x) => x.c.first_name)
  assert.deepEqual(five, ['Blake', 'Cami', 'Joel', 'Lane', 'Toby'])
})
test('never touched: flat 1.5, behind everyone above, ahead of everyone below; a real 1.5 goes first', () => {
  const cs = [P('below', 'Below Band', 'B'), P('never', 'Never Touched', 'B'), P('real', 'Real Fifteen', 'B'), P('above', 'Above Band', 'A')]
  const ts = [T('below', D(-56)), T('real', D(-60)), T('above', D(-34)), T('never', D(-3), 'email', true)]
  assert.deepEqual(rotation(cs, me, ts, new Set(), new Set(), 4).map((c) => c.id), ['above', 'real', 'never', 'below'])
})

// ---------- Carryover ----------
test('carryover at 1.10 takes no slot while anyone at 1.5 or more is unselected', () => {
  const { cs, ts } = dec10()
  const ids = newDayIds({ contacts: cs, touches: ts, agent: me, touchedThisWeek: new Set(), top: [], size: 3, day: DAY, last: { day: D(-1), ids: ['lyle'] } })
  assert.deepEqual(ids, ['greta', 'miles', 'cora'])
})
test('below the band, unfinished carryover takes slots before the rest of the pool, in the saved order', () => {
  const cs = [P('x', 'Xena Carry', 'B'), P('y', 'Yuri Carry', 'B'), P('z', 'Zoe Colder', 'B'), P('w', 'Walt Warm', 'B')]
  const ts = [T('x', D(-44)), T('y', D(-42)), T('z', D(-56)), T('w', D(-41))] // 1.10, 1.05, 1.40, 1.03
  const ids = newDayIds({ contacts: cs, touches: ts, agent: me, touchedThisWeek: new Set(), top: [], size: 4, day: DAY, last: { day: D(-1), ids: ['y', 'x'] } })
  assert.deepEqual(ids, ['y', 'x', 'z', 'w'])
})
test('a carryover person at 2.0 stands in the band at their coldness place: behind 2.2, ahead of 1.8', () => {
  const cs = [P('c20', 'Carry Twenty', 'B'), P('h22', 'Hot TwentyTwo', 'B'), P('l18', 'Low Eighteen', 'B')]
  const ts = [T('c20', D(-80)), T('h22', D(-88)), T('l18', D(-72))]
  const ids = newDayIds({ contacts: cs, touches: ts, agent: me, touchedThisWeek: new Set(), top: [], size: 3, day: DAY, last: { day: D(-1), ids: ['c20'] } })
  assert.deepEqual(ids, ['h22', 'c20', 'l18'])
})
test('a missed day never snowballs: eight unfinished from the last list still make an 8-person list', () => {
  const { cs, ts } = dec10()
  const last = { day: D(-2), ids: cs.map((c) => c.id).slice(0, 12) }
  const ids = newDayIds({ contacts: cs, touches: ts, agent: me, touchedThisWeek: new Set(), top: [], size: 8, day: DAY, last })
  assert.equal(ids.length, 8); assert.equal(new Set(ids).size, 8)
})

// ---------- First dibs unchanged ----------
test('occasions first, capped at half the goal, using goal slots; rotation fills the rest coldest first', () => {
  const bd = (id: string) => P(id, `Bday ${id}`, 'B', { birthday: DAY.replace(/^\d{4}/, '1980'), birthday_plan: 'text' })
  const { cs, ts } = dec10()
  const all = [...cs.filter((c) => c.id !== 'dale'), ...['b1', 'b2', 'b3', 'b4', 'b5', 'b6'].map(bd)]
  const q = freshQueue(all, ts, me, null, [])
  assert.equal(q.length, 8)
  assert.deepEqual(q.slice(0, 4), ['b1', 'b2', 'b3', 'b4'], 'four occasion entries (half of 8), first')
  assert.deepEqual(q.slice(4), ['greta', 'miles', 'cora', 'blake'])
})
test('follow-ups stay unlimited and extra, each person once, never also a rotation pick however cold', () => {
  const { cs, ts } = dec10()
  const extra = Array.from({ length: 10 }, (_, i) => P(`f${i}`, `Follow Up${String.fromCharCode(65 + i)}`, 'B'))
  const fus = [...extra.map((c) => F(c.id, D(0))), F('greta', D(-1)), F('greta', D(-2)), F('greta', D(0))]
  const q = freshQueue([...cs, ...extra], [...ts, ...extra.map((c) => T(c.id, D(-5)))], me, null, fus)
  const fuPeople = q.filter((id) => id === 'greta' || id.startsWith('f'))
  assert.equal(fuPeople.length, 11, 'all ten plus Greta, more than the goal')
  assert.equal(q.filter((id) => id === 'greta').length, 1, 'Greta (three due, and the coldest) appears once')
  assert.equal(q[0], 'dale', 'the occasion still comes first')
  const rot = q.slice(1 + 11)
  assert.equal(rot.length, 7, 'rotation still fills the 7 slots the occasion left')
  assert.ok(!rot.includes('greta'))
  assert.deepEqual(rot.slice(0, 2), ['miles', 'cora'])
  // a touch today does not take her off; Done on every due one does
  assert.ok(freshQueue([...cs, ...extra], [...ts, T('greta', DAY)], me, null, fus).includes('greta'))
  assert.ok(!freshQueue([...cs, ...extra], [...ts, T('greta', DAY)], me, null, fus.filter((f) => f.contact_id !== 'greta')).includes('greta'), 'all three Done (and reached today): off the list')
})
test('done-today people come first and use slots; nobody appears twice', () => {
  const { cs, ts } = dec10()
  const ids = newDayIds({ contacts: cs, touches: [...ts, T('lyle', DAY), T('jude', DAY, 'card')], agent: me, touchedThisWeek: new Set(['lyle', 'jude']), top: ['dale'], size: 7, day: DAY, last: { day: D(-1), ids: ['lyle', 'greta'] } })
  assert.deepEqual(ids.slice(0, 2).sort(), ['jude', 'lyle'])
  assert.equal(ids.length, 7); assert.equal(new Set(ids).size, 7)
  assert.deepEqual(ids.slice(2), ['greta', 'miles', 'cora', 'blake', 'cami'])
})

// ---------- Pool rules unchanged ----------
test('eligibility unchanged: reached since Monday or skipped never enter; group touches never warm anyone; cards do', () => {
  const cs = [P('mon', 'Touched Monday', 'A'), P('skip', 'Skipped Person', 'A', { skip_until: D(7) }), P('grp', 'Group Only', 'A'), P('card', 'Card Sent', 'A'), P('cold', 'Plain Cold', 'A')]
  const ts = [T('mon', D(-90)), T('skip', D(-90)), T('grp', D(-60)), T('grp', D(-1), 'email', true), T('card', D(-60)), T('card', D(-2), 'card'), T('cold', D(-30))]
  const week = touchedSince(ts, ymd(weekStart()))
  week.add('mon')
  const ids = rotation(cs, me, ts, week, new Set(), 5).map((c) => c.id)
  assert.ok(!ids.includes('mon') && !ids.includes('skip'))
  assert.equal(ids[0], 'grp', 'the newsletter did not warm them up')
  assert.ok(!ids.slice(0, 2).includes('card'), 'the card did')
})
test('skip substitute: the next person under the ordering, never a draw', () => {
  const { cs, ts } = dec10()
  const list = ['greta', 'miles', 'cora', 'blake', 'cami', 'joel', 'lane']
  // replace(): the skipped person is excluded along with today's list
  const sub = rotation(cs, me, ts, new Set(), new Set([...list, 'miles', 'dale']), 1).map((c) => c.id)
  assert.deepEqual(sub, ['toby'])
  assert.deepEqual(rotation(cs, me, ts, new Set(), new Set([...list, 'miles', 'dale']), 1).map((c) => c.id), sub, 'same answer every time')
})
test('a tiny pool gives a short list with no error; the list never passes the goal', () => {
  const cs = [P('only', 'Only One', 'A')]
  const ids = newDayIds({ contacts: cs, touches: [T('only', D(-30))], agent: me, touchedThisWeek: new Set(), top: [], size: 8, day: DAY, last: null })
  assert.deepEqual(ids, ['only'])
  const { cs: big, ts } = dec10()
  assert.ok(newDayIds({ contacts: big, touches: ts, agent: me, touchedThisWeek: new Set(), top: [], size: 8, day: DAY, last: null }).length <= 8)
})
test('the ordering writes nothing: inputs are left exactly as they were', () => {
  const { cs, ts } = dec10()
  const freeze = <T>(x: T): T => { Object.freeze(x); if (x && typeof x === 'object') Object.values(x).forEach((v) => v && typeof v === 'object' && !Object.isFrozen(v) && freeze(v)); return x }
  const before = JSON.stringify([cs, ts])
  freshQueue(freeze(cs), freeze(ts), freeze({ ...me }) as Profile, freeze({ day: D(-1), ids: ['kira'] }), [])
  assert.equal(JSON.stringify([cs, ts]), before)
  assert.equal(SEVERELY_COLD, 1.5)
})

// ---------- Sympathy ----------
test('Sympathy is a standard card occasion, spelled exactly, right before Other', () => {
  const src = readFileSync(new URL('../src/views/agent.tsx', import.meta.url), 'utf8')
  const list = JSON.parse(src.match(/const OCCASIONS = (\[[^\]]*\])/)![1].replace(/'/g, '"')) as string[]
  assert.deepEqual(list, ['Thank You', 'Birthday', 'Home Anniversary', 'Wedding Anniversary', 'Just Because', 'Congratulations', 'Encouragement', 'Follow-Up', 'Sympathy', 'Other'])
  assert.ok(list.includes('Sympathy') && !list.some((x) => x !== 'Sympathy' && x.toLowerCase().trim() === 'sympathy'))
})
