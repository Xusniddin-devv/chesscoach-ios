// The session token: signed with AUTH_SECRET, carries the user id and email, expires.
import { describe, expect, test } from 'vitest'
import { base64urlEncode } from './session.js'
import { requireSession, SESSION_TTL_S, signSessionToken, verifySessionToken } from './token.js'

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0)
const who = { uid: 'acct_abc', email: 'p@example.com' }

describe('session token', () => {
  test('round-trips the user id and email until it expires', async () => {
    const { token, exp } = await signSessionToken('s', who, { now: NOW })
    expect(exp).toBe(NOW / 1000 + SESSION_TTL_S)
    expect(await verifySessionToken('s', token, { now: NOW + 1000 })).toEqual({ ...who, exp })
    await expect(verifySessionToken('s', token, { now: exp * 1000 })).rejects.toMatchObject({ status: 401, code: 'expired' })
  })
  test('a token without an email has none', async () => {
    const { token } = await signSessionToken('s', { uid: 'acct_x' }, { now: NOW })
    expect((await verifySessionToken('s', token, { now: NOW })).email).toBeUndefined()
  })
  test('another secret, a changed payload or junk is refused', async () => {
    const { token } = await signSessionToken('s', who, { now: NOW })
    await expect(verifySessionToken('other', token, { now: NOW })).rejects.toMatchObject({ code: 'bad_token' })
    const [, sig] = token.split('.')
    const forged = base64urlEncode(new TextEncoder().encode(JSON.stringify({ uid: 'acct_someone_else', email: 'x@y.z', exp: NOW / 1000 + 99 })))
    await expect(verifySessionToken('s', `${forged}.${sig}`, { now: NOW })).rejects.toMatchObject({ code: 'bad_token' })
    for (const junk of ['', 'a', 'a.b.c', 'a!.b', 42, null, 'x'.repeat(2000)]) {
      await expect(verifySessionToken('s', junk, { now: NOW })).rejects.toMatchObject({ status: 401 })
    }
  })
  test('needs a secret', async () => {
    await expect(signSessionToken('', who)).rejects.toMatchObject({ status: 503 })
    await expect(verifySessionToken('', 'a.b')).rejects.toMatchObject({ status: 503 })
  })
  test('requireSession reads the Bearer header', async () => {
    const { token } = await signSessionToken('s', who, { now: NOW })
    const req = (h?: string) => new Request('https://x/api/email', { headers: h ? { authorization: h } : {} })
    expect((await requireSession(req(`Bearer ${token}`), 's', { now: NOW })).uid).toBe('acct_abc')
    await expect(requireSession(req(), 's', { now: NOW })).rejects.toMatchObject({ code: 'no_token' })
    await expect(requireSession(req(`Basic ${token}`), 's', { now: NOW })).rejects.toMatchObject({ code: 'no_token' })
  })
})
