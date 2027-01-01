// Jan 1, 2027 fix round: the How often section folds per person, on this device only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dialFoldKey, isDialOpen, setDialOpen, isFoldOpen, setFoldOpen } from '../src/lib/fold.ts'

const mem = () => { const m = new Map<string, unknown>(); return { m, get: <T,>(k: string, f: T) => (m.has(k) ? (m.get(k) as T) : f), set: (k: string, v: unknown) => { m.set(k, v) } } }

test('open by default for every person', () => {
  const s = mem()
  assert.equal(isDialOpen(s, 'p1'), true); assert.equal(isDialOpen(s, 'p2'), true)
})

test('folding one person leaves every other person, and the Notes/History folds, alone', () => {
  const s = mem()
  setDialOpen(s, 'p1', false)
  assert.equal(isDialOpen(s, 'p1'), false)
  assert.equal(isDialOpen(s, 'p2'), true)
  assert.equal(isFoldOpen(s, 'notes'), true)
  setFoldOpen(s, 'notes', false)
  assert.equal(isDialOpen(s, 'p2'), true)
  setDialOpen(s, 'p1', true)
  assert.equal(isDialOpen(s, 'p1'), true)
  assert.deepEqual([...s.m.keys()].sort(), [dialFoldKey('p1'), 'rs-fold-notes'].sort())
})

test('the fold is a device view preference: no Supabase write, no migration', () => {
  const fold = readFileSync(new URL('../src/lib/fold.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(fold, /supabase|from '/)
  const agent = readFileSync(new URL('../src/views/agent.tsx', import.meta.url), 'utf8')
  const toggle = agent.match(/onToggle=\{[^\n]*\}/)![0]
  assert.doesNotMatch(toggle, /api\.|setTouchDial|reload/)
})

test('while a drag is live the header carries the stop name, days and touches; at rest just the name', () => {
  const dial = readFileSync(new URL('../src/views/dial.tsx', import.meta.url), 'utf8')
  assert.match(dial, /\? <span className="fd-live"[^>]*>\{\[stop\.label, \.\.\.words\.split\(' · '\)\]/)
  assert.match(dial, /: <><span>How often<\/span><b>\{stop\.label\}<\/b><\/>/)
})
