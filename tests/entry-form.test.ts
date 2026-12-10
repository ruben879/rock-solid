// The public entry form (Dec 10, 2026): name + phone required, email optional, no address. Same rules on page and server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { agentName, checkEntry, checkPhone, consentLine, emailLooksOk, ENTRY_ERRORS, RULES_LINE, thanksLine } from '../src/lib/entryPage.ts'
import { formatPhone } from '../src/lib/importer.ts'
import { phoneKey } from '../src/lib/matching.ts'

test('every common US format is accepted and becomes the same number, the way imports save it', () => {
  const formats = ['8064453887', '806-445-3887', '(806) 445-3887', '+1 806 445 3887', '1-806-445-3887', '806.445.3887', ' 806 445 3887 ']
  for (const f of formats) {
    const r = checkPhone(f)
    assert.ok('phone' in r, f)
    assert.equal(r.phone, '806-445-3887', f)
    assert.equal(r.phone, formatPhone(f), `same as an imported contact: ${f}`)
    assert.equal(phoneKey(r.phone), phoneKey('8064453887'), `matching sees one person: ${f}`)
  }
})

test('only what cannot be a phone is refused, each with a kind reason', () => {
  assert.deepEqual(checkPhone(''), { error: ENTRY_ERRORS.phoneMissing })
  assert.deepEqual(checkPhone('   '), { error: ENTRY_ERRORS.phoneMissing })
  assert.deepEqual(checkPhone('806-445'), { error: ENTRY_ERRORS.phoneShort })
  assert.deepEqual(checkPhone('445-3887'), { error: ENTRY_ERRORS.phoneShort })
  assert.deepEqual(checkPhone('806 445 3887 12'), { error: ENTRY_ERRORS.phoneLong })
  assert.deepEqual(checkPhone('2806 445 3887'), { error: ENTRY_ERRORS.phoneLong }, '11 digits not starting with 1')
  assert.deepEqual(checkPhone('806-CALL-NOW'), { error: ENTRY_ERRORS.phoneLetters })
  assert.deepEqual(checkPhone('806 445 3887 ext 2'), { error: ENTRY_ERRORS.phoneLetters })
  // no area-code cleverness
  assert.ok('phone' in checkPhone('000 000 0000'))
  assert.ok('phone' in checkPhone('555 555 5555'))
})

test('email is optional with only a light shape check', () => {
  for (const ok of ['', '  ', 'dana@example.com', 'd.f+tag@mail.co']) assert.ok(emailLooksOk(ok), ok)
  for (const bad of ['dana@', 'dana', 'dana@example', 'da na@example.com', '@example.com']) assert.ok(!emailLooksOk(bad), bad)
})

test('checkEntry: name and phone required, errors per field, cleaned values when ok', () => {
  assert.deepEqual(checkEntry({ name: ' Dana Fields ', phone: '(806) 445-3887', email: '' }), { errors: {}, ok: { name: 'Dana Fields', phone: '806-445-3887', email: '' } })
  const r = checkEntry({ name: '', phone: '12', email: 'x@' })
  assert.equal(r.ok, null)
  assert.deepEqual(r.errors, { name: ENTRY_ERRORS.name, phone: ENTRY_ERRORS.phoneShort, email: ENTRY_ERRORS.email })
  assert.deepEqual(checkEntry({ name: 'No Phone' }).errors, { phone: ENTRY_ERRORS.phoneMissing })
})

test('the page shows the full name; the consent line is byte-identical to before', () => {
  assert.deepEqual(agentName('Ruben Trujillo'), { first: 'Ruben', shown: 'Ruben Trujillo' })
  assert.deepEqual(agentName('  Mary  Ann   Smith '), { first: 'Mary', shown: 'Mary Ann Smith' })
  assert.deepEqual(agentName(''), { first: 'Your agent', shown: 'Your agent' })
  assert.equal(consentLine(agentName('Ruben Trujillo').first), 'By entering, you agree Ruben may contact you about this drawing and about local real estate updates.')
  assert.equal(thanksLine('Ruben'), "You're in! Watch for a message from Ruben when the winner is drawn.")
})

test('rules line exact and generic, and no em dash in any words a person sees', () => {
  assert.equal(RULES_LINE, 'No purchase necessary. One entry per person. Must be 18 or older.')
  assert.ok(!/Dec|Cotton|\$|200|17/.test(RULES_LINE))
  for (const s of [RULES_LINE, ...Object.values(ENTRY_ERRORS), consentLine('Ruben'), thanksLine('Ruben')]) assert.ok(!s.includes('—'), s)
  const page = readFileSync(new URL('../src/views/enter.tsx', import.meta.url), 'utf8')
  assert.ok(!/street|city|zip|postal|address/i.test(page.replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')), 'no address fields on the page')
  const sheet = readFileSync(new URL('../src/views/agent.tsx', import.meta.url), 'utf8')
  const nps = sheet.slice(sheet.indexOf('function NewPeopleSheet'), sheet.indexOf('\n}\n', sheet.indexOf('function NewPeopleSheet')))
  const shown = [...nps.matchAll(/`([^`]*)`|'([^']*)'|>([^<>{}]+)</g)].map((m) => m[1] ?? m[2] ?? m[3]).join('\n')
  assert.ok(!shown.includes('—'), 'review sheet copy')
})
