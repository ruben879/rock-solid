// Collapsible sections on a contact's page: open by default, remembered once for the whole app (not per contact).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FOLD_SECTIONS, foldKey, isFoldOpen, setFoldOpen, notesPreview, NO_NOTES, PREVIEW_MAX } from '../src/lib/fold.ts'

const memStore = () => {
  const m = new Map<string, string>()
  return {
    m,
    get<T>(k: string, fallback: T): T { const v = m.get(k); return v === undefined ? fallback : (JSON.parse(v) as T) },
    set(k: string, v: unknown) { m.set(k, JSON.stringify(v)) },
  }
}

test('every section starts open, exactly as the page looks today', () => {
  const s = memStore()
  for (const sec of FOLD_SECTIONS) assert.equal(isFoldOpen(s, sec), true)
})

test('collapsing History is remembered and leaves contact info alone', () => {
  const s = memStore()
  setFoldOpen(s, 'history', false)
  assert.equal(isFoldOpen(s, 'history'), false)
  assert.equal(isFoldOpen(s, 'info'), true)
  setFoldOpen(s, 'history', true)
  assert.equal(isFoldOpen(s, 'history'), true)
})

test('one setting per section for the whole app: the key never includes a contact', () => {
  assert.deepEqual(FOLD_SECTIONS.map(foldKey), ['rs-fold-notes', 'rs-fold-info', 'rs-fold-history'])
  const s = memStore()
  setFoldOpen(s, 'info', false)
  assert.deepEqual([...s.m.keys()], ['rs-fold-info'])
})

test('a storage that fails or holds junk falls back to open', () => {
  const broken = { get<T>(_k: string, fallback: T): T { return fallback }, set() { throw new Error('private mode') } }
  assert.equal(isFoldOpen(broken, 'history'), true)
  const s = memStore(); s.m.set('rs-fold-history', '"yes"')
  assert.equal(isFoldOpen(s, 'history'), true)
})

test('Notes has its own setting, separate from Contact info and History', () => {
  assert.deepEqual(FOLD_SECTIONS, ['notes', 'info', 'history'])
  const s = memStore()
  setFoldOpen(s, 'notes', false)
  assert.equal(isFoldOpen(s, 'notes'), false)
  assert.equal(isFoldOpen(s, 'info'), true)
  assert.equal(isFoldOpen(s, 'history'), true)
  setFoldOpen(s, 'info', false); setFoldOpen(s, 'history', false); setFoldOpen(s, 'notes', true)
  assert.equal(isFoldOpen(s, 'notes'), true)
  assert.deepEqual([...s.m.keys()].sort(), ['rs-fold-history', 'rs-fold-info', 'rs-fold-notes'])
})

test('the notes preview is the first line only', () => {
  assert.equal(notesPreview('Two dogs, Max and Ruby\nWife: Dana\nWants a bigger yard'), 'Two dogs, Max and Ruby')
  assert.equal(notesPreview('\n\n   Leading blank lines skipped  \nsecond'), 'Leading blank lines skipped')
  assert.equal(notesPreview('Windows line\r\nnext'), 'Windows line')
  assert.equal(notesPreview('extra    spaces   squeezed'), 'extra spaces squeezed')
})

test('a long first line is cut cleanly at a word with an ellipsis', () => {
  const long = 'Moved from Midland in 2019, loves Texas Tech football, kids at Roosevelt, thinking about a lake house'
  const p = notesPreview(long)!
  assert.ok(p.endsWith('…'))
  assert.ok(p.length <= PREVIEW_MAX + 1)
  assert.ok(long.startsWith(p.slice(0, -1)))
  assert.ok(!/[\s,]…$/.test(p), 'no dangling space or comma before the ellipsis')
  assert.equal(long[p.length - 1], ' ', 'cut lands at a word break')
  // one giant word still gets cut, not left overflowing
  assert.equal(notesPreview('x'.repeat(100)), 'x'.repeat(PREVIEW_MAX) + '…')
  // exactly at the limit stays whole
  assert.equal(notesPreview('y'.repeat(PREVIEW_MAX)), 'y'.repeat(PREVIEW_MAX))
})

test('no notes means the header shows "No notes yet"', () => {
  for (const empty of [null, undefined, '', '   ', '\n \n\t']) assert.equal(notesPreview(empty), null)
  assert.equal(NO_NOTES, 'No notes yet')
  const header = (notes: string | null) => notesPreview(notes) ?? NO_NOTES
  assert.equal(header(null), 'No notes yet')
  assert.equal(header('Call after 5'), 'Call after 5')
})
