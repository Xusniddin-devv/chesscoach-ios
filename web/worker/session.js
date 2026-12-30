// POST /api/session: turns a Google or Apple ID token into the account's user id, the RevenueCat
// app user id that Coach Pro belongs to. The token is checked here with WebCrypto (RS256 against
// the provider's published keys, issuer, audience, expiry), so no auth library and no database:
// the user id is an HMAC of the provider's subject, the same on every browser and device.
// The answer also carries a session token (token.js) for the calls that need to know who asks.
import { signSessionToken } from './token.js'

/** @typedef {'google' | 'apple'} Provider */
/** @typedef {{ GOOGLE_CLIENT_ID?: string, APPLE_SERVICES_ID?: string, AUTH_SECRET?: string, DB?: any }} AuthEnv */

export const PROVIDERS = {
  google: {
    jwks: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['accounts.google.com', 'https://accounts.google.com'],
    audience: (/** @type {AuthEnv} */ env) => env.GOOGLE_CLIENT_ID ?? '',
  },
  apple: {
    jwks: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    audience: (/** @type {AuthEnv} */ env) => env.APPLE_SERVICES_ID ?? '',
  },
}

/** Clock skew allowed on exp and iat, in seconds. */
export const SKEW_S = 120
/** Keys are kept this long unless the response's max-age says otherwise. */
const JWKS_TTL_MS = 60 * 60 * 1000
/** An unknown kid refetches the keys at most this often (a rotation, not a flood). */
const JWKS_RETRY_MS = 60 * 1000
const USER_ID_LENGTH = 32

export class AuthError extends Error {
  /** @param {400 | 401 | 503} status @param {string} code */
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

/** @type {Map<string, { keys: Map<string, CryptoKey>, expires: number, fetched: number }>} */
const jwksCache = new Map()

/** Test hook: forget the cached keys. */
export function clearKeyCache() {
  jwksCache.clear()
}

const encoder = new TextEncoder()

/** @param {string} s */
function base64urlDecode(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new AuthError(400, 'malformed_token')
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/** @param {ArrayBuffer | Uint8Array} bytes */
export function base64urlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let bin = ''
  for (const b of arr) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** @param {string} part */
function decodeJson(part) {
  try {
    return JSON.parse(new TextDecoder().decode(base64urlDecode(part)))
  } catch (e) {
    if (e instanceof AuthError) throw e
    throw new AuthError(400, 'malformed_token')
  }
}

/** @param {Response} res */
function maxAgeMs(res) {
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')
  return m ? Math.min(Number(m[1]) * 1000, 24 * JWKS_TTL_MS) : JWKS_TTL_MS
}

/**
 * The provider's signing keys by kid, cached in module scope (one fetch per isolate and hour).
 * @param {string} url @param {typeof fetch} fetcher @param {number} now ms @param {boolean} [force]
 */
async function signingKeys(url, fetcher, now, force = false) {
  const cached = jwksCache.get(url)
  if (cached && !force && cached.expires > now) return cached.keys
  if (cached && force && now - cached.fetched < JWKS_RETRY_MS) return cached.keys
  const res = await fetcher(url)
  if (!res.ok) throw new AuthError(503, 'keys_unavailable')
  const body = /** @type {{ keys?: JsonWebKey[] }} */ (await res.json())
  /** @type {Map<string, CryptoKey>} */
  const keys = new Map()
  for (const jwk of body.keys ?? []) {
    const kid = /** @type {{ kid?: string }} */ (jwk).kid
    if (!kid || jwk.kty !== 'RSA') continue
    try {
      const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
      keys.set(kid, key)
    } catch {
      // A key we can't use (another algorithm) is skipped.
    }
  }
  jwksCache.set(url, { keys, expires: now + maxAgeMs(res), fetched: now })
  return keys
}

/**
 * Checks an ID token and returns its claims.
 * @param {Provider} provider @param {string} token @param {AuthEnv} env
 * @param {{ fetch?: typeof fetch, now?: number }} [opts] now in ms
 * @returns {Promise<Record<string, unknown> & { sub: string }>}
 */
export async function verifyIdToken(provider, token, env, opts = {}) {
  const config = PROVIDERS[provider]
  if (!config) throw new AuthError(400, 'unknown_provider')
  const audience = config.audience(env).trim()
  if (!audience) throw new AuthError(503, 'provider_not_configured')
  const fetcher = opts.fetch ?? fetch
  const now = opts.now ?? Date.now()

  const parts = typeof token === 'string' ? token.split('.') : []
  if (parts.length !== 3 || token.length > 8192) throw new AuthError(400, 'malformed_token')
  const [h, p, sig] = parts
  const header = decodeJson(h)
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AuthError(401, 'bad_algorithm')

  let keys = await signingKeys(config.jwks, fetcher, now)
  let key = keys.get(header.kid)
  if (!key) {
    keys = await signingKeys(config.jwks, fetcher, now, true)
    key = keys.get(header.kid)
  }
  if (!key) throw new AuthError(401, 'unknown_key')

  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64urlDecode(sig), encoder.encode(`${h}.${p}`))
  if (!ok) throw new AuthError(401, 'bad_signature')

  const claims = decodeJson(p)
  if (!config.issuers.includes(claims.iss)) throw new AuthError(401, 'bad_issuer')
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!aud.includes(audience)) throw new AuthError(401, 'bad_audience')
  const nowS = Math.floor(now / 1000)
  if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < nowS) throw new AuthError(401, 'expired')
  if (typeof claims.iat !== 'number' || claims.iat - SKEW_S > nowS) throw new AuthError(401, 'issued_in_future')
  if (typeof claims.sub !== 'string' || claims.sub === '') throw new AuthError(401, 'no_subject')
  return claims
}

/**
 * 'acct_' + base64url(HMAC-SHA256(secret, provider:sub)), cut to 32 characters: the same on
 * every device, unguessable without the secret.
 * @param {string} secret @param {Provider} provider @param {string} sub
 */
export async function accountUserId(secret, provider, sub) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${provider}:${sub}`))
  return `acct_${base64urlEncode(mac).slice(0, USER_ID_LENGTH)}`
}

/** @param {unknown} body @param {number} status */
function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * Remembers who signed in (account id, provider, checked email, first and last sign-in) so
 * support can look an account up by email. Never blocks or fails a sign-in.
 * @param {any} db @param {string} userId @param {string} provider @param {string | undefined} email @param {number} now
 */
export async function recordAccount(db, userId, provider, email, now) {
  if (!db) return
  try {
    await db
      .prepare(
        `INSERT INTO account (userId, provider, email, firstSeenAt, lastSeenAt) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT(userId) DO UPDATE SET email = COALESCE(?3, account.email), lastSeenAt = ?4`,
      )
      .bind(userId, provider, email ?? null, now)
      .run()
  } catch (e) {
    console.warn('[session] account not recorded', e)
  }
}

/**
 * The /api/session route.
 * @param {Request} request @param {AuthEnv} env @param {{ fetch?: typeof fetch, now?: number, waitUntil?: (p: Promise<unknown>) => void }} [opts]
 */
export async function handleSession(request, env, opts = {}) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  if (Number(request.headers.get('content-length') ?? 0) > 16_384) return json({ error: 'too_large' }, 400)
  /** @type {{ provider?: unknown, idToken?: unknown }} */
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const provider = body?.provider
  const idToken = body?.idToken
  if (provider !== 'google' && provider !== 'apple') return json({ error: 'unknown_provider' }, 400)
  if (typeof idToken !== 'string' || idToken === '') return json({ error: 'missing_token' }, 400)
  const secret = env.AUTH_SECRET ?? ''
  if (!secret) return json({ error: 'not_configured' }, 503)
  try {
    const claims = await verifyIdToken(provider, idToken, env, opts)
    const userId = await accountUserId(secret, provider, claims.sub)
    /** @type {{ userId: string, provider: Provider, email?: string, name?: string, token?: string, tokenExp?: number }} */
    const result = { userId, provider }
    if (typeof claims.email === 'string') result.email = claims.email
    if (typeof claims.name === 'string') result.name = claims.name
    // Only an address the provider has checked goes into the token (the weekly email's address).
    const verified = claims.email_verified !== false && claims.email_verified !== 'false'
    const session = await signSessionToken(secret, { uid: userId, email: verified ? result.email : undefined }, opts)
    result.token = session.token
    result.tokenExp = session.exp
    const saved = recordAccount(env.DB, userId, provider, verified ? result.email : undefined, opts.now ?? Date.now())
    if (opts.waitUntil) opts.waitUntil(saved)
    else await saved
    return json(result, 200)
  } catch (e) {
    if (e instanceof AuthError) return json({ error: e.code }, e.status)
    console.warn('[session] verify failed', e)
    return json({ error: 'invalid_token' }, 401)
  }
}
