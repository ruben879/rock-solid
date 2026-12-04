// The bubble on the Leads tab (Dec 4, 2026): how many of your leads need you today.
// A lead needs you when its follow-up date is today or past, and nothing has been logged with them since that date.
// Logging a touch on or after the date, moving the date forward, clearing it, or moving them to your sphere takes them out.
// A lead with no follow-up date never counts. No imports beyond types, so it can be tested on its own.
import type { Contact, Touch } from './model'

type LeadLike = Pick<Contact, 'id' | 'follow_up_on'> & { sphere?: Contact['sphere'] }
type TouchLike = Pick<Touch, 'contact_id' | 'occurred_on'>

/** The leads that need you on `day` (YYYY-MM-DD, the phone's own date). */
export function dueLeads<C extends LeadLike>(contacts: C[], touches: TouchLike[], day: string): C[] {
  return contacts.filter((c) => {
    if (c.sphere !== 'lead') return false
    const on = c.follow_up_on
    if (!on || on > day) return false
    return !touches.some((t) => t.contact_id === c.id && t.occurred_on >= on)
  })
}

export const dueLeadCount = (contacts: LeadLike[], touches: TouchLike[], day: string) => dueLeads(contacts, touches, day).length
