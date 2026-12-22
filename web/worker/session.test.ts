// The sign-in endpoint against a locally made RSA key standing in for Google's and Apple's.
import { beforeEach, describe, expect, test } from 'vitest'
import { accountUserId, base64urlEncode, clearKeyCache, handleSession, verifyIdToken } from './session.js'
import { fakeD1, type FakeD1 } from './testing/fakeD1'
import { SESSION_TTL_S, verifySessionToken } from './token.js'

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0)
const nowS = Math.floor(NOW / 1000)
const env = { GOOGLE_CLIENT_ID: 'web-client.apps.googleusercontent.com', APPLE_SERVICES_ID: 'uz.kalandarov.chessc.web', AUTH_SECRET: 'test-secret' }

const enc = (o: unknown) => base64urlEncode(new TextEncoder().encode(JSON.stringify(o)))

async function rsaPair() {
  return crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
}

let keys: CryptoKeyPair
let other: CryptoKeyPair
let fetches: string[]
let jwks: JsonWebKey[]

const fakeFetch = (async (url: string) => {
  fetches.push(url)
  return new Response(JSON.stringify({ keys: jwks }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' } })
}) as unknown as typeof fetch

async function sign(claims: Record<string, unknown>, { kid = 'k1', key = keys.privateKey, alg = 'RS256' } = {}) {
  const head = enc({ alg, kid, typ: 'JWT' })
  const body = enc(claims)
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`))
  return `${head}.${body}.${base64urlEncode(sig)}`
}

const google = (extra: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: env.GOOGLE_CLIENT_ID,
  sub: '1234567890',
  email: 'player@example.com',
  name: 'Ada Player',
  iat: nowS - 10,
  exp: nowS + 3600,
  ...extra,
})
const apple = (extra: Record<string, unknown> = {}) => ({
  iss: 'https://appleid.apple.com',
  aud: env.APPLE_SERVICES_ID,
  sub: '001234.abcdef.1234',
  email: 'xyz@privaterelay.appleid.com',
  iat: nowS - 10,
  exp: nowS + 600,
  ...extra,
})

const opts = () => ({ fetch: fakeFetch, now: NOW })

beforeEach(async () => {
  clearKeyCache()
  fetches = []
  keys ??= await rsaPair()
  other ??= await rsaPair()
  const pub = await crypto.subtle.exportKey('jwk', keys.publicKey)
  jwks = [{ ...pub, kid: 'k1', alg: 'RS256', use: 'sig' } as JsonWebKey]
})

describe('verifyIdToken', () => {
  test('accepts a Google token, both issuer spellings', async () => {
    expect((await verifyIdToken('google', await sign(google()), env, opts())).sub).toBe('1234567890')
    expect((await verifyIdToken('google', await sign(google({ iss: 'accounts.google.com' })), env, opts())).sub).toBe('1234567890')
    expect(fetches).toEqual(['https://www.googleapis.com/oauth2/v3/certs'])
  })
  test('accepts an Apple token from Apple keys', async () => {
    const claims = await verifyIdToken('apple', await sign(apple()), env, opts())
    expect(claims.sub).toBe('001234.abcdef.1234')
    expect(fetches).toEqual(['https://appleid.apple.com/auth/keys'])
  })
  test('caches keys in module scope', async () => {
    await verifyIdToken('google', await sign(google()), env, opts())
    await verifyIdToken('google', await sign(google()), env, opts())
    expect(fetches).toHaveLength(1)
  })
  test('refetches once for an unknown kid (key rotation)', async () => {
    await verifyIdToken('google', await sign(google()), env, opts())
    const pub = await crypto.subtle.exportKey('jwk', other.publicKey)
    jwks = [{ ...pub, kid: 'k2' } as JsonWebKey]
    // Within a minute of the last fetch: no new fetch, so the new kid is unknown.
    await expect(verifyIdToken('google', await sign(google(), { kid: 'k2', key: other.privateKey }), env, opts())).rejects.toMatchObject({ code: 'unknown_key' })
    const later = { fetch: fakeFetch, now: NOW + 2 * 60_000 }
    const claims = await verifyIdToken('google', await sign(google({ iat: nowS + 100, exp: nowS + 3700 }), { kid: 'k2', key: other.privateKey }), env, later)
    expect(claims.sub).toBe('1234567890')
    expect(fetches).toHaveLength(2)
  })
  test('rejects a wrong signature, issuer, audience, expiry or algorithm', async () => {
    const reject = async (token: string, code: string, provider: 'google' | 'apple' = 'google') =>
      expect(verifyIdToken(provider, token, env, opts())).rejects.toMatchObject({ code })
    await reject(await sign(google(), { key: other.privateKey }), 'bad_signature')
    await reject(await sign(google({ iss: 'https://evil.example' })), 'bad_issuer')
    await reject(await sign(google({ aud: 'someone-else' })), 'bad_audience')
    await reject(await sign(apple({ aud: env.GOOGLE_CLIENT_ID })), 'bad_audience', 'apple')
    await reject(await sign(google({ iss: 'https://appleid.apple.com' })), 'bad_issuer')
    await reject(await sign(google({ exp: nowS - 200 })), 'expired')
    await reject(await sign(google({ iat: nowS + 600 })), 'issued_in_future')
    await reject(await sign(google({ sub: '' })), 'no_subject')
    await reject(await sign(google(), { alg: 'HS256' }), 'bad_algorithm')
    await reject('not-a-token', 'malformed_token')
    // A tampered payload with the original signature.
    const [h, , s] = (await sign(google())).split('.')
    await reject(`${h}.${enc(google({ sub: 'attacker' }))}.${s}`, 'bad_signature')
  })
  test('allows a little clock skew', async () => {
    await expect(verifyIdToken('google', await sign(google({ exp: nowS - 30, iat: nowS + 30 })), env, opts())).resolves.toBeTruthy()
  })
  test('a provider without its id configured is off', async () => {
    await expect(verifyIdToken('apple', await sign(apple()), { ...env, APPLE_SERVICES_ID: '' }, opts())).rejects.toMatchObject({ status: 503 })
  })
})

describe('accountUserId', () => {
  test('deterministic, per provider, per secret', async () => {
    const a = await accountUserId('s', 'google', '1')
    expect(a).toMatch(/^acct_[A-Za-z0-9_-]{32}$/)
    expect(await accountUserId('s', 'google', '1')).toBe(a)
    expect(await accountUserId('s', 'apple', '1')).not.toBe(a)
    expect(await accountUserId('s2', 'google', '1')).not.toBe(a)
  })
})

describe('account record', () => {
  const post = (body: unknown) =>
    new Request('https://chessc.uz/api/session', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  const accounts = (d1: FakeD1) => d1.sqlite.prepare('SELECT * FROM account').all() as Record<string, unknown>[]

  test('each sign-in records the account id, provider and checked email; later ones only move lastSeenAt', async () => {
    const d1 = fakeD1()
    const withDb = { ...env, DB: d1 }
    await handleSession(post({ provider: 'google', idToken: await sign(google({ email_verified: true })) }), withDb, opts())
    await handleSession(post({ provider: 'google', idToken: await sign(google({ email_verified: true })) }), withDb, { fetch: fakeFetch, now: NOW + 1000 })
    const userId = await accountUserId('test-secret', 'google', '1234567890')
    expect(accounts(d1)).toEqual([{ userId, provider: 'google', email: 'player@example.com', firstSeenAt: NOW, lastSeenAt: NOW + 1000 }])
  })
  test("an unchecked address isn't stored", async () => {
    const d1 = fakeD1()
    await handleSession(post({ provider: 'apple', idToken: await sign(apple({ email_verified: 'false' })) }), { ...env, DB: d1 }, opts())
    expect(accounts(d1)[0].email).toBeNull()
  })
  test('a failing database never blocks sign-in', async () => {
    const broken = { prepare: () => { throw new Error('down') } }
    const res = await handleSession(post({ provider: 'google', idToken: await sign(google({ email_verified: true })) }), { ...env, DB: broken }, opts())
    expect(res.status).toBe(200)
  })
})

describe('handleSession', () => {
  const post = (body: unknown, method = 'POST') =>
    new Request('https://chessc.kalandarov.uz/api/session', { method, body: method === 'POST' ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } })

  test('returns the user id, email, name and a session token, uncached', async () => {
    const res = await handleSession(post({ provider: 'google', idToken: await sign(google({ email_verified: true })) }), env, opts())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const { token, tokenExp, ...body } = await res.json()
    const userId = await accountUserId('test-secret', 'google', '1234567890')
    expect(body).toEqual({ userId, provider: 'google', email: 'player@example.com', name: 'Ada Player' })
    expect(tokenExp).toBe(nowS + SESSION_TTL_S)
    expect(await verifySessionToken('test-secret', token, { now: NOW })).toEqual({ uid: userId, email: 'player@example.com', exp: tokenExp })
  })
  test("an address the provider hasn't verified stays out of the token", async () => {
    const res = await handleSession(post({ provider: 'apple', idToken: await sign(apple({ email_verified: 'false' })) }), env, opts())
    const { token, email } = await res.json()
    expect(email).toBe('xyz@privaterelay.appleid.com')
    expect((await verifySessionToken('test-secret', token, { now: NOW })).email).toBeUndefined()
  })
  test('400 for a bad request, 401 for a bad token, 503 without a secret', async () => {
    expect((await handleSession(post({ provider: 'github', idToken: 'x' }), env, opts())).status).toBe(400)
    expect((await handleSession(post({ provider: 'google' }), env, opts())).status).toBe(400)
    expect((await handleSession(post({ provider: 'google', idToken: 'a.b' }), env, opts())).status).toBe(400)
    const bad = await handleSession(post({ provider: 'google', idToken: await sign(google({ aud: 'x' })) }), env, opts())
    expect(bad.status).toBe(401)
    expect(await bad.json()).toEqual({ error: 'bad_audience' })
    expect((await handleSession(post({ provider: 'google', idToken: await sign(google()) }), { ...env, AUTH_SECRET: '' }, opts())).status).toBe(503)
    expect((await handleSession(post(undefined, 'GET'), env, opts())).status).toBe(405)
  })
})
