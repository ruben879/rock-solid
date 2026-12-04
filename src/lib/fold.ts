// Collapsible sections on a contact's page (Dec 4, 2026). One remembered setting per section, for the whole app
// (not per contact): collapse History once and it stays collapsed on the next person you open. Everything starts open.
// No imports, so it can be tested on its own; the caller passes the storage to use.

export type FoldSection = 'info' | 'history'
export const FOLD_SECTIONS: FoldSection[] = ['info', 'history']
export const foldKey = (s: FoldSection) => `rs-fold-${s}`

type Storage = { get<T>(k: string, fallback: T): T; set(k: string, v: unknown): void }

/** Is this section open? Open unless someone collapsed it. */
export const isFoldOpen = (store: Storage, s: FoldSection) => store.get<boolean>(foldKey(s), true) !== false
/** Remember open or collapsed for this section, everywhere in the app. */
export const setFoldOpen = (store: Storage, s: FoldSection, open: boolean) => store.set(foldKey(s), open)
