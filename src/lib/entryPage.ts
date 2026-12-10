// Words on the hosted entry page. No imports: the page (browser) and api/enter.ts (server) both use this file,
// so the consent line stored with each entry is exactly the one the person saw.
export const consentLine = (first: string) =>
  `By entering, you agree ${first} may contact you about this drawing and about local real estate updates.`
export const thanksLine = (first: string) => `You're in! Watch for a message from ${first} when the winner is drawn.`
export const INACTIVE = 'This entry link is no longer active.'
/**
 * "Ruben Trujillo" → { first: "Ruben", shown: "Ruben Trujillo" }. The page shows the whole name as stored in the
 * profile (Dec 10, 2026: strangers deciding whether to hand over a phone number deserve a whole name). The consent line
 * still uses the first name only, so the stored consent text is unchanged.
 */
export function agentName(full: string | null | undefined) {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean)
  const first = parts[0] ?? 'Your agent'
  return { first, shown: parts.length ? parts.join(' ') : first }
}

/** Under the Enter button. Generic on purpose: the label is the heading and the graphic carries the drawing's details. */
export const RULES_LINE = 'No purchase necessary. One entry per person. Must be 18 or older.'

// ---------- The three fields (Dec 10, 2026): name and phone required, email optional. No mailing address. ----------
// The page checks these as you go (manners); the server checks the same rules again (truth).
export const ENTRY_ERRORS = {
  name: 'We need your name so we know who won.',
  phoneMissing: 'We need a phone number so we can tell you if you win.',
  phoneShort: 'That phone number looks short. Mind checking it?',
  phoneLong: 'That phone number looks long. Mind checking it?',
  phoneLetters: 'A phone number is just numbers. Mind checking it?',
  email: "That email doesn't look quite right. Mind checking it? You can also leave it blank.",
} as const

/**
 * A US phone number in any common format (8064453887, 806-445-3887, (806) 445-3887, +1 806 445 3887) becomes
 * 806-445-3887, the same way imported contacts are saved, so matching sees one person, not three formats.
 * Only what can't be a phone is refused: letters, or too few or too many digits. No rules about area codes.
 */
export function checkPhone(raw: string): { phone: string } | { error: string } {
  const s = raw.trim()
  if (!s) return { error: ENTRY_ERRORS.phoneMissing }
  if (/[a-z]/i.test(s) || /[^0-9\s().+\-]/.test(s)) return { error: ENTRY_ERRORS.phoneLetters }
  let d = s.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  if (d.length < 10) return { error: ENTRY_ERRORS.phoneShort }
  if (d.length > 10) return { error: ENTRY_ERRORS.phoneLong }
  return { phone: `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` }
}

/** Email is optional. When given, only a light shape check: something@something.something, no spaces. */
export const emailLooksOk = (raw: string) => !raw.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim())

export type EntryErrors = { name?: string; phone?: string; email?: string }
/** Every rule for one entry. `ok` carries the cleaned values to store. */
export function checkEntry(f: { name?: string; phone?: string; email?: string }): { errors: EntryErrors; ok: { name: string; phone: string; email: string } | null } {
  const name = (f.name ?? '').trim(), email = (f.email ?? '').trim()
  const errors: EntryErrors = {}
  if (!name) errors.name = ENTRY_ERRORS.name
  const p = checkPhone(f.phone ?? '')
  if ('error' in p) errors.phone = p.error
  if (!emailLooksOk(email)) errors.email = ENTRY_ERRORS.email
  return { errors, ok: Object.keys(errors).length || !('phone' in p) ? null : { name, phone: p.phone, email } }
}
export const TOKEN_RE = /^[A-Za-z0-9]{20,64}$/
