// The coach's setup saved per signed-in account. D1 table `profile` (migrations/0003_profile.sql).
// A browser that signs in with nothing stored (a new device, a private window, Safari dropping
// the site's storage after a week away) gets the setup back and skips onboarding.
//
//   GET    /api/profile   the saved setup, or { profile: null }   (Bearer session token)
//   PUT    /api/profile   save this setup (validateProfile)        (Bearer)
//   DELETE /api/profile   forget it (Settings › Reset)             (Bearer)
//
// Who asks comes only from the session token (token.js). Only the fields below are kept: the
// linked chess.com / Lichess name and avatar, ratings, the goal, the plan's focus and how often
// the player plays. No games, no moves.
import { AuthError } from './session.js'
import { requireSession, signSessionToken } from './token.js'

/** @typedef {{ prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown>, first<T>(): Promise<T | null> } } }} D1Like */
/** @typedef {{ DB?: D1Like, AUTH_SECRET?: string }} ProfileEnv */
/**
 * @typedef {{
 *   v: 1, platform: '' | 'chesscom' | 'lichess', username: string, avatarURL?: string,
 *   currentRating: number, goalRating?: number, goalDate?: string, puzzleRating?: number,
 *   frequency?: 'daily' | 'fewTimesAWeek' | 'weekends', focus: string[]
 * }} CloudProfile
 */

export const MAX_PROFILE_BYTES = 4096
const MOTIFS = ['allowed-mate', 'missed-mate', 'hanging-piece', 'allowed-fork', 'missed-capture', 'opening-principle']
const FREQUENCIES = ['daily', 'fewTimesAWeek', 'weekends']
const USERNAME = /^[A-Za-z0-9_-]{1,50}$/

/** @param {unknown} x */
const rating = (x) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 4000

/**
 * The setup as stored, or undefined when anything is off.
 * @param {unknown} body @returns {CloudProfile | undefined}
 */
export function validateProfile(body) {
  const b = /** @type {Record<string, unknown> | null} */ (body)
  if (!b || typeof b !== 'object' || b.v !== 1) return undefined
  const platform = b.platform
  if (platform !== '' && platform !== 'chesscom' && platform !== 'lichess') return undefined
  const username = b.username
  if (typeof username !== 'string' || (platform === '' ? username !== '' : !USERNAME.test(username))) return undefined
  if (!rating(b.currentRating)) return undefined
  if (!Array.isArray(b.focus) || b.focus.length > MOTIFS.length || !b.focus.every((m) => MOTIFS.includes(m))) return undefined
  /** @type {CloudProfile} */
  const out = { v: 1, platform, username, currentRating: /** @type {number} */ (b.currentRating), focus: /** @type {string[]} */ ([...new Set(b.focus)]) }
  if (b.avatarURL !== undefined) {
    if (typeof b.avatarURL !== 'string' || b.avatarURL.length > 500 || !/^https:\/\/\S+$/.test(b.avatarURL)) return undefined
    out.avatarURL = b.avatarURL
  }
  if (b.goalRating !== undefined) {
    if (!rating(b.goalRating)) return undefined
    out.goalRating = /** @type {number} */ (b.goalRating)
  }
  if (b.goalDate !== undefined) {
    if (typeof b.goalDate !== 'string' || b.goalDate.length > 40 || Number.isNaN(Date.parse(b.goalDate))) return undefined
    out.goalDate = new Date(b.goalDate).toISOString()
  }
  if (b.puzzleRating !== undefined) {
    if (!rating(b.puzzleRating)) return undefined
    out.puzzleRating = /** @type {number} */ (b.puzzleRating)
  }
  if (b.frequency !== undefined) {
    if (typeof b.frequency !== 'string' || !FREQUENCIES.includes(b.frequency)) return undefined
    out.frequency = /** @type {CloudProfile['frequency']} */ (b.frequency)
  }
  return out
}

/** @param {unknown} body @param {number} [status] */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * /api/profile.
 * @param {Request} request @param {ProfileEnv} env @param {{ now?: number }} [opts]
 */
export async function handleProfile(request, env, opts = {}) {
  const db = env.DB
  if (!db) return json({ error: 'not_configured' }, 503)
  const now = opts.now ?? Date.now()
  try {
    const who = await requireSession(request, env.AUTH_SECRET, { now })
    // Every good call slides the session on (token.js).
    const fresh = await signSessionToken(env.AUTH_SECRET ?? '', { uid: who.uid, email: who.email }, { now })
    const session = { token: fresh.token, tokenExp: fresh.exp }
    switch (request.method) {
      case 'GET': {
        /** @type {{ json: string, updatedAt: number } | null} */
        const row = await db.prepare('SELECT json, updatedAt FROM profile WHERE userId = ?1').bind(who.uid).first()
        let profile = null
        try {
          profile = row ? validateProfile(JSON.parse(row.json)) ?? null : null
        } catch {
          profile = null
        }
        return json({ profile, updatedAt: profile ? row?.updatedAt : null, ...session })
      }
      case 'PUT': {
        const text = await request.text()
        if (text.length > MAX_PROFILE_BYTES) return json({ error: 'too_large' }, 400)
        let body
        try {
          body = JSON.parse(text)
        } catch {
          return json({ error: 'bad_json' }, 400)
        }
        const profile = validateProfile(body)
        if (!profile) return json({ error: 'bad_profile' }, 400)
        await db
          .prepare(
            `INSERT INTO profile (userId, json, updatedAt) VALUES (?1, ?2, ?3)
             ON CONFLICT(userId) DO UPDATE SET json = excluded.json, updatedAt = excluded.updatedAt`,
          )
          .bind(who.uid, JSON.stringify(profile), now)
          .run()
        return json({ ok: true, ...session })
      }
      case 'DELETE':
        await db.prepare('DELETE FROM profile WHERE userId = ?1').bind(who.uid).run()
        return json({ ok: true, ...session })
      default:
        return json({ error: 'method_not_allowed' }, 405)
    }
  } catch (e) {
    if (e instanceof AuthError) return json({ error: e.code }, e.status)
    console.warn('[profile] failed', e)
    return json({ error: 'failed' }, 500)
  }
}
