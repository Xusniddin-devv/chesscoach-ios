// /api/profile against SQLite with the real migrations and a fake clock (no network).
import { beforeEach, describe, expect, test } from 'vitest'
import { handleProfile, validateProfile } from './profile.js'
import { signSessionToken } from './token.js'
import { fakeD1, type FakeD1 } from './testing/fakeD1'

const NOW = Date.UTC(2026, 11, 19, 4, 0, 0)
const SECRET = 'test-secret'
const ME = { uid: 'acct_me', email: 'me@example.com' }

const setup = (extra: Record<string, unknown> = {}) => ({
  v: 1, platform: 'chesscom', username: 'magnus_fan', avatarURL: 'https://images.chesscomfiles.com/a.png',
  currentRating: 1240, goalRating: 1400, goalDate: '2027-03-19T04:00:00.000Z', puzzleRating: 1200,
  frequency: 'daily', focus: ['hanging-piece', 'allowed-fork'], ...extra,
})

let d1: FakeD1
let env: { DB: FakeD1; AUTH_SECRET: string }

beforeEach(() => {
  d1 = fakeD1()
  env = { DB: d1, AUTH_SECRET: SECRET }
})

async function bearer(who: { uid: string; email?: string } = ME) {
  return `Bearer ${(await signSessionToken(SECRET, who, { now: NOW })).token}`
}

async function call(method: string, { auth, body }: { auth?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {}
  if (auth) headers.authorization = auth
  if (body !== undefined) headers['content-type'] = 'application/json'
  const req = new Request('https://chessc.uz/api/profile', { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
  return handleProfile(req, env, { now: NOW })
}

describe('validateProfile', () => {
  test('keeps a good setup, drops unknown fields', () => {
    expect(validateProfile({ ...setup(), games: ['x'] })).toEqual(setup())
  })

  test('a new player has no platform and no username', () => {
    expect(validateProfile(setup({ platform: '', username: '', avatarURL: undefined }))).toMatchObject({ platform: '', username: '' })
    expect(validateProfile(setup({ platform: '', username: 'someone' }))).toBeUndefined()
  })

  test('rejects bad values', () => {
    for (const bad of [
      { v: 2 },
      { platform: 'fide' },
      { username: 'has space' },
      { username: '' },
      { currentRating: 1240.5 },
      { currentRating: 9000 },
      { avatarURL: 'http://insecure.example/a.png' },
      { goalDate: 'soon' },
      { frequency: 'hourly' },
      { focus: ['not-a-motif'] },
      { focus: 'hanging-piece' },
    ]) {
      expect(validateProfile(setup(bad)), JSON.stringify(bad)).toBeUndefined()
    }
  })
})

describe('/api/profile', () => {
  test('needs a good session token', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      expect((await call(method, { body: method === 'PUT' ? setup() : undefined })).status).toBe(401)
      const forged = `Bearer ${(await signSessionToken('another-secret', ME, { now: NOW })).token}`
      expect((await call(method, { auth: forged, body: method === 'PUT' ? setup() : undefined })).status).toBe(401)
    }
  })

  test('nothing saved yet: profile null', async () => {
    const res = await call('GET', { auth: await bearer() })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.profile).toBeNull()
    expect(typeof body.token).toBe('string')
  })

  test('save, read back, overwrite, delete', async () => {
    const auth = await bearer()
    expect((await call('PUT', { auth, body: setup() })).status).toBe(200)
    expect((await (await call('GET', { auth })).json()).profile).toEqual(setup())

    expect((await call('PUT', { auth, body: setup({ currentRating: 1300 }) })).status).toBe(200)
    const after = await (await call('GET', { auth })).json()
    expect(after.profile.currentRating).toBe(1300)
    expect(after.updatedAt).toBe(NOW)
    expect(d1.sqlite.prepare('SELECT COUNT(*) AS n FROM profile').get()).toEqual({ n: 1 })

    expect((await call('DELETE', { auth })).status).toBe(200)
    expect((await (await call('GET', { auth })).json()).profile).toBeNull()
  })

  test('accounts never see each other', async () => {
    await call('PUT', { auth: await bearer(), body: setup() })
    const other = await (await call('GET', { auth: await bearer({ uid: 'acct_other' }) })).json()
    expect(other.profile).toBeNull()
  })

  test('bad bodies change nothing', async () => {
    const auth = await bearer()
    expect((await call('PUT', { auth, body: '{not json' })).status).toBe(400)
    expect((await call('PUT', { auth, body: setup({ focus: ['nope'] }) })).status).toBe(400)
    expect((await call('PUT', { auth, body: setup({ username: 'x'.repeat(5000) }) })).status).toBe(400)
    expect(d1.sqlite.prepare('SELECT COUNT(*) AS n FROM profile').get()).toEqual({ n: 0 })
  })
})
