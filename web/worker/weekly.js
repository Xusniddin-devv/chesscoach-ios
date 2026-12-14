// The opt-in weekly report by email. D1 table `subscriber` (migrations/0001_subscriber.sql):
// one row per signed-in account that turned it on in Settings; turning it off deletes the row.
//
//   GET    /api/email               is this account subscribed?          (Bearer session token)
//   PUT    /api/email               subscribe { consent: true, lang }    (Bearer)
//   DELETE /api/email               unsubscribe, the row is deleted      (Bearer)
//   POST   /api/email/summary       this week's numbers (summary.js)     (Bearer)
//   GET    /api/email/unsubscribe?t=   the email's link: deletes the row, shows a page
//   POST   /api/email/unsubscribe?t=   the same for mail apps (RFC 8058 one-click)
//
// Who asks comes only from the session token (token.js): the user id and the address the
// provider verified. Nothing the browser sends about itself is trusted.
//
// The cron (wrangler.jsonc, Mondays from 04:00 UTC, hourly until 11:00) sends one email to every
// subscriber with a summary from the last 8 days who got none in the last 6, through Resend. At
// most MAX_PER_RUN a run, one at a time (the free Workers plan allows 50 outgoing requests and
// 50 D1 queries per run; Resend's default rate is 2 a second), so the later runs finish a long
// list and retry what failed. Without RESEND_API_KEY the cron logs and sends nothing.
import { renderWeeklyEmail } from './email.js'
import { tr } from './email-strings.js'
import { LANGS, MAX_SUMMARY_BYTES, validateSummary } from './summary.js'
import { AuthError, base64urlEncode } from './session.js'
import { requireSession, signSessionToken } from './token.js'

/**
 * @typedef {{
 *   DB?: D1Like, AUTH_SECRET?: string, RESEND_API_KEY?: string,
 *   APP_URL?: string, EMAIL_FROM?: string, WEEKLY_MAX_PER_RUN?: string
 * }} EmailEnv
 * @typedef {{ prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown>, first<T>(): Promise<T | null>, all<T>(): Promise<{ results: T[] }> } } }} D1Like
 * @typedef {{ userId: string, email: string, lang: string, optedInAt: number, unsubToken: string,
 *   lastSummaryJson: string | null, lastSummaryAt: number | null, lastSentAt: number | null }} SubscriberRow
 * @typedef {{ now?: number, fetch?: typeof fetch, sleep?: (ms: number) => Promise<void> }} Opts
 */

export const RESEND_URL = 'https://api.resend.com/emails'
export const DEFAULT_FROM = 'ChessC <coach@kalandarov.uz>'
export const DEFAULT_APP_URL = 'https://chessc.kalandarov.uz'
const DAY = 24 * 3600 * 1000
/** A summary older than this sends nothing (the player stopped opening the app). */
export const SUMMARY_MAX_AGE = 8 * DAY
/** Sent less than this long ago = sent this week. */
export const RESEND_AFTER = 6 * DAY
export const MAX_PER_RUN = 40
const SEND_GAP_MS = 600
const UNSUB_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** @param {unknown} body @param {number} [status] */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** 32 random bytes, base64url (43 characters). */
export function newUnsubToken() {
  return base64urlEncode(crypto.getRandomValues(new Uint8Array(32)))
}

/** @param {EmailEnv} env */
const appUrl = (env) => (env.APP_URL || DEFAULT_APP_URL).replace(/\/$/, '')
/** @param {EmailEnv} env @param {string} token */
export const unsubscribeUrl = (env, token) => `${appUrl(env)}/api/email/unsubscribe?t=${token}`

/**
 * /api/email and /api/email/*.
 * @param {Request} request @param {EmailEnv} env @param {Opts} [opts]
 */
export async function handleEmail(request, env, opts = {}) {
  const url = new URL(request.url)
  const db = env.DB
  if (!db) return json({ error: 'not_configured' }, 503)
  if (url.pathname === '/api/email/unsubscribe') return unsubscribeLink(request, url, db)
  if (url.pathname !== '/api/email' && url.pathname !== '/api/email/summary') return json({ error: 'not_found' }, 404)
  const now = opts.now ?? Date.now()
  try {
    const who = await requireSession(request, env.AUTH_SECRET, { now })
    // Every good call slides the session on (token.js).
    const fresh = await signSessionToken(env.AUTH_SECRET ?? '', { uid: who.uid, email: who.email }, { now })
    const session = { token: fresh.token, tokenExp: fresh.exp }
    /** @type {SubscriberRow | null} */
    const row = await db.prepare('SELECT * FROM subscriber WHERE userId = ?1').bind(who.uid).first()

    if (url.pathname === '/api/email/summary') {
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
      const body = await readJson(request)
      const summary = validateSummary(body)
      if (!summary) return json({ error: 'bad_summary' }, 400)
      if (!row) return json({ error: 'not_subscribed', ...session }, 404)
      await db
        .prepare('UPDATE subscriber SET lastSummaryJson = ?2, lastSummaryAt = ?3, lang = ?4, email = COALESCE(?5, email) WHERE userId = ?1')
        .bind(who.uid, JSON.stringify(summary), now, summary.lang, who.email ?? null)
        .run()
      return json({ ok: true, ...session })
    }

    switch (request.method) {
      case 'GET':
        return json({ subscribed: !!row, email: row?.email ?? who.email ?? null, ...session })
      case 'PUT': {
        const body = /** @type {{ consent?: unknown, lang?: unknown } | undefined} */ (await readJson(request))
        if (body?.consent !== true) return json({ error: 'no_consent' }, 400)
        if (!who.email) return json({ error: 'no_email' }, 400)
        const lang = typeof body.lang === 'string' && LANGS.includes(body.lang) ? body.lang : 'en'
        await db
          .prepare(
            `INSERT INTO subscriber (userId, email, lang, optedInAt, unsubToken) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(userId) DO UPDATE SET email = excluded.email, lang = excluded.lang`,
          )
          .bind(who.uid, who.email, lang, now, newUnsubToken())
          .run()
        return json({ subscribed: true, email: who.email, ...session })
      }
      case 'DELETE':
        await db.prepare('DELETE FROM subscriber WHERE userId = ?1').bind(who.uid).run()
        return json({ subscribed: false, ...session })
      default:
        return json({ error: 'method_not_allowed' }, 405)
    }
  } catch (e) {
    if (e instanceof AuthError) return json({ error: e.code }, e.status)
    if (e instanceof BadBody) return json({ error: 'bad_json' }, 400)
    console.error('[email] request failed', e)
    return json({ error: 'server_error' }, 500)
  }
}

class BadBody extends Error {}

/** @param {Request} request */
async function readJson(request) {
  const text = await request.text()
  if (text.length > MAX_SUMMARY_BYTES) throw new BadBody()
  try {
    return JSON.parse(text)
  } catch {
    throw new BadBody()
  }
}

/** The language of an Accept-Language header we have, else English. @param {Request} request */
function requestLang(request) {
  for (const part of (request.headers.get('accept-language') ?? '').split(',')) {
    const base = part.trim().split(/[-;]/)[0].toLowerCase()
    if (LANGS.includes(base)) return base
  }
  return 'en'
}

/**
 * The email's unsubscribe link. Deletes the row; the page says so even when the row was already
 * gone (a second click, or a mail app's one-click POST first).
 * @param {Request} request @param {URL} url @param {D1Like} db
 */
async function unsubscribeLink(request, url, db) {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const token = url.searchParams.get('t') ?? ''
  if (!UNSUB_TOKEN.test(token)) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  let lang = requestLang(request)
  /** @type {{ lang: string } | null} */
  const row = await db.prepare('DELETE FROM subscriber WHERE unsubToken = ?1 RETURNING lang').bind(token).first()
  if (row && LANGS.includes(row.lang)) lang = row.lang
  if (request.method === 'POST') return new Response('Unsubscribed', { status: 200, headers: { 'cache-control': 'no-store' } })
  return new Response(unsubscribedPage(lang, `${url.origin}/`), {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' },
  })
}

/** The confirmation page, in the app's dark look. @param {string} lang @param {string} home */
export function unsubscribedPage(lang, home) {
  const e = (/** @type {string} */ s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
  const title = tr(lang, 'Weekly report turned off')
  return `<!DOCTYPE html>
<html lang="${e(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(title)} · ChessC</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#131516;color:#F2F3F2;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans','Noto Sans Devanagari',sans-serif}
main{max-width:420px;padding:32px 24px}
h1{font-size:24px;line-height:1.25;margin:0 0 12px}
p{margin:0 0 12px;color:#A9AEAD}
a{display:inline-block;margin-top:12px;padding:12px 22px;border-radius:12px;background:#FF6A1A;color:#131516;font-weight:700;text-decoration:none}
</style>
</head>
<body>
<main>
<h1>${e(title)}</h1>
<p>${e(tr(lang, 'No more weekly emails. Your email address and weekly numbers are deleted.'))}</p>
<p>${e(tr(lang, 'You can turn it on again in Settings.'))}</p>
<a href="${e(home)}">${e(tr(lang, 'Back to ChessC'))}</a>
</main>
</body>
</html>
`
}

/**
 * The cron: the week's emails. Returns what happened (tests, logs).
 * @param {EmailEnv} env @param {Opts} [opts]
 * @returns {Promise<{ skipped?: string, sent: number, failed: number, due: number }>}
 */
export async function sendWeekly(env, opts = {}) {
  if (!env.RESEND_API_KEY) {
    console.log('[weekly] RESEND_API_KEY is not set: no weekly emails sent')
    return { skipped: 'no_key', sent: 0, failed: 0, due: 0 }
  }
  if (!env.DB) {
    console.warn('[weekly] no DB binding: no weekly emails sent')
    return { skipped: 'no_db', sent: 0, failed: 0, due: 0 }
  }
  const now = opts.now ?? Date.now()
  const fetcher = opts.fetch ?? fetch
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const limit = Math.max(1, Math.min(500, Number(env.WEEKLY_MAX_PER_RUN) || MAX_PER_RUN))
  /** @type {{ results: SubscriberRow[] }} */
  const { results: due } = await env.DB.prepare(
    `SELECT * FROM subscriber WHERE lastSummaryAt >= ?1 AND (lastSentAt IS NULL OR lastSentAt < ?2)
     ORDER BY lastSentAt IS NOT NULL, lastSentAt, userId LIMIT ?3`,
  )
    .bind(now - SUMMARY_MAX_AGE, now - RESEND_AFTER, limit)
    .all()
  let sent = 0
  let failed = 0
  const week = new Date(now).toISOString().slice(0, 10)
  for (const [i, row] of due.entries()) {
    if (i > 0) await sleep(SEND_GAP_MS)
    let summary
    try {
      summary = validateSummary(JSON.parse(row.lastSummaryJson ?? 'null'))
    } catch {
      summary = undefined
    }
    if (!summary) {
      failed++
      continue
    }
    const unsub = unsubscribeUrl(env, row.unsubToken)
    const mail = renderWeeklyEmail({ summary: { ...summary, lang: LANGS.includes(row.lang) ? row.lang : summary.lang }, appUrl: `${appUrl(env)}/`, unsubscribeUrl: unsub })
    let res
    try {
      res = await fetcher(RESEND_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json',
          // A retried run can't send the same week twice.
          'idempotency-key': `weekly-${row.userId}-${week}`,
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM || DEFAULT_FROM,
          to: [row.email],
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        }),
      })
    } catch (e) {
      console.warn('[weekly] send failed', e)
      failed++
      continue
    }
    if (res.ok) {
      await env.DB.prepare('UPDATE subscriber SET lastSentAt = ?2 WHERE userId = ?1').bind(row.userId, now).run()
      sent++
      continue
    }
    failed++
    const detail = await res.text().catch(() => '')
    console.warn(`[weekly] Resend ${res.status}`, detail.slice(0, 300))
    // Too fast or out of quota: stop; the next run goes on.
    if (res.status === 429) break
    // An address Resend refuses won't work in an hour either: skip it this week.
    if (res.status === 422 || res.status === 400) {
      await env.DB.prepare('UPDATE subscriber SET lastSentAt = ?2 WHERE userId = ?1').bind(row.userId, now).run()
    }
  }
  console.log(`[weekly] due ${due.length}, sent ${sent}, failed ${failed}`)
  return { sent, failed, due: due.length }
}
