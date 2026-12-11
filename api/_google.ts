import { createSign } from 'node:crypto'

/*
  Read-only Google access for the Brokerage Hub, through a Google Cloud service account.
  Setup (once): put the service account's JSON key in Vercel as GOOGLE_SERVICE_ACCOUNT, then share the office calendar
  ("See all event details") and the two schedule sheets ("Viewer") with the service account's email address.
*/
type ServiceAccount = { client_email: string; private_key: string }

export function serviceAccount(): ServiceAccount | null {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT ?? '').trim()
  if (!raw) return null
  try {
    const sa = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as ServiceAccount
    return sa.client_email && sa.private_key ? { ...sa, private_key: sa.private_key.replace(/\\n/g, '\n') } : null
  } catch { return null }
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url')

/** A short-lived access token for read-only Calendar and Sheets. */
export async function googleToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/spreadsheets.readonly',
  }))
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(sa.private_key, 'base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  })
  const j = (await r.json()) as { access_token?: string; error_description?: string; error?: string }
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description ?? j.error ?? r.status}`)
  return j.access_token
}

async function get<T>(token: string, url: string, what: string): Promise<T> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (r.status === 403 || r.status === 404) throw new Error(`Can't read the ${what}. Share it with the service account's email address.`)
  if (!r.ok) throw new Error(`Google ${what}: ${r.status}`)
  return (await r.json()) as T
}

// What the list asks Google for (Dec 11, 2026): no description and no attendees, ever. Data never fetched can't leak.
export const EVENT_LIST_FIELDS = 'items(id,summary,location,start,end,status,hangoutLink,conferenceData/entryPoints(entryPointType,uri)),nextPageToken'

/** Every event (repeats expanded) between two times, in start order. Only the fields in EVENT_LIST_FIELDS. */
export async function calendarEvents(token: string, calendarId: string, timeMin: string, timeMax: string) {
  const out: unknown[] = []
  let page = ''
  do {
    const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin, timeMax, maxResults: '250', fields: EVENT_LIST_FIELDS, ...(page ? { pageToken: page } : {}) })
    const j = await get<{ items?: unknown[]; nextPageToken?: string }>(token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${q}`, 'office calendar')
    out.push(...(j.items ?? []))
    page = j.nextPageToken ?? ''
  } while (page)
  return out
}

/**
 * One event's description, asked for only after the event passed the office filter, only so its meeting links can be
 * found. The caller never caches, logs or returns the text.
 */
export async function eventDescription(token: string, calendarId: string, eventId: string): Promise<string> {
  const j = await get<{ description?: string }>(token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?fields=description`, 'office calendar')
  return typeof j.description === 'string' ? j.description : ''
}

/** The first tab of a sheet, as rows of cell text. */
export async function sheetValues(token: string, sheetId: string, what: string): Promise<unknown[][]> {
  const j = await get<{ values?: unknown[][] }>(token, `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/A1:Z500?valueRenderOption=FORMATTED_VALUE`, what)
  return j.values ?? []
}
