import webpush from 'web-push'
import { admin, vapid } from './_push.js'

// POST /api/announce { id } (signed in): sends a new office announcement to everyone's phone in the brokerage,
// except the person who posted it. Only the author can send it, and only once (pushed_at).

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }
type Res = { status: (n: number) => { json: (b: unknown) => void } }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
const SITE = 'https://rock-solid-three.vercel.app'

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  try {
    const db = admin()
    const token = one(req.headers.authorization).replace(/^Bearer\s+/i, '').trim()
    const { data: u } = token ? await db.auth.getUser(token) : { data: null }
    if (!u?.user) return res.status(401).json({ error: 'Sign in again.' })
    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {}) as { id?: string }
    const { data: a } = await db.from('announcements').select('id, brokerage_id, author_id, body, pushed_at').eq('id', body.id ?? '').maybeSingle()
    const ann = a as { id: string; brokerage_id: string; author_id: string; body: string; pushed_at: string | null } | null
    if (!ann || ann.author_id !== u.user.id) return res.status(404).json({ error: 'Not found' })
    // Claim it so it's only ever pushed once.
    const claim = await db.from('announcements').update({ pushed_at: new Date().toISOString() }).eq('id', ann.id).is('pushed_at', null).select('id')
    if (!claim.data?.length) return res.status(200).json({ sent: 0, note: 'Already sent.' })

    const [{ data: people }, { data: b }] = await Promise.all([
      db.from('profiles').select('id, full_name').eq('brokerage_id', ann.brokerage_id),
      db.from('brokerages').select('name').eq('id', ann.brokerage_id).single(),
    ])
    const ids = ((people ?? []) as { id: string }[]).map((p) => p.id).filter((id) => id !== ann.author_id)
    const author = ((people ?? []) as { id: string; full_name: string | null }[]).find((p) => p.id === ann.author_id)?.full_name?.split(' ')[0]
    if (!ids.length) return res.status(200).json({ sent: 0 })
    const { data: subs } = await db.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', ids)
    const keys = await vapid(db)
    webpush.setVapidDetails(SITE, keys.public_key, keys.private_key)
    const title = `${(b as { name?: string } | null)?.name ?? 'Office'}${author ? `: ${author}` : ''}`
    const text = ann.body.length > 160 ? `${ann.body.slice(0, 157).trimEnd()}…` : ann.body
    let sent = 0
    for (const s of (subs ?? []) as { endpoint: string; p256dh: string; auth: string }[]) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title, body: text, url: '/#office', tag: `rs-office-${ann.id}` }))
        sent++
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      }
    }
    return res.status(200).json({ sent })
  } catch (e) {
    return res.status(500).json({ error: (e as Error).message })
  }
}
