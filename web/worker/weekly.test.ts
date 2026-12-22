// The weekly report's routes and cron against SQLite with the real migration, a fake clock and a
// recording fetch in place of Resend (no network).
import { beforeEach, describe, expect, test } from 'vitest'
import { signSessionToken, verifySessionToken } from './token.js'
import { handleEmail, RESEND_URL, sendWeekly } from './weekly.js'
import { fakeD1, type FakeD1 } from './testing/fakeD1'

const NOW = Date.UTC(2026, 11, 14, 4, 0, 0) // a Monday, 04:00 UTC
const DAY = 24 * 3600 * 1000
const SECRET = 'test-secret'
const ME = { uid: 'acct_me', email: 'me@example.com' }

const summary = (extra: Record<string, unknown> = {}) => ({
  v: 1, games: 5, wins: 3, losses: 1, draws: 1, accuracy: 78.4, theme: 'hanging-piece', puzzles: 12,
  rushBest: 18, rating: 1240, ratingChange: 35, streak: 4, line: 'Sicilian Defense', lang: 'uz', ...extra,
})

let d1: FakeD1
let env: { DB: FakeD1; AUTH_SECRET: string; RESEND_API_KEY?: string; APP_URL: string }

beforeEach(() => {
  d1 = fakeD1()
  env = { DB: d1, AUTH_SECRET: SECRET, APP_URL: 'https://chessc.kalandarov.uz' }
})

async function bearer(who: { uid: string; email?: string } = ME, now = NOW) {
  return `Bearer ${(await signSessionToken(SECRET, who, { now })).token}`
}

async function call(method: string, path: string, { auth, body, now = NOW, headers = {} }: { auth?: string; body?: unknown; now?: number; headers?: Record<string, string> } = {}) {
  const h: Record<string, string> = { ...headers }
  if (auth) h.authorization = auth
  if (body !== undefined) h['content-type'] = 'application/json'
  const req = new Request(`https://chessc.kalandarov.uz${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) })
  return handleEmail(req, env, { now })
}

const rows = () => d1.sqlite.prepare('SELECT * FROM subscriber ORDER BY userId').all() as Record<string, unknown>[]

async function subscribe(who = ME, lang = 'uz') {
  const res = await call('PUT', '/api/email', { auth: await bearer(who), body: { consent: true, lang } })
  expect(res.status).toBe(200)
}

describe('auth', () => {
  test('every account route needs a good, unexpired session token', async () => {
    for (const [method, path] of [['GET', '/api/email'], ['PUT', '/api/email'], ['DELETE', '/api/email'], ['POST', '/api/email/summary']]) {
      const none = await call(method, path, { body: method === 'GET' || method === 'DELETE' ? undefined : summary() })
      expect(none.status).toBe(401)
      const forged = await call(method, path, { auth: `Bearer ${(await signSessionToken('another-secret', ME, { now: NOW })).token}` })
      expect(forged.status).toBe(401)
      const expired = await call(method, path, { auth: await bearer(ME, NOW - 31 * DAY) })
      expect(expired.status).toBe(401)
      expect(await expired.json()).toEqual({ error: 'expired' })
    }
    expect(rows()).toEqual([])
  })
  test('a user id or email in the body is ignored: only the token says who it is', async () => {
    const res = await call('PUT', '/api/email', { auth: await bearer(), body: { consent: true, lang: 'en', userId: 'acct_victim', email: 'victim@example.com' } })
    expect(res.status).toBe(200)
    expect(rows().map((r) => [r.userId, r.email])).toEqual([['acct_me', 'me@example.com']])
  })
  test('without a database the routes answer 503', async () => {
    const res = await handleEmail(new Request('https://x/api/email'), { AUTH_SECRET: SECRET })
    expect(res.status).toBe(503)
  })
})

describe('subscribe and unsubscribe', () => {
  test('needs explicit consent and a verified email', async () => {
    expect((await call('PUT', '/api/email', { auth: await bearer(), body: { lang: 'en' } })).status).toBe(400)
    expect((await call('PUT', '/api/email', { auth: await bearer(), body: { consent: 'yes' } })).status).toBe(400)
    const noEmail = await call('PUT', '/api/email', { auth: await bearer({ uid: 'acct_x' }), body: { consent: true } })
    expect(noEmail.status).toBe(400)
    expect(await noEmail.json()).toEqual({ error: 'no_email' })
    expect(rows()).toEqual([])
  })
  test('subscribing stores the account, address, language and a one-click token; GET says so; tokens slide', async () => {
    await subscribe()
    const [row] = rows()
    expect(row).toMatchObject({ userId: 'acct_me', email: 'me@example.com', lang: 'uz', optedInAt: NOW, lastSummaryJson: null, lastSentAt: null })
    expect(String(row.unsubToken)).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const later = NOW + 10 * DAY
    const res = await call('GET', '/api/email', { auth: await bearer(), now: later })
    const body = await res.json()
    expect(body).toMatchObject({ subscribed: true, email: 'me@example.com' })
    expect((await verifySessionToken(SECRET, body.token, { now: later + 25 * DAY })).uid).toBe('acct_me')
  })
  test('subscribing again keeps the row (and its link) but takes the new language', async () => {
    await subscribe()
    const token = rows()[0].unsubToken
    await subscribe(ME, 'ru')
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ lang: 'ru', unsubToken: token })
  })
  test('DELETE removes the row, not a flag', async () => {
    await subscribe()
    await subscribe({ uid: 'acct_other', email: 'o@example.com' })
    const res = await call('DELETE', '/api/email', { auth: await bearer() })
    expect(await res.json()).toMatchObject({ subscribed: false })
    expect(rows().map((r) => r.userId)).toEqual(['acct_other'])
    expect(await (await call('GET', '/api/email', { auth: await bearer() })).json()).toMatchObject({ subscribed: false })
  })
  test('the email link deletes the row and confirms in the subscriber\'s language', async () => {
    await subscribe()
    const t = String(rows()[0].unsubToken)
    const res = await call('GET', `/api/email/unsubscribe?t=${t}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    const page = await res.text()
    expect(page).toContain('<html lang="uz">')
    expect(page).toContain('Haftalik hisobot oʻchirildi')
    expect(rows()).toEqual([])
    // A second click still confirms (in the browser's language now).
    const again = await call('GET', `/api/email/unsubscribe?t=${t}`, { headers: { 'accept-language': 'es-MX,es;q=0.9' } })
    expect(again.status).toBe(200)
    expect(await again.text()).toContain('Informe semanal desactivado')
    expect((await call('GET', '/api/email/unsubscribe?t=short')).status).toBe(404)
    expect((await call('GET', '/api/email/unsubscribe')).status).toBe(404)
  })
  test('mail apps unsubscribe with a one-click POST (RFC 8058)', async () => {
    await subscribe()
    const t = String(rows()[0].unsubToken)
    const res = await handleEmail(
      new Request(`https://chessc.kalandarov.uz/api/email/unsubscribe?t=${t}`, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } }),
      env,
    )
    expect(res.status).toBe(200)
    expect(rows()).toEqual([])
  })
})

describe('summary', () => {
  test('a subscriber\'s summary is stored with its time and language', async () => {
    await subscribe(ME, 'en')
    const res = await call('POST', '/api/email/summary', { auth: await bearer(), body: summary({ lang: 'hi', userId: 'acct_victim' }) })
    expect(res.status).toBe(200)
    expect((await res.json()).token).toBeTruthy()
    const [row] = rows()
    expect(row).toMatchObject({ lastSummaryAt: NOW, lang: 'hi' })
    const stored = JSON.parse(String(row.lastSummaryJson))
    expect(stored).toEqual({ ...summary({ lang: 'hi' }), accuracy: 78 })
    expect(stored.userId).toBeUndefined()
  })
  test('404 when the account is not subscribed (the browser then turns its switch off)', async () => {
    const res = await call('POST', '/api/email/summary', { auth: await bearer(), body: summary() })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('not_subscribed')
    expect(rows()).toEqual([])
  })
  test('400 for a summary that is not one', async () => {
    await subscribe()
    const auth = await bearer()
    for (const bad of [summary({ v: 2 }), summary({ games: -1 }), summary({ wins: 9 }), summary({ accuracy: 101 }), summary({ theme: 'bad-luck' }), summary({ line: 'x'.repeat(81) }), [], 'hi']) {
      expect((await call('POST', '/api/email/summary', { auth, body: bad })).status).toBe(400)
    }
    const huge = await handleEmail(
      new Request('https://chessc.kalandarov.uz/api/email/summary', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify({ ...summary(), pad: 'x'.repeat(5000) }) }),
      env,
      { now: NOW },
    )
    expect(huge.status).toBe(400)
    expect(rows()[0].lastSummaryJson).toBeNull()
  })
})

describe('cron', () => {
  type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> }
  let sent: Sent[]
  let status: number
  const fakeFetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) })
    return new Response(JSON.stringify({ id: 'email_1' }), { status })
  }) as unknown as typeof fetch
  const opts = (now = NOW) => ({ now, fetch: fakeFetch, sleep: async () => {} })

  async function subscriber(uid: string, summaryAt: number | null, lastSentAt: number | null = null, lang = 'en') {
    await subscribe({ uid, email: `${uid}@example.com` }, lang)
    if (summaryAt !== null) await call('POST', '/api/email/summary', { auth: await bearer({ uid, email: `${uid}@example.com` }, summaryAt), body: summary({ lang }), now: summaryAt })
    if (lastSentAt !== null) d1.sqlite.prepare('UPDATE subscriber SET lastSentAt = ? WHERE userId = ?').run(lastSentAt, uid)
  }

  beforeEach(() => {
    sent = []
    status = 200
  })

  test('without RESEND_API_KEY it logs and sends nothing', async () => {
    await subscriber('acct_a', NOW - DAY)
    expect(await sendWeekly(env, opts())).toMatchObject({ skipped: 'no_key', sent: 0 })
    expect(sent).toEqual([])
    expect(rows()[0].lastSentAt).toBeNull()
  })

  test('sends to subscribers with a fresh summary not sent this week, once', async () => {
    env.RESEND_API_KEY = 're_test'
    await subscriber('acct_fresh', NOW - DAY, null, 'uz')
    await subscriber('acct_lastweek', NOW - 2 * DAY, NOW - 7 * DAY)
    await subscriber('acct_stale', NOW - 9 * DAY)
    await subscriber('acct_nosummary', null)
    await subscriber('acct_sent', NOW - DAY, NOW - 2 * DAY)
    expect(await sendWeekly(env, opts())).toEqual({ sent: 2, failed: 0, due: 2 })
    expect(sent.map((s) => s.body.to)).toEqual([['acct_fresh@example.com'], ['acct_lastweek@example.com']])
    const first = sent[0]
    expect(first.url).toBe(RESEND_URL)
    expect(first.headers.authorization).toBe('Bearer re_test')
    expect(first.headers['idempotency-key']).toBe('weekly-acct_fresh-2026-12-14')
    expect(first.body.from).toBe('ChessC <coach@kalandarov.uz>')
    expect(first.body.subject).toBe('Haftang: 5 ta oʻyin')
    const token = rows().find((r) => r.userId === 'acct_fresh')!.unsubToken
    const link = `https://chessc.kalandarov.uz/api/email/unsubscribe?t=${token}`
    expect(first.body.headers).toEqual({ 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })
    expect(first.body.html).toContain(link)
    expect(first.body.text).toContain(link)
    expect(rows().filter((r) => r.lastSentAt === NOW).map((r) => r.userId)).toEqual(['acct_fresh', 'acct_lastweek'])
    // The hourly catch-up run the same morning finds nothing left.
    sent = []
    expect(await sendWeekly(env, opts(NOW + 3600_000))).toEqual({ sent: 0, failed: 0, due: 0 })
    expect(sent).toEqual([])
  })

  test('stops on 429 and leaves the rest for the next run; skips an address Resend refuses', async () => {
    env.RESEND_API_KEY = 're_test'
    await subscriber('acct_a', NOW - DAY)
    await subscriber('acct_b', NOW - DAY)
    status = 429
    expect(await sendWeekly(env, opts())).toMatchObject({ sent: 0, failed: 1, due: 2 })
    expect(sent).toHaveLength(1)
    expect(rows().every((r) => r.lastSentAt === null)).toBe(true)
    status = 422
    sent = []
    await sendWeekly(env, opts())
    expect(sent).toHaveLength(2)
    expect(rows().every((r) => r.lastSentAt === NOW)).toBe(true)
  })

  test('a run sends at most WEEKLY_MAX_PER_RUN', async () => {
    env.RESEND_API_KEY = 're_test'
    for (const id of ['acct_1', 'acct_2', 'acct_3']) await subscriber(id, NOW - DAY)
    expect(await sendWeekly({ ...env, WEEKLY_MAX_PER_RUN: '2' }, opts())).toMatchObject({ sent: 2, due: 2 })
    expect(await sendWeekly({ ...env, WEEKLY_MAX_PER_RUN: '2' }, opts())).toMatchObject({ sent: 1, due: 1 })
  })
})
