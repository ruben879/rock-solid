import { useEffect, useState, type FormEvent } from 'react'
import { checkEntry, consentLine, INACTIVE, RULES_LINE, thanksLine, TOKEN_RE, type EntryErrors } from '../lib/entryPage'

// The public entry page (/enter/<token>). No sign-in. Talks only to /api/enter: nothing here reaches the database directly.
// Three fields since Dec 10, 2026: full name, phone (both required), email (optional). No mailing address.
type Info = { brokerage: string; logo: string | null; agent: string; first: string; label: string }
type Form = { name: string; phone: string; email: string; website: string }
const EMPTY: Form = { name: '', phone: '', email: '', website: '' }

export function EntryPage({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | 'inactive' | 'offline' | null>(null)
  const [f, setF] = useState<Form>(EMPTY)
  const [err, setErr] = useState<EntryErrors & { send?: string }>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!TOKEN_RE.test(token)) { setInfo('inactive'); return }
    fetch(`/api/enter?token=${encodeURIComponent(token)}`)
      .then(async (r) => (r.status === 404 ? setInfo('inactive') : r.ok ? setInfo(await r.json()) : setInfo('offline')))
      .catch(() => setInfo('offline'))
  }, [token])
  useEffect(() => { if (info && typeof info === 'object') document.title = info.label }, [info])

  // Typing in a field clears only that field's note; nothing anyone typed is ever cleared.
  const set = (k: keyof Form) => (e: { target: { value: string } }) => { setF((x) => ({ ...x, [k]: e.target.value })); setErr((x) => ({ ...x, [k]: undefined, send: undefined })) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const { errors, ok } = checkEntry(f)
    if (!ok) { setErr(errors); focusFirst(errors); return }
    setBusy(true)
    try {
      const r = await fetch('/api/enter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, name: f.name, phone: f.phone, email: f.email, website: f.website }) })
      if (r.status === 404) { setInfo('inactive'); return }
      const b = await r.json().catch(() => ({}))
      if (r.ok && b.ok) { setDone(true); window.scrollTo({ top: 0 }) }
      else if (r.status === 400 && b.errors) { setErr(b.errors); focusFirst(b.errors) }
      else setErr({ send: b.error || "Couldn't send that. Please try again." })
    } catch {
      setErr({ send: "Couldn't send that. Check your connection and try again." })
    } finally { setBusy(false) }
  }

  function focusFirst(e: EntryErrors) {
    const k = (['name', 'phone', 'email'] as const).find((x) => e[x])
    if (k) document.getElementById(`f-${k}`)?.focus()
  }

  if (info === null) return <Frame><p className="muted">Loading…</p></Frame>
  if (info === 'inactive') return <Frame><div className="card enter-card"><h1 className="enter-h">{INACTIVE}</h1></div></Frame>
  if (info === 'offline') return <Frame><div className="card enter-card"><h1 className="enter-h">Can't load right now</h1><p className="muted">Check your connection and refresh the page.</p></div></Frame>

  const head = (
    <header className="enter-head">
      {info.logo ? <img src={info.logo} alt={info.brokerage} className="enter-logo" /> : <div className="enter-brand">{info.brokerage}</div>}
      <h1 className="enter-h">{info.label}</h1>
      <p className="muted">{info.agent}</p>
    </header>
  )
  if (done) return <Frame>{head}<div className="card enter-card enter-done" role="status"><p>{thanksLine(info.first)}</p></div></Frame>

  return (
    <Frame>
      {head}
      <form className="card enter-card" onSubmit={submit} noValidate>
        <label className="field"><span>Full name</span>
          <input id="f-name" name="name" value={f.name} onChange={set('name')} autoComplete="name" autoCapitalize="words" enterKeyHint="next" required aria-invalid={!!err.name} aria-describedby={err.name ? 'e-name' : undefined} />
          {err.name && <small id="e-name" className="error">{err.name}</small>}
        </label>
        <label className="field"><span>Phone</span>
          <input id="f-phone" name="phone" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" enterKeyHint="next" required aria-invalid={!!err.phone} aria-describedby={err.phone ? 'e-phone' : undefined} />
          {err.phone && <small id="e-phone" className="error">{err.phone}</small>}
        </label>
        <label className="field"><span>Email (optional)</span>
          <input id="f-email" name="email" type="email" inputMode="email" value={f.email} onChange={set('email')} autoComplete="email" autoCapitalize="none" spellCheck={false} enterKeyHint="done" aria-invalid={!!err.email} aria-describedby={err.email ? 'e-email' : undefined} />
          {err.email && <small id="e-email" className="error">{err.email}</small>}
        </label>
        {/* Left empty by people; bots fill it in. */}
        <div className="enter-hp" aria-hidden="true">
          <label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} name="website" /></label>
        </div>
        <p className="note enter-consent">{consentLine(info.first)}</p>
        {err.send && <p className="error" role="alert">{err.send}</p>}
        <button className="btn primary big" disabled={busy}>{busy ? 'Sending…' : 'Enter'}</button>
        <p className="enter-rules">{RULES_LINE}</p>
      </form>
    </Frame>
  )
}

function Frame({ children }: { children: React.ReactNode }) {
  return <main className="wrap enter">{children}</main>
}
