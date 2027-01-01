// Collapsible sections on a contact's page (Dec 4, 2026). One remembered setting per section, for the whole app
// (not per contact): collapse History once and it stays collapsed on the next person you open. Everything starts open.
// Notes joined the stack later on Dec 4, first in line, with its own setting.
// No imports, so it can be tested on its own; the caller passes the storage to use.

export type FoldSection = 'notes' | 'info' | 'history'
/** Top to bottom, the order the sections sit on the page. */
export const FOLD_SECTIONS: FoldSection[] = ['notes', 'info', 'history']
export const foldKey = (s: FoldSection) => `rs-fold-${s}`

type Storage = { get<T>(k: string, fallback: T): T; set(k: string, v: unknown): void }

/** Is this section open? Open unless someone collapsed it. */
export const isFoldOpen = (store: Storage, s: FoldSection) => store.get<boolean>(foldKey(s), true) !== false
/** Remember open or collapsed for this section, everywhere in the app. */
export const setFoldOpen = (store: Storage, s: FoldSection, open: boolean) => store.set(foldKey(s), open)

/** What the collapsed Notes header says when there are no notes. */
export const NO_NOTES = 'No notes yet'
/** Longest preview before it gets an ellipsis (the screen may cut it shorter on a narrow phone). */
export const PREVIEW_MAX = 60

/** The collapsed Notes header's preview: the first line with words on it, cut at a word with "…" if it runs long. Null when there are no notes. */
export function notesPreview(notes: string | null | undefined, max = PREVIEW_MAX): string | null {
  const first = (notes ?? '').split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, ' ')).find((l) => l.length > 0)
  if (!first) return null
  if (first.length <= max) return first
  const cut = first.slice(0, max)
  const space = cut.lastIndexOf(' ')
  const word = space >= max / 2 ? cut.slice(0, space) : cut
  return `${word.replace(/[\s,;:.\-–]+$/, '')}…`
}

// ---------- The frequency dial's "How often" section (Jan 1, 2027) ----------
// Unlike the sections above, this one is remembered per person, on this device only: a view preference, never a
// database field, and it never touches the dial's stored value. Open unless folded on this device.
export const dialFoldKey = (contactId: string) => `rs-fold-dial-${contactId}`
export const isDialOpen = (store: Storage, contactId: string) => store.get<boolean>(dialFoldKey(contactId), true) !== false
export const setDialOpen = (store: Storage, contactId: string, open: boolean) => store.set(dialFoldKey(contactId), open)
