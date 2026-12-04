// Collapsible sections on a contact's page: open by default, remembered once for the whole app (not per contact).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FOLD_SECTIONS, foldKey, isFoldOpen, setFoldOpen } from '../src/lib/fold.ts'

const memStore = () => {
  const m = new Map<string, string>()
  return {
    m,
    get<T>(k: string, fallback: T): T { const v = m.get(k); return v === undefined ? fallback : (JSON.parse(v) as T) },
    set(k: string, v: unknown) { m.set(k, JSON.stringify(v)) },
  }
}

test('both sections start open, exactly as the page looks today', () => {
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
  assert.deepEqual(FOLD_SECTIONS.map(foldKey), ['rs-fold-info', 'rs-fold-history'])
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
