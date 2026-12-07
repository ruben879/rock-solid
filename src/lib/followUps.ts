// Follow-ups (Dec 7, 2026): several per person, each its own item with a due date (a calendar date, never a time),
// an optional note, and open or done. Only open follow-ups ever show, count, or put someone on Today.
// Logging a touch never changes a follow-up: one leaves the list only when its own Done is tapped (or it's deleted).
// No imports, so the phone, the server and the tests all share these rules.

export interface FollowUp {
  id: string
  agent_id: string
  brokerage_id: string
  contact_id: string
  /** YYYY-MM-DD. A date only, no time of day. */
  due_on: string
  note: string | null
  /** Set when Done was tapped. Done follow-ups stay in the data but never show anywhere. */
  done_at: string | null
  created_at?: string
}
type FU = Pick<FollowUp, 'contact_id' | 'due_on' | 'done_at'> & { created_at?: string; id?: string }

export const isOpen = (f: Pick<FollowUp, 'done_at'>) => !f.done_at

/** One person's list: their open follow-ups, earliest first (same-day ones in the order they were added). */
export function openFor<F extends FU>(all: F[] | undefined, contactId: string): F[] {
  return (all ?? [])
    .filter((f) => f.contact_id === contactId && isOpen(f))
    .sort((a, b) => a.due_on.localeCompare(b.due_on) || (a.created_at ?? '').localeCompare(b.created_at ?? '') || (a.id ?? '').localeCompare(b.id ?? ''))
}

/** Their open follow-ups due on `day` or earlier (YYYY-MM-DD), earliest first. */
export const dueFor = <F extends FU>(all: F[] | undefined, contactId: string, day: string) => openFor(all, contactId).filter((f) => f.due_on <= day)

/** The date the app shows as someone's next follow-up: their earliest open one. */
export const nextFollowUp = <F extends FU>(all: F[] | undefined, contactId: string): F | null => openFor(all, contactId)[0] ?? null

/** Everyone with at least one open follow-up due on `day` or earlier. */
export function dueContactIds(all: FU[] | undefined, day: string): Set<string> {
  return new Set((all ?? []).filter((f) => isOpen(f) && f.due_on <= day).map((f) => f.contact_id))
}

/** Their open follow-ups due exactly on `on`. */
export const openOn = <F extends FU>(all: F[] | undefined, contactId: string, on: string) => openFor(all, contactId).filter((f) => f.due_on === on)
