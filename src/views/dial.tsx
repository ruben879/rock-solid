import { useEffect, useId, useRef, useState } from 'react'
import { DIAL_STOPS, intervalWords, type Dial } from '../lib/model'

const LEFT = (i: number) => 10 + i * 20 // % along the track for stop i (Much less at the left, Much more at the right)
const indexOf = (v: Dial) => DIAL_STOPS.findIndex((s) => s.v === v)

/**
 * The per-person frequency dial (Dec 30, 2026): a sideways knurled wheel sitting in a recessed track, with five detent
 * stops. Drag it, tap a stop's name, or use the arrow keys. It lands on a stop when you let go, and only then saves.
 * The line under it says what the setting means in days and touches a year for this person's tier.
 */
export function FreqDial({ value, tierEvery, readOnly, onChange, open = true, onToggle }: {
  value: Dial
  tierEvery: number
  readOnly?: boolean
  onChange: (v: Dial) => Promise<void>
  /** Jan 1, 2027: the section folds to its header row from the header. A view preference the caller keeps per person. */
  open?: boolean
  onToggle?: () => void
}) {
  const [cur, setCur] = useState<Dial>(value)
  const [drag, setDrag] = useState<number | null>(null) // live % while the finger is down
  const [moved, setMoved] = useState(false)
  const [click, setClick] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const lastStop = useRef(indexOf(value))
  useEffect(() => { setCur(value); lastStop.current = indexOf(value) }, [value])

  const i = indexOf(cur)
  const pos = drag ?? LEFT(i)
  const near = (pct: number) => Math.max(0, Math.min(4, Math.round((pct - 10) / 20)))
  const shown = drag == null ? i : near(drag)
  const stop = DIAL_STOPS[shown]
  const live = drag != null
  const words = intervalWords(tierEvery * stop.x)
  const bodyId = useId()

  async function land(to: number) {
    const v = DIAL_STOPS[to].v
    setDrag(null)
    if (v === cur) return
    const was = cur
    setCur(v); setMoved(true)
    try { await onChange(v) } catch { setCur(was) }
  }
  const pctOf = (x: number) => {
    const r = track.current!.getBoundingClientRect()
    return Math.max(10, Math.min(90, ((x - r.left) / r.width) * 100))
  }
  function down(e: React.PointerEvent) {
    if (readOnly) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDrag(pctOf(e.clientX))
  }
  function move(e: React.PointerEvent) {
    if (drag == null) return
    const p = pctOf(e.clientX)
    setDrag(p)
    const n = near(p)
    if (n !== lastStop.current) { lastStop.current = n; setClick((k) => k + 1); navigator.vibrate?.(6) }
  }
  function up() { if (drag != null) land(near(drag)) }
  function key(e: React.KeyboardEvent) {
    if (readOnly) return
    const to = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? i - 1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? 4 : null
    if (to == null) return
    e.preventDefault()
    if (to >= 0 && to <= 4) { lastStop.current = to; setClick((k) => k + 1); land(to) }
  }

  return (
    <div className={`fdial ${readOnly ? 'ro' : ''} ${open ? 'open' : ''}`}>
      {/* Jan 1, 2027: while a drag is live, the readout for the stop under the wheel sits up here, above the thumb.
          The row keeps one fixed height either way, so the wheel never shifts under the finger. */}
      <button type="button" className={`fd-head ${live ? 'live' : ''}`} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        {live
          ? <span className="fd-live" aria-live="polite">{[stop.label, ...words.split(' · ')].map((part, k, all) => <span key={k} className={k ? '' : 'b'}>{part}{k < all.length - 1 ? ' ·' : ''}</span>).flatMap((el, k) => (k ? [' ', el] : [el]))}</span>
          : <><span>How often</span><b>{stop.label}</b></>}
        <svg className="fold-chev" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div id={bodyId} hidden={!open}>
      <div className={`fd-track ${drag != null ? 'live' : ''}`} ref={track} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {DIAL_STOPS.map((s, k) => <i key={s.v} className={`fd-tick ${k === shown ? 'on' : ''}`} style={{ left: `${LEFT(k)}%` }} />)}
        <div
          className={`fd-knob bump${click % 2}` /* alternate two identical bumps so each detent replays it */}
          role="slider"
          tabIndex={readOnly ? -1 : 0}
          aria-label="Touch frequency"
          aria-valuemin={-2}
          aria-valuemax={2}
          aria-valuenow={stop.v}
          aria-valuetext={stop.label}
          aria-readonly={readOnly || undefined}
          onKeyDown={key}
          style={{ left: `${pos}%`, ['--turn' as string]: `${pos * 2.4}px` }}
        ><span className="fd-mark" /></div>
      </div>
      <div className="fd-labels">
        {DIAL_STOPS.map((s, k) => (
          <button key={s.v} type="button" className={k === shown ? 'on' : ''} disabled={readOnly} onClick={() => land(k)} style={{ left: `${LEFT(k)}%` }}>{s.label}</button>
        ))}
      </div>
      <p className="fd-say">{words.split(' · ').map((part, k, all) => <span key={k}>{part}{k < all.length - 1 ? ' ·' : ''}</span>).flatMap((el, k) => (k ? [' ', el] : [el]))}</p>
      {moved && <p className="fd-note">Today’s list stays as it is. This counts from the next list.</p>}
      </div>
    </div>
  )
}
