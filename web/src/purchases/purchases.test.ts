// Launch price, launch routing and the purchase store against a fake RevenueCat.
import { beforeEach, describe, expect, test } from 'vitest'
import { canFallBack, onboardingEndsOnPaywall, paywallClosable, resolveLaunchRoute } from './LaunchRoute'
import { formatMicros, LAUNCH_ENDS, launchEndLabel, percentOff, regularLifetimeMicros } from './LaunchOffer'
import { PurchaseStore } from './store'
import { PurchaseFailure, type CustomerFacts, type PurchasesBackend, type StorePrice } from './types'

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
  clear() {
    this.data.clear()
  }
}

const g = globalThis as unknown as { localStorage: MemoryStorage; sessionStorage: MemoryStorage }

beforeEach(() => {
  g.localStorage = new MemoryStorage()
  g.sessionStorage = new MemoryStorage()
})

const usd: StorePrice = { formatted: '$6.79', amountMicros: 6_790_000, currency: 'USD' }

class FakeBackend implements PurchasesBackend {
  facts: CustomerFacts = { pro: false }
  price: StorePrice | undefined = usd
  failInfo = false
  failPrice = false
  buy: () => Promise<{ facts: CustomerFacts; redeemUrl?: string }> = async () => ({
    facts: { pro: true, membership: { kind: 'lifetime' } },
    redeemUrl: 'https://pay.rev.cat/redeem/abc',
  })
  async customerInfo() {
    if (this.failInfo) throw new Error('offline')
    return this.facts
  }
  async lifetimePrice() {
    if (this.failPrice) throw new Error('offline')
    return this.price
  }
  purchase() {
    return this.buy()
  }
}

async function started(backend: FakeBackend, configured = true): Promise<PurchaseStore> {
  const store = new PurchaseStore()
  await store.start({ configured, backend: () => backend, generateId: async () => '$RCAnonymousID:fromsdk' })
  return store
}

describe('LaunchOffer', () => {
  const before = LAUNCH_ENDS - 1
  test('crossed-out price only for the USD launch price, before the end', () => {
    expect(regularLifetimeMicros(6_790_000, 'USD', before)).toBe(29_990_000)
    expect(regularLifetimeMicros(6_790_000, 'usd', before)).toBe(29_990_000)
    expect(regularLifetimeMicros(6_790_000, 'USD', LAUNCH_ENDS)).toBeUndefined()
    expect(regularLifetimeMicros(7_990_000, 'USD', before)).toBeUndefined()
    expect(regularLifetimeMicros(6_790_000, 'EUR', before)).toBeUndefined()
  })
  test('percent off rounds down', () => {
    expect(percentOff(6_790_000, 29_990_000)).toBe(77)
    expect(percentOff(29_990_000, 29_990_000)).toBeUndefined()
  })
  test('end label is 1 February in California', () => {
    expect(launchEndLabel('en')).toBe('Feb 1')
    expect(formatMicros(29_990_000, 'USD', 'en')).toBe('$29.99')
  })
})

describe('LaunchRoute', () => {
  test('hard paywall when configured, tabs without a key', () => {
    const base = { onboarded: true, configured: true, freeFallback: false }
    expect(resolveLaunchRoute({ ...base, status: 'free' })).toBe('paywall')
    expect(resolveLaunchRoute({ ...base, status: 'unknown' })).toBe('checking')
    expect(resolveLaunchRoute({ ...base, status: 'pro' })).toBe('tabs')
    expect(resolveLaunchRoute({ ...base, status: 'free', freeFallback: true })).toBe('tabs')
    expect(resolveLaunchRoute({ ...base, status: 'free', configured: false })).toBe('tabs')
    expect(resolveLaunchRoute({ ...base, status: 'pro', onboarded: false })).toBe('onboarding')
  })
  test('onboarding ends on the paywall only when there is something to sell', () => {
    expect(onboardingEndsOnPaywall({ configured: true, isPro: false, reimport: false })).toBe(true)
    expect(onboardingEndsOnPaywall({ configured: false, isPro: false, reimport: false })).toBe(false)
    expect(onboardingEndsOnPaywall({ configured: true, isPro: true, reimport: false })).toBe(false)
    expect(onboardingEndsOnPaywall({ configured: true, isPro: false, reimport: true })).toBe(false)
  })
  test('close button and free-tier link', () => {
    expect(paywallClosable('feature', true)).toBe(true)
    expect(paywallClosable('onboarding', true)).toBe(false)
    expect(paywallClosable('returning', false)).toBe(true)
    expect(canFallBack({ moment: 'onboarding', configured: true, storeFailed: true })).toBe(true)
    expect(canFallBack({ moment: 'onboarding', configured: true, storeFailed: false })).toBe(false)
    expect(canFallBack({ moment: 'feature', configured: true, storeFailed: true })).toBe(false)
  })
})

describe('PurchaseStore', () => {
  test('without a key: free tier, no offer, a local anonymous id', async () => {
    const store = await started(new FakeBackend(), false)
    expect(store.status).toBe('free')
    expect(store.isPro).toBe(false)
    expect(store.offer).toBe('unavailable')
    expect(store.appUserId).toMatch(/^\$RCAnonymousID:[0-9a-f]{32}$/)
  })

  test('checks RevenueCat, loads the price and caches both', async () => {
    const backend = new FakeBackend()
    backend.facts = { pro: true, membership: { kind: 'lifetime' } }
    const store = await started(backend)
    expect(store.appUserId).toBe('$RCAnonymousID:fromsdk')
    expect(store.isPro).toBe(true)
    expect(store.offer).toBe('ready')
    expect(store.price?.formatted).toBe('$6.79')
    // A later launch starts from the cache, offline.
    const offline = new FakeBackend()
    offline.failInfo = true
    offline.failPrice = true
    const next = await started(offline)
    expect(next.appUserId).toBe('$RCAnonymousID:fromsdk')
    expect(next.isPro).toBe(true)
    expect(next.price?.formatted).toBe('$6.79')
    expect(next.offer).toBe('failed')
  })

  test('offline with nothing cached falls to free', async () => {
    const backend = new FakeBackend()
    backend.failInfo = true
    const store = await started(backend)
    expect(store.status).toBe('free')
  })

  test('keeps an id an earlier build made', async () => {
    const store = new PurchaseStore()
    await store.start({ configured: false, legacyId: '$RCAnonymousID:legacy' })
    expect(store.appUserId).toBe('$RCAnonymousID:legacy')
  })

  test('purchase unlocks and keeps the redemption link', async () => {
    const store = await started(new FakeBackend())
    expect(store.isPro).toBe(false)
    const result = await store.buy('en')
    expect(result).toEqual({ kind: 'purchased', redeemUrl: 'https://pay.rev.cat/redeem/abc' })
    expect(store.isPro).toBe(true)
    expect(store.membership?.kind).toBe('lifetime')
    expect(JSON.parse(g.localStorage.getItem('chessc.purchases') ?? '{}').redeemUrl).toBe('https://pay.rev.cat/redeem/abc')
  })

  test('cancel and checkout errors leave Pro off', async () => {
    const backend = new FakeBackend()
    const store = await started(backend)
    backend.buy = async () => {
      throw new PurchaseFailure('cancelled', 'UserCancelledError')
    }
    expect(await store.buy('en')).toEqual({ kind: 'cancelled' })
    backend.buy = async () => {
      throw new PurchaseFailure('checkout', 'StoreProblemError: domain not approved')
    }
    expect(await store.buy('en')).toMatchObject({ kind: 'failed', reason: 'checkout' })
    expect(store.isPro).toBe(false)
    store.fallBackToFree()
    expect(store.freeFallback).toBe(true)
    expect(g.sessionStorage.getItem('chessc.freeFallback')).toBe('1')
  })
})

describe('PurchaseStore accounts', () => {
  /** One fake per user id, so Pro follows the id. */
  function perUser(pro: Record<string, boolean>) {
    const made: string[] = []
    const backend = (id: string) => {
      made.push(id)
      const b = new FakeBackend()
      b.facts = pro[id] ? { pro: true, membership: { kind: 'lifetime' } } : { pro: false }
      return b
    }
    return { made, backend }
  }

  test('a saved account wins over the anonymous id', async () => {
    g.localStorage.setItem('chessc.rc.appUserId', '$RCAnonymousID:old')
    const { made, backend } = perUser({ acct_abc: true })
    const store = new PurchaseStore()
    await store.start({ configured: true, backend, accountId: 'acct_abc', generateId: async () => '$RCAnonymousID:new' })
    expect(store.appUserId).toBe('acct_abc')
    expect(made).toEqual(['acct_abc'])
    expect(store.isPro).toBe(true)
  })

  test('an account id left without its account is not reused', async () => {
    g.localStorage.setItem('chessc.rc.appUserId', 'acct_gone')
    const store = new PurchaseStore()
    await store.start({ configured: true, backend: perUser({}).backend, generateId: async () => '$RCAnonymousID:fresh' })
    expect(store.appUserId).toBe('$RCAnonymousID:fresh')
  })

  test('sign-in moves Pro to the account; sign-out goes back to a fresh anonymous free user', async () => {
    const ids = ['$RCAnonymousID:first', '$RCAnonymousID:second']
    const { made, backend } = perUser({ acct_abc: true })
    const store = new PurchaseStore()
    await store.start({ configured: true, backend, generateId: async () => ids.shift()! })
    expect(store.appUserId).toBe('$RCAnonymousID:first')
    expect(store.isPro).toBe(false)

    await store.switchUser('acct_abc')
    expect(store.appUserId).toBe('acct_abc')
    expect(g.localStorage.getItem('chessc.rc.appUserId')).toBe('acct_abc')
    expect(store.isPro).toBe(true)

    await store.switchUser()
    expect(store.appUserId).toBe('$RCAnonymousID:second')
    expect(g.localStorage.getItem('chessc.rc.appUserId')).toBe('$RCAnonymousID:second')
    expect(store.isPro).toBe(false)
    expect(store.membership).toBeUndefined()
    expect(made).toEqual(['$RCAnonymousID:first', 'acct_abc', '$RCAnonymousID:second'])
  })

  test("the old user's late answer never lands on the new user", async () => {
    const old = new FakeBackend()
    const fresh = new FakeBackend()
    const backends: Record<string, FakeBackend> = { '$RCAnonymousID:a': old, acct_x: fresh }
    const store = new PurchaseStore()
    await store.start({ configured: true, backend: (id) => backends[id], generateId: async () => '$RCAnonymousID:a' })
    // A focus refresh for the anonymous user is still on its way when the user signs in.
    let release!: () => void
    old.customerInfo = () => new Promise((r) => (release = () => r({ pro: true })))
    const late = store.refresh(true)
    await store.switchUser('acct_x')
    release()
    await late
    expect(store.appUserId).toBe('acct_x')
    expect(store.isPro).toBe(false)
  })

  test('without a store, switching only changes the id', async () => {
    const store = new PurchaseStore()
    await store.start({ configured: false })
    await store.switchUser('acct_abc')
    expect(store.appUserId).toBe('acct_abc')
    expect(store.status).toBe('free')
  })
})
