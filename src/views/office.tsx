import { useCallback, useEffect, useMemo, useState } from 'react'
import * as api from '../lib/data'
import type { Brokerage, Profile } from '../lib/model'
import type { OfficeEvent } from '../lib/office'
import { Sheet, store, useToast } from '../ui'
import { IVideo } from '../icons'

/*
  The Brokerage Hub (Dec 3, 2026): office announcements (one-way: the office posts, agents read) and the office
  calendar (from the admin Google Calendar, with topic, presenter and links from the office's schedule sheets).
*/

const seenKey = (me: Profile) => `rs-office-seen-${me.id}`
/** Announcements newer than the last time this person opened Office (for the tab's bubble). */
export async function unreadOffice(me: Profile) {
  const seen = store.get<string>(seenKey(me), '')
  const list = await api.loadAnnouncements(me.brokerage_id).catch(() => [])
  return list.filter((a) => a.author_id !== me.id && a.created_at > seen).length
}

export function OfficeWorkspace({ me, brokerage, team, onSeen }: { me: Profile; brokerage: Brokerage | null; team: Profile[]; onSeen?: () => void }) {
  const [view, setView] = useState<'news' | 'cal'>(() => store.get<'news' | 'cal'>('rs-office-view', 'news'))
  const pick = (v: 'news' | 'cal') => { setView(v); store.set('rs-office-view', v) }
  return (
    <div className="office">
      <h2>{brokerage?.name ?? 'Office'}</h2>
      <div className="seg" role="group" aria-label="Office">
        <button aria-pressed={view === 'news'} onClick={() => pick('news')}>Announcements</button>
        <button aria-pressed={view === 'cal'} onClick={() => pick('cal')}>Calendar</button>
      </div>
      {view === 'news' ? <Announcements me={me} brokerage={brokerage} team={team} onSeen={onSeen} /> : <OfficeCalendar />}
    </div>
  )
}

/** Links in an announcement become tappable; everything else is plain text. */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g)
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={p.replace(/[.,;]+$/, '')} target="_blank" rel="noreferrer">{p}</a> : <span key={i}>{p}</span>))}</>
}

const when = (iso: string) => {
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function Announcements({ me, brokerage, team, onSeen }: { me: Profile; brokerage: Brokerage | null; team: Profile[]; onSeen?: () => void }) {
  const toast = useToast()
  const [list, setList] = useState<api.Announcement[] | null>(null)
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState<api.Announcement | null>(null)
  const can = api.canPostOffice(me, brokerage)
  const names = useMemo(() => new Map(team.map((p) => [p.id, p.full_name || p.email])), [team])
  const load = useCallback(() => api.loadAnnouncements(me.brokerage_id).then((l) => { setList(l); setErr('') }, (e) => setErr((e as Error).message)), [me.brokerage_id])
  useEffect(() => { load() }, [load])
  // Opening Office marks everything here as read.
  useEffect(() => { if (list) { store.set(seenKey(me), new Date().toISOString()); onSeen?.() } }, [list, me, onSeen])

  async function post() {
    if (!draft.trim()) return
    setBusy(true)
    try {
      const r = await api.postAnnouncement(me, draft)
      setDraft(''); await load()
      toast(r.sent === null ? 'Posted. The phone alerts didn’t go out, so let people know.' : `Posted and sent to ${r.sent} ${r.sent === 1 ? 'phone' : 'phones'}.`)
    } catch (e) { toast((e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {can && (
        <div className="card stack">
          <label className="field"><span>Post to the office</span>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} placeholder="What does everyone need to know?" />
          </label>
          <p className="note">Everyone in {brokerage?.name ?? 'the office'} gets it on their phone. Agents can read it, not reply.</p>
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy || !draft.trim()} onClick={post}>{busy ? 'Posting…' : 'Post'}</button>
        </div>
      )}
      {err && <div className="warn">{err}</div>}
      {!list && !err && <p className="muted">Loading…</p>}
      {list && list.length === 0 && <div className="card"><p className="note">No announcements yet.</p></div>}
      {list?.map((a) => (
        <article key={a.id} className="card ann">
          <div className="ann-head">
            <b>{names.get(a.author_id) ?? 'The office'}</b>
            <span className="note">{when(a.created_at)}</span>
          </div>
          <p className="ann-body"><Linked text={a.body} /></p>
          {(a.author_id === me.id || me.role === 'broker') && <button className="link" onClick={() => setDel(a)}>Take down</button>}
        </article>
      ))}
      {del && (
        <Sheet label="Take down announcement" onClose={() => setDel(null)}>
          <h3>Take this announcement down?</h3>
          <p className="note">It disappears for everyone. This is permanent. It can't be undone.</p>
          <button className="btn danger lg block" style={{ marginTop: 12 }} onClick={async () => { try { await api.deleteAnnouncement(del.id); setDel(null); await load(); toast('Taken down.') } catch (e) { toast((e as Error).message) } }}>Take down</button>
          <button className="btn ghost block" style={{ marginTop: 6 }} onClick={() => setDel(null)}>Cancel</button>
        </Sheet>
      )}
    </div>
  )
}

const MEETING_NAME = { zoom: 'Zoom', meet: 'Google Meet', teams: 'Teams' } as const
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
const timeOf = (e: OfficeEvent) => (e.allDay ? 'All day' : new Date(e.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }))

function OfficeCalendar() {
  const [r, setR] = useState<api.OfficeEventsResult | null>(null)
  const [err, setErr] = useState('')
  const load = useCallback((refresh = false) => api.loadOfficeEvents(refresh).then((x) => { setR(x); setErr(x.error ?? '') }, (e) => setErr((e as Error).message)), [])
  useEffect(() => { load() }, [load])
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
  const upcoming = (r?.events ?? []).filter((e) => e.day >= today)
  const days = [...new Set(upcoming.map((e) => e.day))]
  return (
    <div className="stack" style={{ marginTop: 12 }}>
      {err && <div className="warn">{err}</div>}
      {r && !r.configured && <div className="card"><p className="note">{r.setup ?? 'The office calendar isn’t connected yet.'}</p></div>}
      {!r && !err && <p className="muted">Loading the office calendar…</p>}
      {r?.configured && !upcoming.length && <div className="card"><p className="note">Nothing on the office calendar in the next two months.</p></div>}
      {days.map((d) => (
        <section key={d}>
          <div className="grp">{d === today ? 'Today' : dayLabel(d)}</div>
          {upcoming.filter((e) => e.day === d).map((e) => (
            <article key={e.id} className="card oev">
              <div className="oev-time">{timeOf(e)}</div>
              <div className="oev-main">
                <b>{e.title}</b>
                {e.topic && <p className="oev-topic">{e.topic}</p>}
                {e.presenter && <p className="note">With {e.presenter}</p>}
                {e.location && <p className="note">{e.location}</p>}
                {e.meeting && (
                  <a className="btn primary oev-join" href={e.meeting.url} target="_blank" rel="noreferrer"><IVideo size={18} /> Join on {MEETING_NAME[e.meeting.kind]}</a>
                )}
                {e.links.length > 0 && (
                  <div className="oev-links">{e.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}</div>
                )}
              </div>
            </article>
          ))}
        </section>
      ))}
      {r?.fetched_at && <p className="note" style={{ textAlign: 'center' }}>Updated {when(r.fetched_at)}{r.stale ? ' (Google didn’t answer, so this is the last copy)' : ''} · <button className="link" onClick={() => load(true)}>Refresh</button></p>}
      {/* Broker only (the server sends it to no one else): the count of admin events left out. Never which ones. */}
      {typeof r?.skipped === 'number' && r.skipped > 0 && <p className="note officeskip" style={{ textAlign: 'center', marginTop: -6 }}>Office calendar synced. {r.skipped === 1 ? '1 admin event was not an office event and was left out.' : `${r.skipped} admin events were not office events and were left out.`}</p>}
    </div>
  )
}
