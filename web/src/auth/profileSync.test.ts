import { describe, expect, test } from 'vitest'
import { parseCloudProfile, ProfileSync, type CloudProfile, type LocalProfile } from './profileSync'

const SETUP: CloudProfile = {
  v: 1, platform: 'lichess', username: 'knightowl', currentRating: 1500, goalRating: 1700,
  goalDate: '2027-03-19T00:00:00.000Z', puzzleRating: 1500, frequency: 'weekends', focus: ['allowed-fork'],
}

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

function harness(opts: { local?: CloudProfile; cloud?: CloudProfile | null; status?: number; signedIn?: boolean; day?: string } = {}) {
  let local = opts.local
  let cloud: CloudProfile | null = opts.cloud ?? null
  const calls: string[] = []
  const restored: CloudProfile[] = []
  const storage = memoryStorage()
  let day = opts.day ?? '2026-12-19'
  const localProfile: LocalProfile = {
    read: async () => local,
    restore: async (p) => {
      restored.push(p)
      local = p
    },
  }
  const fetch = (async (_url: string, init: RequestInit) => {
    const method = init.method ?? 'GET'
    calls.push(method)
    const status = opts.status ?? 200
    if (status !== 200) return new Response(JSON.stringify({ error: 'x' }), { status })
    if (method === 'PUT') cloud = JSON.parse(String(init.body)) as CloudProfile
    if (method === 'DELETE') cloud = null
    return new Response(JSON.stringify({ profile: method === 'GET' ? cloud : undefined, ok: true, token: 'fresh', tokenExp: 9e9 }), { status: 200 })
  }) as typeof globalThis.fetch
  const signedIn = opts.signedIn ?? true
  const refreshed: unknown[] = []
  const sync = new ProfileSync({
    fetch,
    accounts: {
      account: signedIn ? { userId: 'acct_me', provider: 'google' } : undefined,
      sessionToken: () => (signedIn ? 'tok' : undefined),
      refreshToken: (_u, token) => void refreshed.push(token),
    },
    local: localProfile,
    today: () => day,
    storage: () => storage,
  })
  return { sync, calls, restored, refreshed, cloud: () => cloud, setDay: (d: string) => (day = d) }
}

describe('afterSignIn', () => {
  test('a browser with nothing set up takes the account’s setup', async () => {
    const h = harness({ cloud: SETUP })
    expect(await h.sync.afterSignIn()).toBe('restored')
    expect(h.restored).toEqual([SETUP])
    expect(h.calls).toEqual(['GET'])
    expect(h.refreshed).toContain('fresh')
  })

  test('the account has no setup yet: onboarding goes on', async () => {
    const h = harness({ cloud: null })
    expect(await h.sync.afterSignIn()).toBe('none')
    expect(h.restored).toEqual([])
  })

  test('a browser already set up keeps its own and sends it up', async () => {
    const mine = { ...SETUP, currentRating: 1600 }
    const h = harness({ local: mine, cloud: SETUP })
    expect(await h.sync.afterSignIn()).toBe('saved')
    expect(h.restored).toEqual([])
    expect(h.cloud()).toEqual(mine)
  })

  test('server trouble is a failure, nothing restored', async () => {
    const h = harness({ cloud: SETUP, status: 500 })
    expect(await h.sync.afterSignIn()).toBe('failed')
    expect(h.restored).toEqual([])
  })
})

describe('pushIfDue', () => {
  test('once a day per account', async () => {
    const h = harness({ local: SETUP })
    expect(await h.sync.pushIfDue()).toBe(true)
    expect(await h.sync.pushIfDue()).toBe(false)
    h.setDay('2026-12-20')
    expect(await h.sync.pushIfDue()).toBe(true)
    expect(h.calls).toEqual(['PUT', 'PUT'])
  })

  test('nothing without an account or a setup', async () => {
    expect(await harness({ local: SETUP, signedIn: false }).sync.pushIfDue()).toBe(false)
    const h = harness({})
    expect(await h.sync.pushIfDue()).toBe(false)
    expect(h.calls).toEqual([])
  })
})

describe('forgetForReset', () => {
  test('deletes the account’s copy', async () => {
    const h = harness({ cloud: SETUP })
    await h.sync.forgetForReset()
    expect(h.cloud()).toBeNull()
  })

  test('throws when the server can’t be told (Reset stops)', async () => {
    await expect(harness({ cloud: SETUP, status: 500 }).sync.forgetForReset()).rejects.toThrow()
  })

  test('signed out: nothing to tell', async () => {
    const h = harness({ signedIn: false })
    await h.sync.forgetForReset()
    expect(h.calls).toEqual([])
  })
})

describe('parseCloudProfile', () => {
  test('drops unknown motifs, refuses other versions', () => {
    expect(parseCloudProfile({ ...SETUP, focus: ['allowed-fork', 'future-motif'] })?.focus).toEqual(['allowed-fork'])
    expect(parseCloudProfile({ ...SETUP, v: 2 })).toBeUndefined()
    expect(parseCloudProfile(null)).toBeUndefined()
  })
})
