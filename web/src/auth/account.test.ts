// The account store against a fake worker and a recording purchase store.
import { beforeEach, describe, expect, test } from 'vitest'
import { AccountStore, loadAccount } from './account'

class MemoryStorage {
  private data = new Map<string, string>()
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
}

const g = globalThis as unknown as { localStorage: MemoryStorage }

let switched: (string | undefined)[]
let requests: { url: string; body: unknown }[]

function store(respond: () => Response) {
  return new AccountStore({
    fetch: (async (url: string, init?: RequestInit) => {
      requests.push({ url, body: JSON.parse(String(init?.body)) })
      return respond()
    }) as unknown as typeof fetch,
    switchUser: async (id) => {
      switched.push(id)
    },
  })
}

const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  g.localStorage = new MemoryStorage()
  switched = []
  requests = []
})

describe('AccountStore', () => {
  test('sign-in posts the token, saves the account and switches the purchase user', async () => {
    const a = store(ok({ userId: 'acct_123', provider: 'google', email: 'p@example.com', name: 'P' }))
    expect(await a.signIn('google', 'tok')).toBe(true)
    expect(requests).toEqual([{ url: '/api/session', body: { provider: 'google', idToken: 'tok' } }])
    expect(a.account).toEqual({ userId: 'acct_123', provider: 'google', email: 'p@example.com', name: 'P' })
    expect(loadAccount()).toEqual(a.account)
    expect(switched).toEqual(['acct_123'])
    expect(a.busy).toBe(false)
  })

  test("Apple's first-time name and email fill what the token lacks", async () => {
    const a = store(ok({ userId: 'acct_9', provider: 'apple' }))
    await a.signIn('apple', 'tok', { name: 'Ada L', email: 'x@privaterelay.appleid.com' })
    expect(a.account).toMatchObject({ provider: 'apple', name: 'Ada L', email: 'x@privaterelay.appleid.com' })
  })

  test('a refused token keeps the user signed out and says so', async () => {
    const a = store(() => new Response('{"error":"bad_audience"}', { status: 401 }))
    expect(await a.signIn('google', 'tok')).toBe(false)
    expect(a.account).toBeUndefined()
    expect(a.failed).toBe(true)
    expect(loadAccount()).toBeUndefined()
    expect(switched).toEqual([])
  })

  test('a response without an account id is a failure', async () => {
    const a = store(ok({ userId: 'someone' }))
    expect(await a.signIn('google', 'tok')).toBe(false)
    expect(a.account).toBeUndefined()
  })

  test('sign-out forgets the account and goes back to an anonymous user', async () => {
    const a = store(ok({ userId: 'acct_123', provider: 'google' }))
    await a.signIn('google', 'tok')
    await a.signOut()
    expect(a.account).toBeUndefined()
    expect(loadAccount()).toBeUndefined()
    expect(switched).toEqual(['acct_123', undefined])
  })

  test('a broken saved account is ignored', () => {
    g.localStorage.setItem('chessc.account', '{"userId":"x","provider":"google"}')
    expect(loadAccount()).toBeUndefined()
    g.localStorage.setItem('chessc.account', 'not json')
    expect(loadAccount()).toBeUndefined()
  })

  test('keeps the session token, uses it while it is good and takes a fresher one', async () => {
    const now = Date.UTC(2026, 11, 14)
    const exp = now / 1000 + 3600
    const a = store(ok({ userId: 'acct_123', provider: 'google', email: 'p@example.com', token: 'tok1', tokenExp: exp }))
    await a.signIn('google', 'id')
    expect(loadAccount()).toMatchObject({ token: 'tok1', tokenExp: exp })
    expect(a.sessionToken(now)).toBe('tok1')
    expect(a.sessionToken(exp * 1000)).toBeUndefined()
    a.refreshToken('acct_other', 'tokX', exp + 99)
    a.refreshToken('acct_123', 'tokOld', exp - 1)
    expect(a.account?.token).toBe('tok1')
    a.refreshToken('acct_123', 'tok2', exp + 99)
    expect(loadAccount()).toMatchObject({ userId: 'acct_123', token: 'tok2', tokenExp: exp + 99 })
  })
})
