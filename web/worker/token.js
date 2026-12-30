// The session token: proof, on later API calls, that this browser signed in as this account.
// /api/session hands it out next to the user id; the client sends it as `Authorization: Bearer`.
// No database: it is `payload.signature`, the payload base64url JSON { uid, email?, exp } and the
// signature an HMAC-SHA256 with AUTH_SECRET over a fixed prefix and the payload (the prefix keeps
// it apart from the user-id HMAC in session.js, which signs `provider:sub`).
//
// It lives SESSION_TTL_S (30 days); every authenticated email call answers with a fresh one, so a
// player who opens the app now and then never has to sign in again, and one who stops does.
import { AuthError, base64urlEncode } from './session.js'

export const SESSION_TTL_S = 30 * 24 * 3600
const PREFIX = 'chessc-session.v1.'
const MAX_TOKEN = 1024
const encoder = new TextEncoder()

/** @typedef {{ uid: string, email?: string, exp: number }} SessionClaims */

/** @param {string} secret */
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

/** @param {string} s */
function decode(s) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new AuthError(401, 'bad_token')
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  } catch {
    throw new AuthError(401, 'bad_token')
  }
}

/**
 * A token for `uid` (and `email`, when the provider vouched for one), valid until now + ttl.
 * @param {string} secret @param {{ uid: string, email?: string }} who
 * @param {{ now?: number, ttlS?: number }} [opts] now in ms
 * @returns {Promise<{ token: string, exp: number }>} exp in seconds
 */
export async function signSessionToken(secret, who, opts = {}) {
  if (!secret) throw new AuthError(503, 'not_configured')
  const exp = Math.floor((opts.now ?? Date.now()) / 1000) + (opts.ttlS ?? SESSION_TTL_S)
  /** @type {SessionClaims} */
  const claims = { uid: who.uid, exp }
  if (who.email) claims.email = who.email
  const payload = base64urlEncode(encoder.encode(JSON.stringify(claims)))
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(PREFIX + payload))
  return { token: `${payload}.${base64urlEncode(sig)}`, exp }
}

/**
 * The claims of a good, unexpired token; AuthError(401) otherwise.
 * @param {string} secret @param {unknown} token @param {{ now?: number }} [opts]
 * @returns {Promise<SessionClaims>}
 */
export async function verifySessionToken(secret, token, opts = {}) {
  if (!secret) throw new AuthError(503, 'not_configured')
  if (typeof token !== 'string' || token.length > MAX_TOKEN) throw new AuthError(401, 'bad_token')
  const parts = token.split('.')
  if (parts.length !== 2) throw new AuthError(401, 'bad_token')
  const [payload, sig] = parts
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), decode(sig), encoder.encode(PREFIX + payload))
  if (!ok) throw new AuthError(401, 'bad_token')
  /** @type {Partial<SessionClaims>} */
  let claims
  try {
    claims = JSON.parse(new TextDecoder().decode(decode(payload)))
  } catch {
    throw new AuthError(401, 'bad_token')
  }
  if (typeof claims.uid !== 'string' || !claims.uid.startsWith('acct_')) throw new AuthError(401, 'bad_token')
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= (opts.now ?? Date.now())) throw new AuthError(401, 'expired')
  /** @type {SessionClaims} */
  const out = { uid: claims.uid, exp: claims.exp }
  if (typeof claims.email === 'string' && claims.email) out.email = claims.email
  return out
}

/**
 * The claims behind a request's `Authorization: Bearer <token>`.
 * @param {Request} request @param {string | undefined} secret @param {{ now?: number }} [opts]
 */
export async function requireSession(request, secret, opts = {}) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')
  if (!m) throw new AuthError(401, 'no_token')
  return verifySessionToken(secret ?? '', m[1], opts)
}
