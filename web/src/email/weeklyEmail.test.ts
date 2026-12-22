// The weekly-email switch against a fake worker: consent on, one summary a day, off deletes,
// an email-link unsubscribe turns the switch off, reset unsubscribes first.
import { beforeEach, describe, expect, test } from 'vitest'
import type { Account } from '../auth/account'
import type { WeeklySummary } from './summary'
import { WeeklyEmailStore } from './weeklyEmail'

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

const SUMMARY = { v: 1, games: 1, wins: 1, losses: 0, draws: 0, accuracy: 80, theme: null, puzzles: 0, rushBest: null, rating: null, ratingChange: null, streak: 1, line: null, lang: 'en' } as WeeklySummary

let requests: { method: string; path: string; auth: string | null; body: unknown }[]
let server: { subscribed: boolean; status?: number; offline?: boolean }
let day: string
let account: Account | undefined
let refreshed: unknown[]

function store() {
  const accounts = {
    get account() {
      return account
    },
    sessionToken: () => account?.token,
    refreshToken: (_id: string, token: unknown) => {
      refreshed.push(token)
    },
  }
  return new WeeklyEmailStore({
    fetch: (async (path: string, init: RequestInit = {}) => {
      if (server.offline) throw new TypeError('offline')
      const method = init.method ?? 'GET'
      requests.push({ method, path, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : undefined })
      const reply = (body: unknown, status = server.status ?? 200) => new Response(JSON.stringify({ ...(body as object), token: 'fresh', tokenExp: 9e9 }), { status })
      if (server.status && server.status !== 200) return reply({ error: 'x' })
      if (path === '/api/email/summary') return server.subscribed ? reply({ ok: true }) : reply({ error: 'not_subscribed' }, 404)
      if (method === 'PUT') server.subscribed = true
      if (method === 'DELETE') server.subscribed = false
      return reply({ subscribed: server.subscribed })
    }) as unknown as typeof fetch,
    accounts: accounts as never,
    summary: async (lang) => ({ ...SUMMARY, lang }),
    lang: () => 'uz',
    today: () => day,
  })
}

beforeEach(() => {
  g.localStorage = new MemoryStorage()
  requests = []
  refreshed = []
  server = { subscribed: false }
  day = '2026-12-14'
  account = { userId: 'acct_me', provider: 'google', email: 'me@example.com', token: 'tok', tokenExp: 9e9 }
})

describe('WeeklyEmailStore', () => {
  test('off by default; turning on gives consent with the language, then posts the week at once', async () => {
    const w = store()
    expect(w.on).toBe(false)
    expect(await w.enable()).toBe(true)
    expect(w.on).toBe(true)
    expect(requests.map((r) => [r.method, r.path, r.auth])).toEqual([
      ['PUT', '/api/email', 'Bearer tok'],
      ['POST', '/api/email/summary', 'Bearer tok'],
    ])
    expect(requests[0].body).toEqual({ consent: true, lang: 'uz' })
    expect(requests[1].body).toEqual({ ...SUMMARY, lang: 'uz' })
    expect(refreshed).toContain('fresh')
  })

  test('posts at most once a day, and only while on', async () => {
    const w = store()
    expect(await w.postIfDue()).toBe(false)
    expect(requests).toEqual([])
    await w.enable()
    requests = []
    expect(await w.postIfDue()).toBe(false)
    day = '2026-12-15'
    expect(await w.postIfDue()).toBe(true)
    expect(await w.postIfDue()).toBe(false)
    expect(requests.map((r) => r.path)).toEqual(['/api/email/summary'])
  })

  test('turning off deletes on the server and forgets the switch', async () => {
    const w = store()
    await w.enable()
    expect(await w.disable()).toBe(true)
    expect(server.subscribed).toBe(false)
    expect(w.on).toBe(false)
    expect(requests.at(-1)?.method).toBe('DELETE')
  })

  test('unsubscribed by the email link: the next summary gets 404 and the switch goes off', async () => {
    const w = store()
    await w.enable()
    server.subscribed = false
    day = '2026-12-15'
    expect(await w.postIfDue()).toBe(false)
    expect(w.on).toBe(false)
  })

  test('refresh follows the server', async () => {
    const w = store()
    server.subscribed = true
    await w.refresh()
    expect(w.on).toBe(true)
    server.subscribed = false
    await w.refresh()
    expect(w.on).toBe(false)
  })

  test('the switch belongs to the account that turned it on', async () => {
    const w = store()
    await w.enable()
    account = { userId: 'acct_other', provider: 'apple', token: 'tok2', tokenExp: 9e9 }
    expect(w.on).toBe(false)
  })

  test('without a session token: asks to sign in again, sends nothing', async () => {
    account = { userId: 'acct_me', provider: 'google' }
    const w = store()
    expect(w.needsSignIn).toBe(true)
    expect(await w.enable()).toBe(false)
    expect(w.error).toBe('signIn')
    expect(requests).toEqual([])
  })

  test('errors: no verified email, a refused token, offline', async () => {
    const w = store()
    server.status = 400
    expect(await w.enable()).toBe(false)
    expect(w.error).toBe('failed')
    server.status = 401
    await w.enable()
    expect(w.error).toBe('signIn')
    expect(w.showSignIn).toBe(true)
    // Signing in again brings a new token: the message goes.
    account = { ...account!, token: 'tok-new' }
    expect(w.error).toBeUndefined()
    expect(w.showSignIn).toBe(false)
    server.status = undefined
    server.offline = true
    await w.enable()
    expect(w.error).toBe('failed')
    expect(w.on).toBe(false)
    expect(w.busy).toBe(false)
  })

  test('reset unsubscribes first, and refuses to go on when that fails', async () => {
    const w = store()
    await w.enable()
    server.offline = true
    await expect(w.unsubscribeForReset()).rejects.toThrow()
    expect(w.on).toBe(true)
    server.offline = false
    await w.unsubscribeForReset()
    expect(server.subscribed).toBe(false)
    expect(w.on).toBe(false)
    // Not subscribed: nothing to ask the server.
    requests = []
    await w.unsubscribeForReset()
    expect(requests).toEqual([])
  })
})
