import { useMemo, useState, type FormEvent } from 'react'
import * as api from '../lib/data'
import { fmt, parse, today, ymd } from '../lib/dates'
import { KIND_LABEL, fullName, telOf, type Contact, type Profile, type Touch, type TouchKind } from '../lib/model'
import { Sheet, useToast } from '../ui'
import { IBell, IPhone, IPlus, ISearch, IText } from '../icons'
import { FollowUpSheet } from './agent'

/*
  Leads (Dec 3, 2026): every contact an agent runs into, even cold leads, in an interface of its own so it never
  distracts from the Top 100. Nothing here touches Today, rocks or counts. A lead reaches Today only when the
  agent moves them to My Sphere.
*/

const LOG_KINDS: TouchKind[] = ['call', 'text', 'email', 'facetoface']

export function LeadsWorkspace({ me }: { me: Profile }) {
  const ids = useMemo(() => [me.id], [me.id])
  const { leads, error, reload } = api.useAgentData(ids)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Contact | null>(null)
  const [editing, setEditing] = useState<Contact | 'new' | null>(null)
  const list = useMemo(() => {
    const all = [...(leads?.contacts ?? [])].sort((a, b) => (b.added_on ?? '').localeCompare(a.added_on ?? '') || fullName(a).localeCompare(fullName(b)))
    const s = q.trim().toLowerCase()
    return s ? all.filter((c) => [fullName(c), c.phone, c.email, c.source].some((x) => x?.toLowerCase().includes(s))) : all
  }, [leads, q])
  const lastOf = (c: Contact) => (leads?.touches ?? []).filter((t) => t.contact_id === c.id).sort((a, b) => a.occurred_on.localeCompare(b.occurred_on)).at(-1)

  if (error) return <div className="warn" style={{ marginTop: 16 }}>{error}</div>
  if (!leads) return <p className="muted" style={{ marginTop: 24 }}>Loading…</p>
  const live = open ? leads.contacts.find((c) => c.id === open.id) ?? null : null
  return (
    <div className="leads">
      <div className="leads-head">
        <div>
          <h2>Leads</h2>
          <p className="note">Everyone you run into. They stay here, off Today, until you move them to your Top 100.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing('new')}><IPlus size={18} /> Add a lead</button>
      </div>
      <label className="search">
        <ISearch size={18} />
        <input type="search" placeholder={`Search ${leads.contacts.length} ${leads.contacts.length === 1 ? 'lead' : 'leads'}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
      </label>
      {list.length === 0 ? (
        <div className="card" style={{ marginTop: 12 }}>
          <p className="note">{leads.contacts.length ? 'No leads match that.' : 'No leads yet. Add the people you meet at open houses, events, or anywhere else.'}</p>
        </div>
      ) : (
        <div className="lead-list">
          {list.map((c) => {
            const t = lastOf(c)
            return (
              <button key={c.id} className="card lead-row" onClick={() => setOpen(c)}>
                <span className="lead-main">
                  <b>{fullName(c)}</b>
                  <small>{[c.source, t ? `Last: ${KIND_LABEL[t.kind].toLowerCase()}, ${fmt(t.occurred_on)}` : 'No touch yet'].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            )
          })}
        </div>
      )}
      {live && <LeadSheet me={me} c={live} touches={(leads.touches ?? []).filter((t) => t.contact_id === live.id)} reload={reload} onEdit={() => setEditing(live)} onClose={() => setOpen(null)} />}
      {editing && <LeadEdit me={me} c={editing === 'new' ? null : editing} reload={reload} onClose={() => setEditing(null)} />}
    </div>
  )
}

function LeadSheet({ me, c, touches, reload, onEdit, onClose }: { me: Profile; c: Contact; touches: Touch[]; reload: () => Promise<void>; onEdit: () => void; onClose: () => void }) {
  const toast = useToast()
  const [confirm, setConfirm] = useState<'delete' | 'move' | null>(null)
  const [busy, setBusy] = useState(false)
  const [fu, setFu] = useState(false)
  const name = c.first_name || fullName(c)
  const history = [...touches].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  const log = async (k: TouchKind) => {
    try {
      await api.logTouch(me, c.id, k)
      // Same as the sphere: reaching out on or after the follow-up day finishes the follow-up.
      const done = !!c.follow_up_on && c.follow_up_on <= ymd(today())
      if (done) await api.clearFollowUp(c)
      await reload()
      toast(`${KIND_LABEL[k]} recorded for ${name}.${done ? ' Follow-up done.' : ''} Leads don't count toward your rocks.`)
    }
    catch (e) { toast((e as Error).message) }
  }
  const run = async (f: () => Promise<void>, done: string) => {
    setBusy(true)
    try { await f(); await reload(); toast(done); onClose() } catch (e) { toast((e as Error).message) }
    setBusy(false)
  }
  return (
    <Sheet label={`Lead: ${fullName(c)}`} onClose={onClose}>
      <h3 style={{ fontSize: 22 }}>{fullName(c)}</h3>
      <p className="note">Lead{c.source ? ` · ${c.source}` : ''}{c.added_on ? ` · added ${fmt(c.added_on)}` : ''}</p>
      {(c.phone || c.email) && <p className="note">{[c.phone, c.email].filter(Boolean).join(' · ')}</p>}
      {c.phone && (
        <div className="pcall" style={{ marginTop: 12 }}>
          <a className="go k-call" href={`tel:${telOf(c.phone)}`}><IPhone size={20} /> Call</a>
          <a className="go k-text" href={`sms:${telOf(c.phone)}`}><IText size={20} /> Text</a>
        </div>
      )}
      {c.notes && <p style={{ marginTop: 12, whiteSpace: 'pre-wrap' }}>{c.notes}</p>}
      <div className="qlabel">Record a touch:</div>
      <div className="qlog" role="group" aria-label="Record a touch">
        {LOG_KINDS.map((k) => <button key={k} className="btn" onClick={() => log(k)}>{KIND_LABEL[k]}</button>)}
      </div>
      {c.follow_up_on ? (
        <div className="furow">
          <span className="fubadge" style={{ margin: 0 }}><IBell size={14} /> Follow up {parse(c.follow_up_on) <= today() ? 'today' : fmt(c.follow_up_on)}</span>
          {c.follow_up_note && <p>{c.follow_up_note}</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => setFu(true)}>Change</button>
            <button className="btn ghost" style={{ flex: 1 }} onClick={async () => { try { await api.setFollowUp(c, null, null); await reload(); toast('Follow-up cleared.') } catch (e) { toast((e as Error).message) } }}>Clear</button>
          </div>
        </div>
      ) : (
        <button className="btn block fuset" onClick={() => setFu(true)}><IBell size={18} /> Set a follow-up</button>
      )}
      <div className="grp" style={{ marginTop: 18 }}>History <span className="note" style={{ fontWeight: 400 }}>{history.length} {history.length === 1 ? 'touch' : 'touches'}</span></div>
      {history.length === 0 ? <p className="note">Nothing logged yet.</p> : (
        <div className="hist">
          {history.map((t) => (
            <div key={t.id} className="hrow">
              <span style={{ flex: 1, minWidth: 0 }}><b>{KIND_LABEL[t.kind]}</b>{t.note ? <small className="clip">{t.note}</small> : null}</span>
              <span className="note" style={{ whiteSpace: 'nowrap' }}>{fmt(t.occurred_on)}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <button className="btn primary" style={{ flex: 1 }} onClick={onEdit}>Edit details</button>
        <button className="btn" style={{ flex: 1 }} onClick={onClose}>Close</button>
      </div>
      <button className="btn ghost block" style={{ marginTop: 6 }} onClick={() => setConfirm('move')}>Move to My Sphere</button>
      <button className="btn ghost block" style={{ marginTop: 2 }} onClick={() => setConfirm('delete')}>Delete lead</button>
      {fu && <FollowUpSheet reload={reload} c={c} lead onClose={() => setFu(false)} />}
      {confirm === 'move' && (
        <Sheet label="Move to My Sphere" onClose={() => setConfirm(null)}>
          <h3>Move {name} to your Top 100?</h3>
          <p className="note">They'll leave Leads and join My Sphere as "Needs a tag", where Today can bring them up. Their history comes along.</p>
          <button className="btn primary lg block" style={{ marginTop: 12 }} disabled={busy} onClick={() => run(() => api.moveLeadToSphere(c), `${name} moved to My Sphere.`)}>Move to My Sphere</button>
          <button className="btn ghost block" style={{ marginTop: 6 }} onClick={() => setConfirm(null)}>Cancel</button>
        </Sheet>
      )}
      {confirm === 'delete' && (
        <Sheet label="Delete lead" onClose={() => setConfirm(null)}>
          <h3>Delete {fullName(c)}?</h3>
          <p className="note">This is permanent. It can't be undone.</p>
          <button className="btn danger lg block" style={{ marginTop: 12 }} disabled={busy} onClick={() => run(() => api.deleteContacts([c.id]), `${name} deleted.`)}>Delete</button>
          <button className="btn ghost block" style={{ marginTop: 6 }} onClick={() => setConfirm(null)}>Cancel</button>
        </Sheet>
      )}
    </Sheet>
  )
}

function LeadEdit({ me, c, reload, onClose }: { me: Profile; c: Contact | null; reload: () => Promise<void>; onClose: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ first_name: c?.first_name ?? '', last_name: c?.last_name ?? '', phone: c?.phone ?? '', email: c?.email ?? '', source: c?.source ?? '', notes: c?.notes ?? '', follow_up_on: c?.follow_up_on ?? '' })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.first_name.trim()) { toast('Add a first name.'); return }
    setBusy(true)
    try {
      const blank = (v: string) => v.trim() || null
      await api.saveLead(me, { first_name: f.first_name.trim(), last_name: f.last_name.trim(), phone: blank(f.phone), email: blank(f.email), source: blank(f.source), notes: blank(f.notes),
        // The date only; a note written with Set a follow-up stays, unless the date is cleared.
        ...(f.follow_up_on ? { follow_up_on: f.follow_up_on } : { follow_up_on: null, follow_up_note: null }) }, c?.id)
      await reload(); toast(c ? 'Saved.' : `${f.first_name.trim()} added to Leads.`); onClose()
    } catch (err) { toast((err as Error).message) }
    setBusy(false)
  }
  return (
    <Sheet label={c ? 'Edit lead' : 'Add a lead'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <h3>{c ? 'Edit lead' : 'Add a lead'}</h3>
        <label className="field"><span>First name</span><input value={f.first_name} onChange={set('first_name')} autoComplete="given-name" /></label>
        <label className="field"><span>Last name</span><input value={f.last_name} onChange={set('last_name')} autoComplete="family-name" /></label>
        <label className="field"><span>Phone</span><input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <label className="field"><span>Email</span><input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label className="field"><span>Where you met</span><input value={f.source} onChange={set('source')} placeholder="Open house, church, the gym…" /></label>
        <label className="field"><span>Notes</span><textarea value={f.notes} onChange={set('notes')} /></label>
        <label className="field"><span>Follow up on (optional)</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="date" style={{ flex: 1 }} value={f.follow_up_on} onChange={set('follow_up_on')} aria-label="Follow up on" />
            {f.follow_up_on && <button type="button" className="btn ghost" onClick={() => setF((x) => ({ ...x, follow_up_on: '' }))}>Clear</button>}
          </span>
        </label>
        <button className="btn primary lg block" disabled={busy}>{busy ? 'Saving…' : c ? 'Save' : 'Add lead'}</button>
        <button type="button" className="btn ghost block" onClick={onClose}>Cancel</button>
      </form>
    </Sheet>
  )
}
