import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { supabase } from '../supabase'
import { addDays, monthStart, today, weekStart, ymd } from './dates'
import type { BirthdayPlan, Brokerage, Card, Contact, FollowUp, Occasion, Profile, Tally, Tier, Touch, TouchKind } from './model'
import { OCCASION_META, cardWithin12Months, fullName, newDatePlans } from './model'
import type { CheckItem, Existing, MatchField, MatchPlan } from './importer'
import { compareRow } from './importer'
import { exec, flush, getCached, isNetworkError, isOnline, pendingCount, setCached, subscribe, uuid, type AgentData, type SpouseEcho } from './offline'
import { dueLeadCount } from './leadsDue'
export type { AgentData } from './offline'

const PROFILE_COLS = 'id, brokerage_id, full_name, email, role, coach_id, tier_days, daily_goal, weekly_goal, card_rule, plan'

/** Supabase returns at most 1000 rows per request; page through larger results. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

function stash<T>(k: string, v?: T): T | null {
  try {
    if (v !== undefined) { localStorage.setItem(k, JSON.stringify(v)); return v }
    const raw = localStorage.getItem(k)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

/** Someone who hasn't set goals yet gets goals sized for 100 people: 100 x 16 one-on-one touches a year, over 52 weeks of 5 days. */
// A never-set goal becomes the starter goal, and a week is 5 workdays (shared with the morning nudge).
import { STARTER_DAILY_GOAL, withGoals } from './todayQueue'
export { STARTER_DAILY_GOAL }

/** Your profile and brokerage. Falls back to the copy saved on the phone when offline. */
export async function loadMe(userId: string): Promise<{ profile: Profile | null; brokerage: Brokerage | null }> {
  const k = `rs-me-${userId}`
  try {
    const { data: profile, error } = await supabase.from('profiles').select(PROFILE_COLS).eq('id', userId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!profile) return { profile: null, brokerage: null }
    const { data: brokerage } = await supabase.from('brokerages').select('id, name, settings').eq('id', profile.brokerage_id).maybeSingle()
    const me = withGoals(profile as Profile)
    return stash(k, { profile: me, brokerage: brokerage as Brokerage | null }) as { profile: Profile; brokerage: Brokerage | null }
  } catch (e) {
    const saved = stash<{ profile: Profile; brokerage: Brokerage | null }>(k)
    if (saved && isNetworkError(e)) return saved
    throw e
  }
}

export async function loadTeam(brokerageId: string) {
  const k = `rs-team-${brokerageId}`
  try {
    const { data, error } = await supabase.from('profiles').select(PROFILE_COLS).eq('brokerage_id', brokerageId).order('full_name')
    if (error) throw new Error(error.message)
    return stash(k, ((data ?? []) as Profile[]).map(withGoals)) as Profile[]
  } catch (e) {
    const saved = stash<Profile[]>(k)
    if (saved && isNetworkError(e)) return saved
    throw e
  }
}

export async function loadAgentData(agentIds: string[]): Promise<AgentData> {
  const since = ymd(addDays(today(), -400))
  const [contacts, touches, cards, tallies] = await Promise.all([
    fetchAll<Contact>((a, b) => supabase.from('contacts').select('*').in('agent_id', agentIds).order('last_name').range(a, b)),
    fetchAll<Touch>((a, b) =>
      supabase.from('touches').select('id, agent_id, contact_id, kind, is_group, note, occurred_on, created_at').in('agent_id', agentIds).gte('occurred_on', since).order('occurred_on').range(a, b),
    ),
    fetchAll<Card>((a, b) => supabase.from('cards').select('*').in('agent_id', agentIds).gte('sent_on', since).order('sent_on').range(a, b)),
    fetchAll<Tally>((a, b) => supabase.from('tallies').select('agent_id, month, kind, count').in('agent_id', agentIds).in('month', [...new Set([ymd(monthStart()), ymd(weekStart())])]).range(a, b)),
  ])
  // Spouse History entries: a missing table (0024 not run yet) just means none.
  const echoes = await fetchAll<SpouseEcho>((a, b) => supabase.from('spouse_echoes').select('id, contact_id, touch_id, kind, occurred_on').in('agent_id', agentIds).gte('occurred_on', since).order('occurred_on').range(a, b)).catch(() => [] as SpouseEcho[])
  // Open follow-ups only (done ones never show). Until the 0025 SQL is run there are none.
  const followUps = await fetchAll<FollowUp>((a, b) => supabase.from('follow_ups').select('id, agent_id, brokerage_id, contact_id, due_on, note, done_at, created_at').in('agent_id', agentIds).is('done_at', null).order('due_on').range(a, b)).catch(() => [] as FollowUp[])
  return { contacts, touches, cards, tallies, echoes, followUps }
}

/** Everything ever logged with one person (the app only keeps the last year or so on the phone). */
export async function loadContactHistory(contactId: string): Promise<{ touches: Touch[]; cards: Card[] }> {
  const [t, k] = await Promise.all([
    supabase.from('touches').select('id, agent_id, contact_id, kind, is_group, note, occurred_on, created_at').eq('contact_id', contactId).order('occurred_on', { ascending: false }).limit(1000),
    supabase.from('cards').select('*').eq('contact_id', contactId).order('sent_on', { ascending: false }).limit(500),
  ])
  if (t.error) throw new Error(t.error.message)
  return { touches: (t.data ?? []) as Touch[], cards: (k.data ?? []) as Card[] }
}

/**
 * Loads an agent's data. Shows the copy saved on the phone right away, sends any changes made offline,
 * then refreshes from the server. Offline, it keeps working from the saved copy.
 */
export function useAgentData(agentIds: string[]) {
  const key = agentIds.join(',')
  const [data, setData] = useState<AgentData | null>(() => (key ? getCached(key) : null))
  const [error, setError] = useState('')
  useEffect(() => {
    if (!key) return
    const c = getCached(key)
    if (c) setData(c)
    return subscribe(key, setData)
  }, [key])
  const reload = useCallback(async () => {
    if (!key) {
      setData({ contacts: [], touches: [], cards: [], tallies: [] })
      return
    }
    if (!isOnline()) {
      const c = getCached(key)
      if (c) { setData(c); setError(''); return }
    }
    try {
      if (pendingCount()) await flush()
      if (pendingCount() && !isOnline()) return
      const fresh = await loadAgentData(key.split(','))
      // Don't overwrite changes that are still waiting to be sent.
      if (!pendingCount()) setCached(key, fresh)
      else setData(getCached(key) ?? fresh)
      setError('')
    } catch (e) {
      const c = getCached(key)
      if (c && isNetworkError(e)) { setData(c); setError(''); return }
      setError((e as Error).message)
    }
  }, [key])
  useEffect(() => {
    reload()
    const again = () => { reload() }
    window.addEventListener('rs-synced', again)
    return () => window.removeEventListener('rs-synced', again)
  }, [reload])
  // Two spheres, kept apart: everything client-side only ever sees clients and their touches.
  const split = useMemo(() => (data ? splitSpheres(data) : null), [data])
  return { data: split?.client ?? null, recruits: split?.recruit ?? null, leads: split?.lead ?? null, error, reload }
}

/**
 * How many of your leads need you today, for the bubble on the Leads tab. Reads the copy of your data already on the
 * phone and follows it live (every log, edit or refresh updates it), without loading anything extra.
 * Re-checks the date when the app comes back and each minute, so a follow-up coming due raises it on its own.
 */
export function useDueLeadCount(agentId: string | null | undefined) {
  const [data, setData] = useState<AgentData | null>(() => (agentId ? getCached(agentId) : null))
  const [day, setDay] = useState(() => ymd(today()))
  useEffect(() => {
    if (!agentId) { setData(null); return }
    setData(getCached(agentId))
    return subscribe(agentId, setData)
  }, [agentId])
  useEffect(() => {
    const tick = () => setDay(ymd(today()))
    const vis = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', vis)
    const t = setInterval(tick, 60000)
    return () => { document.removeEventListener('visibilitychange', vis); clearInterval(t) }
  }, [])
  return useMemo(() => (data ? dueLeadCount(data.contacts, data.followUps ?? [], day) : 0), [data, day])
}

/** Recruits and leads, and their touches, kept out of every client list, queue and count. */
export interface RecruitData { contacts: Contact[]; touches: Touch[]; followUps: FollowUp[] }
export function splitSpheres(d: AgentData): { client: AgentData; recruit: RecruitData; lead: RecruitData } {
  const rec = d.contacts.filter((c) => c.sphere === 'recruit'), led = d.contacts.filter((c) => c.sphere === 'lead')
  const fus = d.followUps ?? []
  if (!rec.length && !led.length) return { client: { ...d, followUps: fus }, recruit: { contacts: [], touches: [], followUps: [] }, lead: { contacts: [], touches: [], followUps: [] } }
  const recIds = new Set(rec.map((c) => c.id)), leadIds = new Set(led.map((c) => c.id))
  const other = (t: Touch) => !!t.contact_id && (recIds.has(t.contact_id) || leadIds.has(t.contact_id))
  return {
    client: { ...d, contacts: d.contacts.filter((c) => c.sphere !== 'recruit' && c.sphere !== 'lead'), touches: d.touches.filter((t) => !other(t)), followUps: fus.filter((f) => !recIds.has(f.contact_id) && !leadIds.has(f.contact_id)) },
    recruit: { contacts: rec, touches: d.touches.filter((t) => t.contact_id && recIds.has(t.contact_id)), followUps: fus.filter((f) => recIds.has(f.contact_id)) },
    lead: { contacts: led, touches: d.touches.filter((t) => t.contact_id && leadIds.has(t.contact_id)), followUps: fus.filter((f) => leadIds.has(f.contact_id)) },
  }
}

// ---------- Recruiting ----------
const recruitErr = (m: string) => (/licensed_on/.test(m) ? 'The license date needs the 0017 SQL run in Supabase first.' : /sphere|stage|temperature|kind_check|joined_on|meeting_on/.test(m) ? 'The Agents view needs the 0016 SQL run in Supabase first.' : m)
/** Add or change a recruit. */
export async function saveRecruit(me: Profile, input: ContactInput, id?: string) {
  needOnline()
  if (id) {
    const r = await supabase.from('contacts').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id)
    if (r.error) throw new Error(recruitErr(r.error.message))
    return id
  }
  const newId = uuid()
  const r = await supabase.from('contacts').insert({
    id: newId, added_on: ymd(today()), tier: 'U', prior_touches: 0, stage: 'cold', temperature: 'B', stage_on: ymd(today()),
    ...input, sphere: 'recruit', agent_id: me.id, brokerage_id: me.brokerage_id,
  })
  if (r.error) throw new Error(recruitErr(r.error.message))
  return newId
}
/** Move a recruit to a new stage, and log it in their history (from → to). */
export async function setStage(me: Profile, c: Contact, stage: NonNullable<Contact['stage']>, extra: Partial<Contact> = {}, label?: string) {
  needOnline()
  const t = ymd(today())
  const r = await supabase.from('contacts').update({ stage, stage_on: t, ...extra, updated_at: new Date().toISOString() }).eq('id', c.id)
  if (r.error) throw new Error(recruitErr(r.error.message))
  const note = label ?? `${c.stage ?? 'cold'} → ${stage}`
  const r2 = await supabase.from('touches').insert({ id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: c.id, kind: 'stage', is_group: false, note, occurred_on: t })
  if (r2.error) throw new Error(recruitErr(r2.error.message))
}
/** Move someone between My Sphere and Recruiting. Everything they have comes along. */
export async function moveSphere(c: Contact, to: 'client' | 'recruit') {
  needOnline()
  const fields: Partial<Contact> = to === 'recruit'
    ? { sphere: 'recruit', stage: 'cold', temperature: 'watch', stage_on: ymd(today()) }
    : { sphere: 'client', tier: c.tier === 'U' || !c.tier ? 'U' : c.tier }
  const r = await supabase.from('contacts').update(fields).eq('id', c.id)
  if (r.error) throw new Error(recruitErr(r.error.message))
}
/** Log a recruiting touch (online, so it lands in the right sphere right away). */
export async function logRecruitTouch(me: Profile, c: Contact, kind: TouchKind, note = '') {
  needOnline()
  const row = { id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: c.id, kind, is_group: false, note: note || null, occurred_on: ymd(today()) }
  const r = await supabase.from('touches').insert(row)
  if (r.error) throw new Error(recruitErr(r.error.message))
  return row as Touch
}

function needOnline() {
  if (!isOnline()) throw new Error("You're offline. This one needs a connection, so try again when you're back online")
}

// ---------- Mutations (agent acting on their own data) ----------
function check<T>(r: { data: T; error: { message: string } | null }) {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export async function logTouch(me: Profile, contactId: string | null, kind: TouchKind, note?: string) {
  const row: Touch = { id: uuid(), agent_id: me.id, contact_id: contactId, kind, is_group: false, note: note || null, occurred_on: ymd(today()) }
  await exec(me.id, [{ t: 'insert', table: 'touches', rows: [{ ...row, brokerage_id: me.brokerage_id }] }])
  return row
}

/** Undo a logged touch. Also removes its Card a Day entry and resets the contact's last touch date. */
export async function deleteTouch(t: Touch, all: Touch[], cards: Card[]) {
  const key = t.agent_id
  const ops: Parameters<typeof exec>[1] = [{ t: 'delete', table: 'touches', id: t.id }]
  if (t.kind === 'card' && t.note?.startsWith('Card a Day: ')) {
    const name = t.note.slice('Card a Day: '.length)
    const card = cards.find((c) => c.sent_on === t.occurred_on && c.recipient_name === name)
    if (card) ops.push({ t: 'delete', table: 'cards', id: card.id })
  }
  if (t.contact_id) {
    const rest = all.filter((x) => x.contact_id === t.contact_id && x.id !== t.id).map((x) => x.occurred_on).sort().at(-1) ?? null
    ops.push({ t: 'update', table: 'contacts', id: t.contact_id, fields: { last_touch_on: rest } })
  }
  await exec(key, ops)
}

export async function updateTouch(me: Profile, id: string, fields: { kind?: TouchKind; note?: string | null }) {
  await exec(me.id, [{ t: 'update', table: 'touches', id, fields }])
}

export async function groupTouch(me: Profile, contacts: Contact[], kind: TouchKind, note = 'Group touch') {
  const rows = contacts.map((c) => ({ id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: c.id, kind, is_group: true, note, occurred_on: ymd(today()) }))
  const ops: Parameters<typeof exec>[1] = []
  for (let i = 0; i < rows.length; i += 500) ops.push({ t: 'insert', table: 'touches', rows: rows.slice(i, i + 500) })
  await exec(me.id, ops)
}

/** Undo a whole group send (an email newsletter or mailout logged for many people on one day). */
export async function undoGroupSend(me: Profile, kind: TouchKind, day: string, note: string | null) {
  needOnline()
  let q = supabase.from('touches').delete().eq('agent_id', me.id).eq('is_group', true).eq('kind', kind).eq('occurred_on', day)
  q = note === null ? q.is('note', null) : q.eq('note', note)
  check(await q)
}

export async function skipToNextWeek(c: Contact) {
  await exec(c.agent_id, [{ t: 'update', table: 'contacts', id: c.id, fields: { skip_until: ymd(addDays(weekStart(), 7)) } }])
}

// ---------- Follow-ups (Dec 7, 2026): several per person, each open until its own Done is tapped ----------
// Logging a touch never changes one. They work offline like touches (shown right away, sent when back online).
const fuErr = (e: unknown) => new Error(/follow_ups/.test((e as Error).message) ? 'Follow-ups need the 0025 SQL run in Supabase first.' : (e as Error).message)
/** Add a follow-up to someone's list. Returns it. */
export async function addFollowUp(c: Pick<Contact, 'id' | 'agent_id' | 'brokerage_id'>, due_on: string, note: string | null): Promise<FollowUp> {
  const f: FollowUp = { id: uuid(), agent_id: c.agent_id, brokerage_id: c.brokerage_id, contact_id: c.id, due_on, note: note?.trim() || null, done_at: null }
  try { await exec(c.agent_id, [{ t: 'insert', table: 'follow_ups', rows: [{ ...f }] }]) } catch (e) { throw fuErr(e) }
  return f
}
/** Change one follow-up's date and note. Nothing else on the list moves. */
export async function updateFollowUp(f: FollowUp, due_on: string, note: string | null) {
  try { await exec(f.agent_id, [{ t: 'update', table: 'follow_ups', id: f.id, fields: { due_on, note: note?.trim() || null } }]) } catch (e) { throw fuErr(e) }
}
/** Mark one follow-up done. It stays in the data but never shows again. */
export async function doneFollowUp(f: FollowUp) {
  try { await exec(f.agent_id, [{ t: 'update', table: 'follow_ups', id: f.id, fields: { done_at: new Date().toISOString() } }]) } catch (e) { throw fuErr(e) }
}
/** Delete one follow-up (that item only). */
export async function deleteFollowUp(f: FollowUp) {
  try { await exec(f.agent_id, [{ t: 'delete', table: 'follow_ups', id: f.id }]) } catch (e) { throw fuErr(e) }
}
/** How to celebrate a birthday or anniversary on Today: a text on the day, a card a few days early, both, or none. */
export async function setOccasionPlan(c: Contact, occ: Occasion, plan: BirthdayPlan) {
  needOnline()
  const col = OCCASION_META[occ].plan
  const { error } = await supabase.from('contacts').update({ [col]: plan }).eq('id', c.id)
  if (error) throw new Error(/_plan/.test(error.message) ? `These choices need the ${occ === 'birthday' ? '0014' : '0015'} SQL run in Supabase first.` : error.message)
}
/**
 * Frequency dial (Dec 30, 2026): save where this person's dial sits, on their contact record in Supabase, so the
 * setting follows them across phone and desktop. Never device-local. Online only, like the occasion choices.
 */
export async function setTouchDial(c: Pick<Contact, 'id'>, dial: number) {
  needOnline()
  const { error } = await supabase.from('contacts').update({ touch_dial: dial }).eq('id', c.id)
  if (error) throw new Error(/touch_dial/.test(error.message) ? 'The frequency dial needs the 0026 SQL run in Supabase first.' : error.message)
}
/** Link two people as spouses or partners (both ways), or unlink. Anyone they were linked to before is let go. */
export async function setPartner(me: Profile, a: Contact, b: Contact | null, all: Contact[]) {
  const ops: Parameters<typeof exec>[1] = []
  const free = (id: string | null | undefined) => { if (id && id !== b?.id && id !== a.id) ops.push({ t: 'update', table: 'contacts', id, fields: { partner_id: null } }) }
  free(a.partner_id)
  if (b) {
    free(all.find((x) => x.id === b.id)?.partner_id)
    ops.push({ t: 'update', table: 'contacts', id: a.id, fields: { partner_id: b.id } }, { t: 'update', table: 'contacts', id: b.id, fields: { partner_id: a.id } })
  } else ops.push({ t: 'update', table: 'contacts', id: a.id, fields: { partner_id: null } })
  await exec(me.id, ops)
}

export type ContactInput = Partial<Omit<Contact, 'id' | 'agent_id' | 'brokerage_id'>> & { first_name: string }

/** Saves a person. Returns their id (new people get one right away, so they work offline too). */
export async function saveContact(me: Profile, input: ContactInput, id?: string) {
  if (id) {
    await exec(me.id, [{ t: 'update', table: 'contacts', id, fields: { ...input, updated_at: new Date().toISOString() } }])
    return id
  }
  const newId = uuid()
  await exec(me.id, [{
    t: 'insert', table: 'contacts',
    rows: [{ id: newId, added_on: ymd(today()), tier: 'U', prior_touches: 0, last_touch_on: null, skip_until: null, ...input, agent_id: me.id, brokerage_id: me.brokerage_id }],
  }])
  return newId
}

export async function deleteContact(me: Profile, id: string) {
  await exec(me.id, [{ t: 'delete', table: 'contacts', id }])
}

/** Delete many people at once (their touch history goes with them). */
export async function deleteContacts(ids: string[]) {
  needOnline()
  for (let i = 0; i < ids.length; i += 200) check(await supabase.from('contacts').delete().in('id', ids.slice(i, i + 200)))
}
/** Tag many people at once. */
export async function setTiers(ids: string[], tier: Tier) {
  needOnline()
  for (let i = 0; i < ids.length; i += 200) check(await supabase.from('contacts').update({ tier }).in('id', ids.slice(i, i + 200)))
}

// ---------- Imports (entry forms and contact lists), with matching ----------
export interface ImportRecord {
  id: string; agent_id: string; source_label: string; imported: number; duplicates: number; errors: number
  details: { errorRows?: number[]; duplicates?: string[]; updated?: { name: string; fields: string[] }[]; checks?: number }
  created_at: string
}
const importErr = (m: string) => (/import_checks|import_gap_fill/.test(m) ? 'Import matching needs the 0021 SQL run in Supabase first.' : /import_batch_id|imports/.test(m) ? 'Imports need the 0020 SQL run in Supabase first.' : m)

/** The Owning agent's people (any sphere), fresh from the server, for matching. */
export async function ownerContactKeys(agentId: string) {
  needOnline()
  return fetchAll<Existing>((a, b) => supabase.from('contacts').select('id, first_name, last_name, email, phone, address, city, state, zip').eq('agent_id', agentId).range(a, b))
}

/**
 * Runs one import: records it (label, Owning agent, the counts, what was filled), fills blank fields on matched
 * contacts, creates the new people, and saves a Check item for every conflict or ambiguous match.
 * Entry form rows become New people (tier U, linked to the import, held out of Today until Kept).
 * Contact list rows are added straight to the sphere, as before (newRow builds them).
 */
export async function runImport(
  me: Profile, ownerId: string, label: string,
  plan: { create: { row: number }[]; updates: MatchPlan<{ row: number; first_name: string; last_name: string }>['updates']; duplicates: { key: string }[]; checks: CheckItem[]; errors?: number[] },
  newRow: (r: never, importId: string) => Record<string, unknown>,
): Promise<ImportRecord> {
  needOnline()
  const rec = {
    id: uuid(), brokerage_id: me.brokerage_id, agent_id: ownerId, imported_by: me.id, source_label: label,
    imported: plan.create.length, duplicates: plan.duplicates.length, errors: plan.errors?.length ?? 0,
    details: {
      errorRows: plan.errors ?? [], duplicates: plan.duplicates.map((d) => d.key),
      updated: plan.updates.map((u) => ({ name: u.name, fields: Object.keys(u.fields) })), checks: plan.checks.length,
    },
  }
  const r = await supabase.from('imports').insert(rec)
  if (r.error) throw new Error(importErr(r.error.message))
  const undo = async (m: string) => {
    // All or nothing for new people: take back any that already landed.
    await supabase.from('contacts').delete().eq('import_batch_id', rec.id)
    await supabase.from('imports').delete().eq('id', rec.id)
    throw new Error(importErr(m))
  }
  const rows = plan.create.map((x) => newRow(x as never, rec.id))
  for (let i = 0; i < rows.length; i += 500) {
    const ins = await supabase.from('contacts').insert(rows.slice(i, i + 500))
    if (ins.error) await undo(ins.error.message)
  }
  for (const u of plan.updates) {
    const g = await supabase.rpc('import_gap_fill', { p_import: rec.id, p_contact: u.contactId, p_fields: u.fields })
    if (g.error) throw new Error(importErr(g.error.message))
  }
  if (plan.checks.length) {
    const ins = await supabase.from('import_checks').insert(plan.checks.map((c) => checkRow(rec.id, me.brokerage_id, ownerId, c)))
    if (ins.error) throw new Error(importErr(ins.error.message))
  }
  return { ...rec, created_at: new Date().toISOString() }
}

function checkRow(importId: string, brokerageId: string, agentId: string, c: CheckItem) {
  return c.kind === 'field'
    ? { id: uuid(), status: 'pending', import_id: importId, brokerage_id: brokerageId, agent_id: agentId, contact_id: c.contactId, field: c.field, existing_value: c.existing, entry_value: c.entry, entry_snapshot: c.snapshot }
    : { id: uuid(), status: 'pending', import_id: importId, brokerage_id: brokerageId, agent_id: agentId, contact_id: c.emailContactId, contact_id_2: c.phoneContactId, field: null, entry_snapshot: c.snapshot }
}

export async function loadImport(id: string) {
  const { data, error } = await supabase.from('imports').select('id, agent_id, source_label, imported, duplicates, errors, details, created_at').eq('id', id).maybeSingle()
  if (error) throw new Error(importErr(error.message))
  return data as ImportRecord | null
}

/** Keep: pick A or B, and they join normal rotation (the batch link comes off). */
export async function keepNewPeople(ids: string[], tier: 'A' | 'B') {
  needOnline()
  for (let i = 0; i < ids.length; i += 200) {
    const r = await supabase.from('contacts').update({ tier, import_batch_id: null, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 200))
    if (r.error) throw new Error(importErr(r.error.message))
  }
}
/** Keep as lead: a New person from an entry goes to Leads (off Today, out of goals and tag counts). Dec 3, 2026. */
export async function keepNewPeopleAsLeads(ids: string[]) {
  needOnline()
  for (let i = 0; i < ids.length; i += 200) {
    const r = await supabase.from('contacts').update({ sphere: 'lead', tier: 'U', import_batch_id: null, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 200)).not('import_batch_id', 'is', null)
    if (r.error) throw new Error(leadErr(r.error.message))
  }
}
// ---------- Remove with Undo (Dec 10, 2026) ----------
// Remove in the New people review is held, not done: the person is hidden right away everywhere on the phone, and the
// delete is only sent when the Undo window closes. Undo inside the window simply cancels it, so nothing was ever deleted
// and their entry, its submission and its consent record are exactly as they were. If the app closes before the window
// ends, the delete never went out and they are still waiting in review next time (safe, never lost).
// Even after the delete, the entry submission and its consent record stay in the database (the link to the person clears).
export const UNDO_MS = 7000
const held = new Map<string, number>()
const heldListeners = new Set<() => void>()
let heldSnap: ReadonlySet<string> = new Set()
const heldChanged = () => { heldSnap = new Set(held.keys()); heldListeners.forEach((f) => f()) }
/** The New people whose Remove is waiting out its Undo window. */
export function useHeldRemovals(): ReadonlySet<string> {
  return useSyncExternalStore((f) => { heldListeners.add(f); return () => heldListeners.delete(f) }, () => heldSnap)
}
/** Hide them now; delete when the window ends. `done` hears how the delete went (an error puts them back in the list). */
export function removeNewPersonHeld(id: string, done: (err: Error | null) => void, ms = UNDO_MS) {
  if (held.has(id)) return
  held.set(id, window.setTimeout(async () => {
    let err: Error | null = null
    try { await removeNewPerson(id) } catch (e) { err = e as Error }
    held.delete(id); heldChanged(); done(err)
  }, ms))
  heldChanged()
}
/** Undo: cancel a held Remove. True when it was still waiting (so nothing was deleted). */
export function undoRemoveNewPerson(id: string): boolean {
  const t = held.get(id)
  if (t === undefined) return false
  window.clearTimeout(t); held.delete(id); heldChanged()
  return true
}

/** Remove: deletes a New person (junk or fake entry). Only ever called from the New people review list. */
export async function removeNewPerson(id: string) {
  needOnline()
  const r = await supabase.from('contacts').delete().eq('id', id).not('import_batch_id', 'is', null)
  if (r.error) throw new Error(importErr(r.error.message))
}

// ---------- Updates to check ----------
export interface ImportCheck {
  id: string; import_id: string; agent_id: string; contact_id: string | null; contact_id_2: string | null
  field: MatchField | null; existing_value: string | null; entry_value: string | null; entry_snapshot: Record<string, string | null>
  status: string; label?: string; names?: Record<string, string>
}
/** Pending Check items for one agent (optionally one import), with each import's label and the people's names. */
export async function loadChecks(agentId: string, importId?: string): Promise<ImportCheck[]> {
  let q = supabase.from('import_checks').select('id, import_id, agent_id, contact_id, contact_id_2, field, existing_value, entry_value, entry_snapshot, status').eq('agent_id', agentId).eq('status', 'pending').order('created_at')
  if (importId) q = q.eq('import_id', importId)
  const { data, error } = await q
  if (error) { if (/import_checks/.test(error.message)) return []; throw new Error(error.message) }
  const list = (data ?? []) as ImportCheck[]
  if (!list.length) return list
  const imps = [...new Set(list.map((c) => c.import_id))]
  const ids = [...new Set(list.flatMap((c) => [c.contact_id, c.contact_id_2]).filter(Boolean) as string[])]
  const [li, pe] = await Promise.all([
    supabase.from('imports').select('id, source_label').in('id', imps),
    supabase.from('contacts').select('id, first_name, last_name').in('id', ids),
  ])
  const labels = new Map(((li.data ?? []) as { id: string; source_label: string }[]).map((x) => [x.id, x.source_label]))
  const names = Object.fromEntries(((pe.data ?? []) as { id: string; first_name: string; last_name: string }[]).map((x) => [x.id, `${x.first_name} ${x.last_name}`.trim()]))
  return list.map((c) => ({ ...c, label: labels.get(c.import_id) ?? 'Import', names }))
}
const resolve = async (id: string, status: string, extra: Record<string, unknown> = {}) => {
  const r = await supabase.from('import_checks').update({ status, resolved_at: new Date().toISOString(), ...extra }).eq('id', id)
  if (r.error) throw new Error(importErr(r.error.message))
}
/** Keep mine: the entry's value is dropped; the contact isn't touched. */
export async function keepMine(c: ImportCheck) { needOnline(); await resolve(c.id, 'kept_mine') }
/** Use entry's: writes that one field on the contact, nothing else. */
export async function useEntry(c: ImportCheck) {
  needOnline()
  if (!c.contact_id || !c.field) return
  const r = await supabase.from('contacts').update({ [c.field]: c.entry_value, updated_at: new Date().toISOString() }).eq('id', c.contact_id)
  if (r.error) throw new Error(r.error.message)
  await resolve(c.id, 'used_entry')
}
/**
 * An ambiguous match, settled: Belongs to one of the two people (gap-fill and conflict rules run against that person
 * only), or Treat as new (a New person in that import's batch).
 */
export async function settleAmbiguous(me: Profile, c: ImportCheck, pick: string | 'new') {
  needOnline()
  const row = c.entry_snapshot
  if (pick === 'new') {
    const t = ymd(today())
    const label = c.label ?? 'Import'
    const ins = await supabase.from('contacts').insert({
      id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, first_name: row.first_name ?? '', last_name: row.last_name ?? '',
      email: row.email ?? null, phone: row.phone ?? null, address: row.address ?? null, city: row.city ?? null, state: row.state ?? null, zip: row.zip ?? null,
      tier: 'U', sphere: 'client', source: label, added_on: t, prior_touches: 0, import_batch_id: c.import_id,
    })
    if (ins.error) throw new Error(importErr(ins.error.message))
    await resolve(c.id, 'created_new')
    return
  }
  const { data, error } = await supabase.from('contacts').select('id, first_name, last_name, email, phone, address, city, state, zip').eq('id', pick).single()
  if (error) throw new Error(error.message)
  const { fills, conflicts } = compareRow(row, data as Existing)
  if (Object.keys(fills).length) {
    const g = await supabase.rpc('import_gap_fill', { p_import: c.import_id, p_contact: pick, p_fields: fills })
    if (g.error) throw new Error(importErr(g.error.message))
  }
  if (conflicts.length) {
    const ins = await supabase.from('import_checks').insert(conflicts.map((x) => checkRow(c.import_id, me.brokerage_id, me.id, { kind: 'field', row: 0, contactId: pick, field: x.field, existing: x.existing, entry: x.entry, snapshot: row })))
    if (ins.error) throw new Error(importErr(ins.error.message))
  }
  await resolve(c.id, 'assigned', { contact_id: pick })
}

export async function importContacts(me: Profile, rows: ContactInput[]) {
  needOnline()
  const t = ymd(today())
  const payload = rows.map((r) => ({ ...newDatePlans(r), ...r, tier: (r.tier ?? 'U') as Tier, agent_id: me.id, brokerage_id: me.brokerage_id, added_on: t }))
  for (let i = 0; i < payload.length; i += 500) check(await supabase.from('contacts').insert(payload.slice(i, i + 500)))
}


export async function logCard(me: Profile, cards: Card[], contacts: Contact[], input: { name: string; relationship: string; occasion: string; note: string; contactId?: string; alsoIds?: string[] }) {
  const repeat = me.card_rule && !!cardWithin12Months(cards, input.name)
  const n = input.name.toLowerCase().replace(/\s+/g, ' ').trim()
  const match = (input.contactId ? contacts.find((c) => c.id === input.contactId) : undefined) ?? contacts.find((c) => fullName(c).toLowerCase().replace(/\s+/g, ' ') === n)
  const card = {
    id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: match?.id ?? null,
    recipient_name: input.name.trim(), relationship: input.relationship, occasion: input.occasion,
    note: input.note || null, counts_for_challenge: !repeat, sent_on: ymd(today()),
  }
  const touch = { id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: match?.id ?? null, kind: 'card', is_group: false, note: `Card a Day: ${input.name.trim()}`, occurred_on: ymd(today()) }
  // Addressed to a couple: one card for Card a Day, a card touch for each of them.
  const also = (input.alsoIds ?? []).filter((id) => id !== match?.id).map((id) => ({ ...touch, id: uuid(), contact_id: id }))
  await exec(me.id, [{ t: 'insert', table: 'cards', rows: [card] }, { t: 'insert', table: 'touches', rows: [touch, ...also] }])
  return { repeat, match }
}

/**
 * One-time repair: cards logged as a plain touch (from a person's card or the record sheet) before they went through Card a Day.
 * Each becomes a real Card a Day entry, with the touch's note kept as the card's note.
 */
export async function repairPlainCards(me: Profile, touches: Touch[], cards: Card[], contacts: Contact[]) {
  const since = ymd(addDays(today(), -60))
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const ops: Parameters<typeof exec>[1] = []
  const made: Card[] = []
  for (const t of touches) {
    if (t.kind !== 'card' || t.is_group || !t.contact_id || t.occurred_on < since || t.note?.startsWith('Card a Day: ')) continue
    const c = byId.get(t.contact_id)
    if (!c) continue
    const name = fullName(c)
    if ([...cards, ...made].some((k) => k.sent_on === t.occurred_on && (k.contact_id === c.id || k.recipient_name === name))) continue
    const prior = [...cards, ...made].filter((k) => k.sent_on < t.occurred_on)
    const card = {
      id: uuid(), agent_id: me.id, brokerage_id: me.brokerage_id, contact_id: c.id, recipient_name: name, relationship: '', occasion: 'Other',
      note: t.note || null, counts_for_challenge: !(me.card_rule && !!cardWithin12Months(prior, name)), sent_on: t.occurred_on,
    }
    made.push(card as Card)
    ops.push({ t: 'insert', table: 'cards', rows: [card] }, { t: 'update', table: 'touches', id: t.id, fields: { note: `Card a Day: ${name}` } })
  }
  if (ops.length) await exec(me.id, ops)
  return made.length
}

export async function bumpTally(me: Profile, tallies: Tally[], kind: string, delta: number) {
  const cur = tallies.find((t) => t.kind === kind)?.count ?? 0
  await setTally(me, kind, cur + delta)
}

/** Weekly extras (social posts, videos, open houses) keep a count for this week too, saved as "<kind>@w" on the week's Monday. */
export const weekKind = (kind: string) => `${kind}@w`

/** Set this week's count. The month's count moves by the same amount, so the drawing and Progress stay right. */
export async function setWeekly(me: Profile, tallies: Tally[], kind: string, count: number) {
  const ws = ymd(weekStart())
  const ms = ymd(monthStart())
  const curW = tallies.find((t) => t.kind === weekKind(kind) && t.month === ws)?.count ?? 0
  const curM = tallies.find((t) => t.kind === kind && t.month === ms)?.count ?? 0
  const n = Math.max(0, count)
  const base = { agent_id: me.id, brokerage_id: me.brokerage_id }
  await exec(me.id, [
    { t: 'upsert', table: 'tallies', row: { ...base, month: ws, kind: weekKind(kind), count: n }, onConflict: 'agent_id,month,kind' },
    { t: 'upsert', table: 'tallies', row: { ...base, month: ms, kind, count: Math.max(0, curM + n - curW) }, onConflict: 'agent_id,month,kind' },
  ])
}

export async function setTally(me: Profile, kind: string, count: number) {
  const row = { agent_id: me.id, brokerage_id: me.brokerage_id, month: ymd(monthStart()), kind, count: Math.max(0, count) }
  await exec(me.id, [{ t: 'upsert', table: 'tallies', row, onConflict: 'agent_id,month,kind' }])
}

export async function updateMyProfile(me: Profile, fields: Partial<Pick<Profile, 'daily_goal' | 'weekly_goal' | 'card_rule' | 'tier_days' | 'plan' | 'full_name'>>) {
  needOnline()
  check(await supabase.from('profiles').update(fields).eq('id', me.id))
}

// ---------- Broker actions ----------
export async function saveBrokerageSettings(b: Brokerage, patch: Partial<Brokerage['settings']>) {
  needOnline()
  const { data, error } = await supabase.from('brokerages').select('settings').eq('id', b.id).single()
  if (error) throw new Error(error.message)
  check(await supabase.from('brokerages').update({ settings: { ...(data?.settings ?? {}), ...patch } }).eq('id', b.id))
}

export interface Invite {
  email: string
  full_name: string | null
  role: 'agent' | 'coach' | 'broker'
  coach_email: string | null
}

export async function loadInvites() {
  const { data, error } = await supabase.from('invites').select('email, full_name, role, coach_email').order('full_name')
  if (error) throw new Error(error.message)
  return (data ?? []) as Invite[]
}

export async function addInvite(me: Profile, inv: Invite) {
  check(
    await supabase.from('invites').upsert({
      ...inv,
      email: inv.email.trim().toLowerCase(),
      coach_email: inv.coach_email ? inv.coach_email.trim().toLowerCase() : null,
      brokerage_id: me.brokerage_id,
    }),
  )
}

/** Email an invited person their sign-in code and link. Doesn't touch the sender's own sign-in. */
export async function sendInviteEmail(email: string) {
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: window.location.origin } })
  if (error) throw new Error(error.message.toLowerCase().includes('rate') ? 'Too many emails just went out. Wait a minute and try again.' : error.message)
}

export async function removeInvite(email: string) {
  check(await supabase.from('invites').delete().eq('email', email))
}

export async function setCoach(agentId: string, coachId: string | null) {
  check(await supabase.from('profiles').update({ coach_id: coachId }).eq('id', agentId))
}

export async function setRole(agentId: string, role: 'agent' | 'coach' | 'broker') {
  check(await supabase.from('profiles').update({ role }).eq('id', agentId))
}

/** Drawing entries: one per individual touch logged this month, plus one per extra (social post, giveaway, newsletter, etc.). */
export async function loadDrawingEntries(month: string) {
  const [{ data, error }, extras] = await Promise.all([
    supabase.from('drawing_entries').select('agent_id, entries').eq('month', month),
    fetchAll<Tally>((a, b) => supabase.from('tallies').select('agent_id, month, kind, count').eq('month', month).range(a, b)),
  ])
  if (error) throw new Error(error.message)
  const by = new Map<string, number>()
  for (const r of (data ?? []) as { agent_id: string; entries: number }[]) by.set(r.agent_id, (by.get(r.agent_id) ?? 0) + Number(r.entries))
  // Weekly rows are a second view of the same posts already counted in the month, so they don't add entries.
  for (const t of extras) if (!t.kind.endsWith('@w')) by.set(t.agent_id, (by.get(t.agent_id) ?? 0) + t.count)
  return [...by].map(([agent_id, entries]) => ({ agent_id, entries }))
}

/** Who the broker has left out of the drawing. Empty until the drawing SQL (0008) is run. */
export async function loadDrawingOut(brokerageId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('profiles').select('id, in_drawing').eq('brokerage_id', brokerageId).eq('in_drawing', false)
  if (error) return new Set()
  return new Set((data ?? []).map((r) => r.id as string))
}

export async function setInDrawing(agentId: string, on: boolean) {
  const { error } = await supabase.from('profiles').update({ in_drawing: on }).eq('id', agentId)
  if (error) throw new Error(/in_drawing/.test(error.message) ? 'Run the drawing SQL (0008) in Supabase first.' : error.message)
}

export interface Drawing {
  id: string
  month: string
  prize_dollars: number
  winner_id: string | null
  winner_entries: number | null
  total_entries: number | null
}

export async function loadDrawings(month: string) {
  const { data, error } = await supabase.from('drawings').select('id, month, prize_dollars, winner_id, winner_entries, total_entries').eq('month', month).order('created_at')
  if (error) throw new Error(error.message)
  return (data ?? []) as Drawing[]
}

export async function saveDrawing(me: Profile, d: Omit<Drawing, 'id'>) {
  check(await supabase.from('drawings').insert({ ...d, brokerage_id: me.brokerage_id, created_by: me.id }))
}

export async function clearDrawings(month: string) {
  check(await supabase.from('drawings').delete().eq('month', month))
}

// ---------- Hosted entry page ----------
export type EntryPageInfo = { agent_id: string; token: string; label: string }
const entryErr = (m: string) => (/entry_page|entry_submissions|via|closed/.test(m) ? 'The entry page needs the 0022 SQL run in Supabase first.' : m)
/** The agent's entry page (made the first time it's opened). Brokers can open any agent's in their brokerage. */
export async function entryPageFor(agentId: string): Promise<EntryPageInfo> {
  needOnline()
  const { data, error } = await supabase.rpc('entry_page_for', { p_agent: agentId })
  if (error) throw new Error(entryErr(error.message))
  const r = (Array.isArray(data) ? data[0] : data) as EntryPageInfo
  return { agent_id: r.agent_id, token: r.token, label: r.label }
}
/** A new label. The server closes the open batch, so the next entry starts a new one. */
export async function saveEntryLabel(agentId: string, label: string) {
  needOnline()
  const { error } = await supabase.from('entry_pages').update({ label: label.trim() }).eq('agent_id', agentId)
  if (error) throw new Error(entryErr(error.message))
}
/** A new link for my page. The old one stops working right away. */
export async function regenerateEntryLink(): Promise<EntryPageInfo> {
  needOnline()
  const { data, error } = await supabase.rpc('entry_page_regenerate')
  if (error) throw new Error(entryErr(error.message))
  const r = (Array.isArray(data) ? data[0] : data) as EntryPageInfo
  return { agent_id: r.agent_id, token: r.token, label: r.label }
}
/** The batches entries from the page went into (newest first), so the screen can count what's waiting from them. */
export async function entryBatches(agentId: string) {
  const { data, error } = await supabase.from('imports').select('id, source_label').eq('agent_id', agentId).eq('via', 'entry_page').order('created_at', { ascending: false })
  if (error) throw new Error(entryErr(error.message))
  return (data ?? []) as { id: string; source_label: string }[]
}

// ---------- Today's list, shared with the morning nudge ----------
/**
 * Saves the order of today's list (the people still waiting, and the current set) so the morning nudge can name
 * people from it. Best effort: offline or before the 0023 SQL is run, it quietly does nothing.
 */
export async function shareTodayQueue(me: Profile, day: string, ids: string[], queue: string[]) {
  if (!isOnline()) return
  await supabase.from('today_queues').upsert({ agent_id: me.id, day, ids, queue, updated_at: new Date().toISOString() })
}

// ---------- Leads: everyone you run into, kept apart from your Top 100 ----------
const leadErr = (m: string) => (/sphere|contacts_sphere_check/.test(m) ? 'Leads need the 0024 SQL run in Supabase first.' : m)
export type LeadInput = Pick<Contact, 'first_name' | 'last_name' | 'phone' | 'email' | 'source' | 'notes'>
/** Add or change a lead. Leads never come up on Today and never count toward rocks. Returns the lead's id. */
export async function saveLead(me: Profile, input: LeadInput, id?: string): Promise<string> {
  needOnline()
  const newId = id ?? uuid()
  const r = id
    ? await supabase.from('contacts').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).eq('sphere', 'lead')
    : await supabase.from('contacts').insert({ id: newId, agent_id: me.id, brokerage_id: me.brokerage_id, sphere: 'lead', tier: 'U', added_on: ymd(today()), prior_touches: 0, last_touch_on: null, skip_until: null, ...input })
  if (r.error) throw new Error(leadErr(r.error.message))
  return newId
}
/** A lead joins My Sphere (Top 100) as "Needs a tag", so Today can pick them up. */
export async function moveLeadToSphere(c: Contact) {
  needOnline()
  const r = await supabase.from('contacts').update({ sphere: 'client', tier: 'U', updated_at: new Date().toISOString() }).eq('id', c.id).eq('sphere', 'lead')
  if (r.error) throw new Error(leadErr(r.error.message))
}

// ---------- Brokerage Hub (Office) ----------
const officeErr = (m: string) => (/announcements|can_post_office/.test(m) ? 'The Office needs the 0024 SQL run in Supabase first.' : m)
export type Announcement = { id: string; brokerage_id: string; author_id: string; body: string; created_at: string }
/** Broker and coaches always post; anyone else only when the broker turns it on in Team. Same rule as the database. */
export const canPostOffice = (me: Profile, b: Brokerage | null) => me.role === 'broker' || me.role === 'coach' || !!b?.settings?.office_posters?.includes(me.id)
export async function loadAnnouncements(brokerageId: string): Promise<Announcement[]> {
  const { data, error } = await supabase.from('announcements').select('id, brokerage_id, author_id, body, created_at').eq('brokerage_id', brokerageId).order('created_at', { ascending: false }).limit(100)
  if (error) throw new Error(officeErr(error.message))
  return (data ?? []) as Announcement[]
}
/** Posts it, then asks the server to push it to everyone else's phone (once). */
export async function postAnnouncement(me: Profile, body: string) {
  needOnline()
  const row = { id: uuid(), brokerage_id: me.brokerage_id, author_id: me.id, body: body.trim() }
  const { error } = await supabase.from('announcements').insert(row)
  if (error) throw new Error(officeErr(error.message))
  const token = (await supabase.auth.getSession()).data.session?.access_token
  const r = await fetch('/api/announce', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ id: row.id }) }).catch(() => null)
  const j = r ? ((await r.json().catch(() => ({}))) as { sent?: number }) : {}
  return { id: row.id, sent: j.sent ?? null }
}
export async function deleteAnnouncement(id: string) {
  needOnline()
  const { error } = await supabase.from('announcements').delete().eq('id', id)
  if (error) throw new Error(officeErr(error.message))
}
/** `skipped` (Dec 11, 2026): how many admin calendar events the last sync left out as not office events. Sent to the broker only. */
export type OfficeEventsResult = { configured: boolean; events: import('./office').OfficeEvent[]; fetched_at?: string; error?: string; setup?: string; stale?: string; skipped?: number }
export async function loadOfficeEvents(refresh = false): Promise<OfficeEventsResult> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  const r = await fetch(`/api/office-events${refresh ? '?refresh=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } })
  if (r.status === 401) throw new Error('Sign in again to see the office calendar.')
  return (await r.json()) as OfficeEventsResult
}
