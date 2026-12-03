import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import * as api from '../lib/data'
import { monthStart, monthName, today, ymd } from '../lib/dates'
import type { Brokerage, Profile } from '../lib/model'
import { HeatStack, useToast } from '../ui'
import { agentSummary } from './agent'

const nameOf = (p: Profile) => p.full_name || p.email

// ======================================================================
// My agents (coach) / All agents (broker)
// ======================================================================
export function AgentsOverview({ me, team, brokerage, onOpen, onCheer }: { me: Profile; team: Profile[]; brokerage: Brokerage | null; onOpen: (p: Profile) => void; onCheer?: (p: Profile) => void }) {
  const isBroker = me.role === 'broker'
  const [coachFilter, setCoachFilter] = useState('')
  // This month, or last month (awards happen the month after).
  const [monthOff, setMonthOff] = useState(0)
  const mLabel = new Date(today().getFullYear(), today().getMonth() + monthOff, 1, 12).toLocaleDateString('en-US', { month: 'long' })
  const coaches = team.filter((p) => p.role === 'coach' || p.role === 'broker')
  const visible = team.filter((p) => (isBroker ? true : p.coach_id === me.id)).filter((p) => !coachFilter || p.coach_id === coachFilter)
  const ids = useMemo(() => visible.map((p) => p.id), [visible.map((p) => p.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data, error } = api.useAgentData(ids)
  const goal = brokerage?.settings?.touch_goal ?? 36
  const monthly = (brokerage?.settings?.monthly_goals?.call ?? 21) + (brokerage?.settings?.monthly_goals?.text ?? 21) + (brokerage?.settings?.monthly_goals?.card ?? 7)

  return (
    <section>
      <h2>{isBroker ? 'All agents' : 'My agents'}</h2>
      <p className="sub">{isBroker ? 'Everyone across every coach.' : 'The agents you coach.'} A flag means it's time for a check-in.</p>
      <div className="seg4 x2" role="group" aria-label="Which month" style={{ margin: '4px 0 10px' }}>
        <button type="button" aria-pressed={monthOff === 0} onClick={() => setMonthOff(0)}>This month</button>
        <button type="button" aria-pressed={monthOff === -1} onClick={() => setMonthOff(-1)}>Last month</button>
      </div>
      {isBroker && (
        <div className="toolbar">
          <select aria-label="Filter by coach" value={coachFilter} onChange={(e) => setCoachFilter(e.target.value)}>
            <option value="">All coaches</option>
            {coaches.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
          </select>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!data ? (
        <p className="muted">Loading…</p>
      ) : visible.length === 0 ? (
        <div className="card empty">{isBroker ? 'No agents have signed in yet. Add invites on the Team tab.' : 'No agents are assigned to you yet.'}</div>
      ) : (
        <div className="agentcards">
          {(() => {
            // Last month: most active first, so it's easy to celebrate the leaders.
            const rows = visible.map((p) => ({ p, s: agentSummary(data, p.id, goal, p.tier_days, monthOff) }))
            return monthOff === 0 ? rows : [...rows].sort((a, b) => b.s.monthTouches - a.s.monthTouches)
          })().map(({ p, s }, rank) => {
            const pct = Math.round((s.monthTouches / monthly) * 100)
            const cls = pct >= 75 ? 'ok' : pct >= 45 ? 'mid' : 'low'
            const coach = team.find((c) => c.id === p.coach_id)
            const flag =
              s.lastLogDays === null ? { t: 'No touches logged yet.', c: 'var(--muted)' }
              : s.lastLogDays >= 14 ? { t: `No logs in ${s.lastLogDays} days. Reach out this week.`, c: 'var(--urgent)' }
              : s.heat[2] >= 50 && s.contacts > 0 ? { t: `${s.heat[2]}% of their database is urgent.`, c: 'var(--ink)' }
              : { t: 'On rhythm.', c: 'var(--muted)' }
            return (
              <div key={p.id} className="ac">
                <div className="top"><b>{monthOff !== 0 && s.monthTouches > 0 && rank < 3 ? ['🥇 ', '🥈 ', '🥉 '][rank] : ''}{nameOf(p)}</b><span className={`pill ${monthOff === 0 ? cls : 'ok'}`}>{monthOff === 0 ? `${pct}% of month` : `${s.monthTouches} touches in ${mLabel}`}</span></div>
                <div className="note">Coach: {coach ? nameOf(coach) : 'None'} · Last log {s.lastLogDays === null ? 'never' : s.lastLogDays === 0 ? 'today' : s.lastLogDays === 1 ? 'yesterday' : `${s.lastLogDays} days ago`}</div>
                <div className="nums">
                  <span>Calls <b>{s.calls}</b></span><span>Texts <b>{s.texts}</b></span><span>Cards <b>{s.cards}</b></span>
                  {s.popbys > 0 && <span>Pop-bys <b>{s.popbys}</b></span>}{s.faces > 0 && <span>Face to face <b>{s.faces}</b></span>}
                  {monthOff === 0 ? <span>Database <b>{s.contacts}</b></span> : <span>Total <b>{s.monthTouches}</b></span>}
                </div>
                {s.contacts > 0 && <HeatStack parts={s.heat} />}
                <span className="note" style={{ color: flag.c }}>{flag.t}</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn" onClick={() => onOpen(p)}>Open tracker</button>
                  {onCheer && p.id !== me.id && <button className="btn gold" onClick={() => onCheer(p)}>👏 Encourage</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// ======================================================================
// Team admin (broker): invites, roles, coaches
// ======================================================================
export function TeamAdmin({ me, team, brokerage, onChange }: { me: Profile; team: Profile[]; brokerage: Brokerage | null; onChange: () => void }) {
  const toast = useToast()
  const [invites, setInvites] = useState<api.Invite[]>([])
  const [f, setF] = useState<api.Invite>({ email: '', full_name: '', role: 'agent', coach_email: '' })
  const [emailNow, setEmailNow] = useState(true)
  const [sending, setSending] = useState<string | null>(null)
  const [sent, setSent] = useState<Set<string>>(new Set())
  const loadInv = useCallback(() => api.loadInvites().then(setInvites).catch((e) => toast(e.message)), [toast])
  useEffect(() => { loadInv() }, [loadInv])
  const coaches = team.filter((p) => p.role !== 'agent')
  const signedIn = new Set(team.map((p) => p.email))
  const pending = invites.filter((i) => !signedIn.has(i.email))

  async function add(e: FormEvent) {
    e.preventDefault()
    try {
      await api.addInvite(me, { ...f, coach_email: f.coach_email || null, full_name: f.full_name || null })
      if (emailNow) {
        try {
          await api.sendInviteEmail(f.email)
          setSent((x) => new Set(x).add(f.email.trim().toLowerCase()))
          toast(`${f.full_name || f.email} is invited and their email is on the way.`)
        } catch (err) {
          toast(`Invited, but the email didn't send: ${(err as Error).message}`)
        }
      } else toast(`${f.full_name || f.email} can now sign in.`)
      setF({ email: '', full_name: '', role: 'agent', coach_email: f.coach_email })
      loadInv()
    } catch (err) {
      toast(`Couldn't add: ${(err as Error).message}`)
    }
  }
  async function email(list: api.Invite[]) {
    let ok = 0
    for (const i of list) {
      setSending(i.email)
      try {
        await api.sendInviteEmail(i.email)
        ok++
        setSent((x) => new Set(x).add(i.email))
      } catch (err) {
        toast(`Couldn't email ${i.full_name || i.email}: ${(err as Error).message}`)
        break
      }
      if (list.length > 1) await new Promise((r) => setTimeout(r, 1500))
    }
    setSending(null)
    if (ok) toast(ok === 1 ? `Invite emailed to ${list[0].full_name || list[0].email}.` : `Invites emailed to ${ok} people.`)
  }
  async function act(fn: () => Promise<void>, msg: string) {
    try {
      await fn()
      toast(msg)
      onChange()
      loadInv()
    } catch (err) {
      toast(`Couldn't save: ${(err as Error).message}`)
    }
  }
  return (
    <section>
      <h2>Team</h2>
      <p className="sub">Invite people, set who coaches whom, and change roles. Only invited emails can sign in.</p>

      <div className="grp">Invite someone</div>
      <form className="card" onSubmit={add} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', alignItems: 'end' }}>
        <label className="field"><span>Name</span><input value={f.full_name ?? ''} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></label>
        <label className="field"><span>Email</span><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label className="field"><span>Role</span>
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as api.Invite['role'] })}>
            <option value="agent">Agent</option><option value="coach">Coach</option><option value="broker">Broker</option>
          </select>
        </label>
        <label className="field"><span>Coach</span>
          <select value={f.coach_email ?? ''} onChange={(e) => setF({ ...f, coach_email: e.target.value })}>
            <option value="">None</option>
            {coaches.map((c) => <option key={c.id} value={c.email}>{nameOf(c)}</option>)}
            {invites.filter((i) => i.role !== 'agent' && !signedIn.has(i.email)).map((i) => <option key={i.email} value={i.email}>{i.full_name || i.email} (not signed in yet)</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 15 }}>
          <input type="checkbox" style={{ width: 20, height: 20 }} checked={emailNow} onChange={(e) => setEmailNow(e.target.checked)} /> Email them now
        </label>
        <button className="btn primary lg">Add invite</button>
      </form>

      <div className="grp">Signed in ({team.length})</div>
      <div className="tblwrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Coach</th><th>Agents view</th><th>Posts to Office</th></tr></thead>
          <tbody>
            {team.map((p) => (
              <tr key={p.id}>
                <td>{nameOf(p)}</td>
                <td>{p.email}</td>
                <td>
                  <select aria-label={`Role for ${nameOf(p)}`} value={p.role} disabled={p.id === me.id} onChange={(e) => act(() => api.setRole(p.id, e.target.value as Profile['role']), 'Role updated.')}>
                    <option value="agent">Agent</option><option value="coach">Coach</option><option value="broker">Broker</option>
                  </select>
                </td>
                <td>
                  <select aria-label={`Coach for ${nameOf(p)}`} value={p.coach_id ?? ''} onChange={(e) => act(() => api.setCoach(p.id, e.target.value || null), 'Coach updated.')}>
                    <option value="">None</option>
                    {coaches.filter((c) => c.id !== p.id).map((c) => <option key={c.id} value={c.id}>{nameOf(c)}</option>)}
                  </select>
                </td>
                <td>
                  {/* Recruiting and retention: always on for brokers, and for anyone the broker turns it on for (like a recruiter). */}
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                    <input type="checkbox" style={{ width: 20, height: 20 }} disabled={p.role === 'broker' || !brokerage}
                      checked={p.role === 'broker' || !!brokerage?.settings?.recruiters?.includes(p.id)}
                      onChange={(e) => {
                        const cur = brokerage?.settings?.recruiters ?? []
                        const next = e.target.checked ? [...new Set([...cur, p.id])] : cur.filter((x) => x !== p.id)
                        if (brokerage) act(() => api.saveBrokerageSettings(brokerage, { recruiters: next }), e.target.checked ? `${nameOf(p)} can use the Agents view.` : `Agents view turned off for ${nameOf(p)}.`)
                      }} />
                    {p.role === 'broker' ? 'Always' : 'On'}
                  </label>
                </td>
                <td>
                  {/* Office announcements: the broker and coaches always; admin (like Sarah) when the broker turns it on. */}
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                    <input type="checkbox" style={{ width: 20, height: 20 }} aria-label={`${nameOf(p)} can post to Office`} disabled={p.role !== 'agent' || !brokerage}
                      checked={p.role !== 'agent' || !!brokerage?.settings?.office_posters?.includes(p.id)}
                      onChange={(e) => {
                        const cur = brokerage?.settings?.office_posters ?? []
                        const next = e.target.checked ? [...new Set([...cur, p.id])] : cur.filter((x) => x !== p.id)
                        if (brokerage) act(() => api.saveBrokerageSettings(brokerage, { office_posters: next }), e.target.checked ? `${nameOf(p)} can post to Office.` : `${nameOf(p)} can no longer post to Office.`)
                      }} />
                    {p.role !== 'agent' ? 'Always' : 'On'}
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grp">
        <span>Invited, not signed in yet ({pending.length})</span>
        {pending.length > 1 && <button className="btn" disabled={!!sending} onClick={() => email(pending)}>Email all {pending.length}</button>}
      </div>
      {pending.length === 0 ? (
        <div className="card note">Everyone you've invited has signed in.</div>
      ) : (
        <div className="tblwrap">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Coach</th><th /></tr></thead>
            <tbody>
              {pending.map((i) => (
                <tr key={i.email}>
                  <td>{i.full_name}</td><td>{i.email}</td><td>{i.role}</td>
                  <td>{i.coach_email ?? ''}</td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button className="btn" disabled={!!sending} onClick={() => email([i])}>{sending === i.email ? 'Sending…' : sent.has(i.email) ? 'Sent ✓ Resend' : 'Email invite'}</button>
                    <button className="btn ghost" onClick={() => act(() => api.removeInvite(i.email), 'Invite removed.')}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="note" style={{ marginTop: 10 }}>Invite emails include a sign-in code and a link. People can also go to {location.origin} and sign in with the email you entered here.</p>
    </section>
  )
}

// ======================================================================
// Monthly drawing (broker)
// ======================================================================
export function DrawingView({ me, team, brokerage }: { me: Profile; team: Profile[]; brokerage: Brokerage | null }) {
  const toast = useToast()
  const prizes = brokerage?.settings?.prizes ?? [25, 15, 10]
  // Awards happen the month after, so the drawing opens on last month.
  const [monthOff, setMonthOff] = useState(-1)
  const mFirst = new Date(monthStart().getFullYear(), monthStart().getMonth() + monthOff, 1, 12)
  const month = ymd(mFirst)
  const [entries, setEntries] = useState<{ agent_id: string; entries: number }[] | null>(null)
  const [draws, setDraws] = useState<api.Drawing[]>([])
  const [spinning, setSpinning] = useState(false)
  const [out, setOut] = useState<Set<string>>(new Set())
  const angle = useRef(0)
  const canvas = useRef<HTMLCanvasElement>(null)

  const load = useCallback(async () => {
    try {
      const [e, d, o] = await Promise.all([api.loadDrawingEntries(month), api.loadDrawings(month), api.loadDrawingOut(me.brokerage_id)])
      setEntries(e)
      setDraws(d)
      setOut(o)
    } catch (err) {
      toast((err as Error).message)
    }
  }, [month, toast, me.brokerage_id])
  useEffect(() => { load() }, [load])

  async function toggle(id: string) {
    const on = out.has(id)
    const next = new Set(out)
    if (on) next.delete(id)
    else next.add(id)
    setOut(next)
    try {
      await api.setInDrawing(id, on)
      toast(on ? `${name(id)} is back in the drawing.` : `${name(id)} is out of the drawing.`)
    } catch (err) {
      setOut(out)
      toast((err as Error).message)
    }
  }

  const name = (id: string | null) => { const p = team.find((x) => x.id === id); return p ? nameOf(p) : 'Unknown' }
  const won = new Set(draws.map((d) => d.winner_id))
  const live = (entries ?? []).filter((e) => e.entries > 0 && !won.has(e.agent_id) && !out.has(e.agent_id))
  const total = live.reduce((s, e) => s + e.entries, 0)

  const paint = useCallback(() => {
    const cv = canvas.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    const R = cv.width / 2
    const cs = getComputedStyle(document.documentElement)
    const cols = ['--navy-2', '--ok', '--gold', '--urgent', '--good', '--behind'].map((v) => cs.getPropertyValue(v).trim())
    ctx.clearRect(0, 0, cv.width, cv.height)
    if (!total) { ctx.fillStyle = cs.getPropertyValue('--line'); ctx.beginPath(); ctx.arc(R, R, R - 8, 0, 7); ctx.fill(); return }
    let a0 = angle.current
    live.forEach((e, i) => {
      const sweep = (e.entries / total) * Math.PI * 2
      ctx.beginPath(); ctx.moveTo(R, R); ctx.arc(R, R, R - 8, a0, a0 + sweep); ctx.closePath(); ctx.fillStyle = cols[i % cols.length]; ctx.fill()
      ctx.strokeStyle = cs.getPropertyValue('--surface'); ctx.lineWidth = 3; ctx.stroke()
      if (sweep > 0.18) {
        ctx.save(); ctx.translate(R, R); ctx.rotate(a0 + sweep / 2); ctx.fillStyle = '#fff'; ctx.font = '500 24px Lexend, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
        ctx.fillText(name(e.agent_id).split(' ')[0], R - 28, 0); ctx.restore()
      }
      a0 += sweep
    })
    ctx.beginPath(); ctx.arc(R, R, 34, 0, 7); ctx.fillStyle = cs.getPropertyValue('--surface'); ctx.fill()
    ctx.beginPath(); ctx.moveTo(R - 18, 2); ctx.lineTo(R + 18, 2); ctx.lineTo(R, 40); ctx.closePath(); ctx.fillStyle = cs.getPropertyValue('--ink'); ctx.fill()
  }, [live, total]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!spinning) paint() }, [paint, spinning])

  function spin() {
    if (!total || draws.length >= prizes.length) return
    let r = Math.random() * total
    let start = 0
    let pick = live[0]
    for (const e of live) { if (r < e.entries) { pick = e; break } r -= e.entries; start += e.entries }
    const mid = ((start + pick.entries * (0.2 + Math.random() * 0.6)) / total) * Math.PI * 2
    const targetA = -Math.PI / 2 - mid
    const from = angle.current
    // Land the pointer on the winner's slice after six full turns.
    const m = ((((targetA - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))
    const end = from + m + Math.PI * 12
    const prize = prizes[draws.length]
    const finish = async () => {
      angle.current = end % (Math.PI * 2)
      setSpinning(false)
      try {
        await api.saveDrawing(me, { month, prize_dollars: prize, winner_id: pick.agent_id, winner_entries: pick.entries, total_entries: total })
        toast(`${name(pick.agent_id)} wins $${prize}!`)
        load()
      } catch (err) {
        toast(`Couldn't save: ${(err as Error).message}`)
      }
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { angle.current = end; paint(); finish(); return }
    setSpinning(true)
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 4200)
      angle.current = from + (end - from) * (1 - Math.pow(1 - k, 4))
      paint()
      if (k < 1) requestAnimationFrame(step)
      else finish()
    }
    requestAnimationFrame(step)
  }

  async function reset() {
    try { await api.clearDrawings(month); toast('Drawing reset.'); load() } catch (err) { toast((err as Error).message) }
  }

  const n = draws.length
  return (
    <section>
      <h2>{monthName(mFirst)} drawing</h2>
      <div className="seg4 x2" role="group" aria-label="Which month" style={{ margin: '4px 0 10px', maxWidth: 360 }}>
        <button type="button" aria-pressed={monthOff === -1} disabled={spinning} onClick={() => setMonthOff(-1)}>Last month</button>
        <button type="button" aria-pressed={monthOff === 0} disabled={spinning} onClick={() => setMonthOff(0)}>This month</button>
      </div>
      <p className="sub">Every individual touch logged in {mFirst.toLocaleDateString('en-US', { month: 'long' })} is one entry, and so is every extra (social post, giveaway, newsletter and so on). No minimum. Spin for each prize in order; once someone wins, they're out of the later spins.</p>
      <div className="draw">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          <canvas ref={canvas} width={560} height={560} style={{ width: '100%', maxWidth: 340, aspectRatio: '1', height: 'auto' }} aria-label="Prize wheel" />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button className="btn gold lg" disabled={spinning || !total || n >= prizes.length} onClick={spin}>{n < prizes.length ? `Spin for $${prizes[n]}` : 'All prizes drawn'}</button>
            <button className="btn ghost" disabled={spinning || !n} onClick={reset}>Start over</button>
          </div>
          <div className="note">{live.length} agents on the wheel · {total} entries{out.size ? ` · ${out.size} left out` : ''}</div>
        </div>
        <div className="stack" style={{ minWidth: 0 }}>
          <div className="card">
            <h3 style={{ marginBottom: 8 }}>Winners</h3>
            {prizes.map((p, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                <b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>${p}</b>
                <span className={draws[i] ? 'winner' : 'note'}>{draws[i] ? name(draws[i].winner_id) : 'Not drawn yet'}</span>
              </div>
            ))}
          </div>
          <div className="tblwrap">
            <table>
              <thead><tr><th>Agent</th><th>Entries</th><th style={{ textAlign: 'right' }}>In drawing</th></tr></thead>
              <tbody>
                {[
                  ...(entries ?? []),
                  ...team.filter((p) => out.has(p.id) && !(entries ?? []).some((e) => e.agent_id === p.id)).map((p) => ({ agent_id: p.id, entries: 0 })),
                ].sort((a, b) => Number(out.has(a.agent_id)) - Number(out.has(b.agent_id)) || b.entries - a.entries).map((e) => {
                  const isOut = out.has(e.agent_id)
                  return (
                    <tr key={e.agent_id} style={isOut ? { opacity: 0.55 } : undefined}>
                      <td>{name(e.agent_id)}</td>
                      <td>{won.has(e.agent_id) ? <span className="pill ok">Won</span> : e.entries}</td>
                      <td style={{ textAlign: 'right' }}>
                        <input type="checkbox" style={{ width: 22, height: 22 }} checked={!isOut} disabled={spinning}
                          aria-label={`${name(e.agent_id)} in the drawing`} onChange={() => toggle(e.agent_id)} />
                      </td>
                    </tr>
                  )
                })}
                {entries && entries.length === 0 && !out.size && <tr><td colSpan={3} className="note">No interactions logged yet this month.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  )
}
