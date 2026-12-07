// The bubble on the Leads tab: how many of your leads need you today.
// Since Dec 7, 2026: a lead counts (once, however many are due) when they have at least one open follow-up due today
// or earlier. Logging a touch never changes the count; a lead drops out only when every due follow-up is marked done
// (or the dates move later, the follow-ups are deleted, or the lead moves to the sphere).
import type { Contact } from './model'
import { dueContactIds, type FollowUp } from './followUps.js'

type LeadLike = Pick<Contact, 'id'> & { sphere?: Contact['sphere'] }
type FU = Pick<FollowUp, 'contact_id' | 'due_on' | 'done_at'>

/** The leads that need you on `day` (YYYY-MM-DD, the phone's own date). */
export function dueLeads<C extends LeadLike>(contacts: C[], followUps: FU[], day: string): C[] {
  const due = dueContactIds(followUps, day)
  return contacts.filter((c) => c.sphere === 'lead' && due.has(c.id))
}

export const dueLeadCount = (contacts: LeadLike[], followUps: FU[], day: string) => dueLeads(contacts, followUps, day).length
