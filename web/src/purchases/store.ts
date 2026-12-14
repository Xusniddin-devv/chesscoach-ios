// Port of App/Services/Purchases.swift (`Entitlements`) for the web: Pro status, the lifetime
// price and checkout. The last known status, price and redemption link are cached in
// localStorage, so the app starts instantly and works offline; RevenueCat is asked again at
// launch and whenever the tab comes back into focus.
import { useSyncExternalStore } from 'react'
import { Observable } from '../ui/observable'
import { hardPaywallEnabled, paymentsConfigured, RC_WEB_KEY } from './config'
import type { ProStatus } from './LaunchRoute'
import { PurchaseFailure, type BuyResult, type Membership, type PurchasesBackend, type StorePrice } from './types'

const CACHE_KEY = 'chessc.purchases'
const ID_KEY = 'chessc.rc.appUserId'
const FALLBACK_KEY = 'chessc.freeFallback'
const DEBUG_KEY = 'chessc.debugPro'
/** RevenueCat is asked at most this often on focus. */
const REFRESH_EVERY_MS = 60_000
/** A check that hangs this long counts as failed (the cached status stays). */
const TIMEOUT_MS = 12_000

export type OfferState = 'idle' | 'loading' | 'ready' | 'failed' | 'unavailable'

interface Cache {
  status?: 'pro' | 'free'
  membership?: Membership
  price?: StorePrice
  redeemUrl?: string
}

function storage(kind: 'local' | 'session'): Storage | undefined {
  try {
    return kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage
  } catch {
    return undefined
  }
}

function readCache(): Cache {
  try {
    return JSON.parse(storage('local')?.getItem(CACHE_KEY) ?? '{}') as Cache
  } catch {
    return {}
  }
}

function withTimeout<T>(p: Promise<T>, ms = TIMEOUT_MS): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))])
}

/** Same format as `Purchases.generateRevenueCatAnonymousAppUserId()`, for builds without a key. */
export function localAnonymousId(): string {
  const hex = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  return `$RCAnonymousID:${hex}`
}

/** `?debugPro=1|0` forces Pro on or off (iOS `-forcePro YES|NO`): dev builds and localhost only. */
export function isDebugHost(): boolean {
  if (import.meta.env.DEV) return true
  const host = globalThis.location?.hostname
  return host === 'localhost' || host === '127.0.0.1'
}

export interface StartOptions {
  configured?: boolean
  backend?: (appUserId: string) => PurchasesBackend
  /** Makes the anonymous id (the SDK's generator in the app). */
  generateId?: () => Promise<string>
  /** The id an earlier build kept in Dexie prefs (Settings' Support ID), reused if present. */
  legacyId?: string
  /** The signed-in account's user id: it wins over the anonymous one. */
  accountId?: string
}

/** Account ids (src/auth): `acct_` + the worker's HMAC. */
export const isAccountId = (id: string): boolean => id.startsWith('acct_')

export class PurchaseStore extends Observable {
  status: ProStatus = 'unknown'
  membership?: Membership
  offer: OfferState = 'idle'
  price?: StorePrice
  redeemUrl?: string
  appUserId = ''
  /** Debug override (`?debugPro=`). */
  forced?: boolean
  /** The store couldn't sell and the user chose the free tier for this visit. */
  freeFallback = false
  configured = false

  private backend?: PurchasesBackend
  private options: StartOptions = {}
  private started?: Promise<void>
  private lastRefresh = 0
  private refreshing?: Promise<void>

  /** Payments on and the hard paywall switched on (iOS `HardPaywall.isOn`). */
  get hardPaywall(): boolean {
    return this.configured && hardPaywallEnabled()
  }

  get isPro(): boolean {
    return this.forced ?? this.status === 'pro'
  }

  /** Reads the cache, makes or loads the user id, configures RevenueCat and checks once. */
  start(options: StartOptions = {}): Promise<void> {
    this.started ??= this.run(options)
    return this.started
  }

  private hydrated = false

  /** The cached state, synchronously, before the first render (no flash of the paywall). */
  hydrate(configured: boolean = paymentsConfigured()): void {
    if (this.hydrated) return
    this.hydrated = true
    this.configured = configured
    const cache = readCache()
    this.status = cache.status ?? (configured ? 'unknown' : 'free')
    this.membership = cache.membership
    this.price = cache.price
    this.redeemUrl = cache.redeemUrl
    this.freeFallback = storage('session')?.getItem(FALLBACK_KEY) === '1'
    this.readDebugFlag()
    this.changed()
  }

  private async run(options: StartOptions): Promise<void> {
    this.hydrate(options.configured ?? paymentsConfigured())
    this.options = options

    let id = options.accountId ?? storage('local')?.getItem(ID_KEY) ?? ''
    // The account was signed out elsewhere (storage edited): never keep its id anonymously.
    if (!options.accountId && isAccountId(id)) id = ''
    if (!id) id = options.legacyId ?? ''
    if (!id) id = await this.anonymousId()
    storage('local')?.setItem(ID_KEY, id)
    this.appUserId = id

    if (!this.configured || !options.backend) {
      // No store: the free tier (iOS `HARD_PAYWALL=0`), unless support granted Pro earlier.
      if (this.status === 'unknown') this.status = 'free'
      this.offer = 'unavailable'
      this.changed()
      return
    }
    this.backend = options.backend(id)
    this.changed()
    await Promise.all([this.refresh(true), this.loadOffer()])
  }

  private async anonymousId(): Promise<string> {
    try {
      return this.configured && this.options.generateId ? await this.options.generateId() : localAnonymousId()
    } catch {
      return localAnonymousId()
    }
  }

  /**
   * Makes `appUserId` the RevenueCat user (sign-in: the account's id; sign-out: undefined, a fresh
   * anonymous one), forgets the old user's Pro and asks RevenueCat about the new one.
   */
  async switchUser(appUserId?: string): Promise<void> {
    await this.started
    const id = appUserId ?? (await this.anonymousId())
    if (id === this.appUserId) return
    storage('local')?.setItem(ID_KEY, id)
    this.appUserId = id
    this.membership = undefined
    this.redeemUrl = undefined
    this.status = this.configured ? 'unknown' : 'free'
    this.save()
    const make = this.options.backend
    if (!this.configured || !make) {
      this.changed()
      return
    }
    this.backend = make(id)
    this.refreshing = undefined
    this.changed()
    await this.refresh(true)
  }

  private readDebugFlag(): void {
    if (!isDebugHost()) return
    const param = new URLSearchParams(globalThis.location?.search ?? '').get('debugPro')
    if (param === '1' || param === '0') storage('session')?.setItem(DEBUG_KEY, param)
    const stored = storage('session')?.getItem(DEBUG_KEY)
    this.forced = stored === '1' ? true : stored === '0' ? false : undefined
  }

  /** Asks RevenueCat for the `pro` entitlement. Failures keep the cached status. */
  refresh(force = false): Promise<void> {
    if (!this.backend) return Promise.resolve()
    if (!force && Date.now() - this.lastRefresh < REFRESH_EVERY_MS) return Promise.resolve()
    if (this.refreshing) return this.refreshing
    this.lastRefresh = Date.now()
    const backend = this.backend
    const pending: Promise<void> = withTimeout(backend.customerInfo())
      .then((facts) => {
        // The user changed while this was on its way: the answer is someone else's.
        if (backend !== this.backend) return
        this.status = facts.pro ? 'pro' : 'free'
        this.membership = facts.membership
        this.save()
      })
      .catch((e: unknown) => {
        if (backend !== this.backend) return
        console.warn('[purchases] customer info failed', e)
        // Offline with nothing cached: the free tier (the paywall then offers it).
        if (this.status === 'unknown') this.status = 'free'
      })
      .finally(() => {
        if (this.refreshing === pending) this.refreshing = undefined
        this.changed()
      })
    this.refreshing = pending
    return pending
  }

  /** Loads the lifetime price (paywall, welcome line). */
  async loadOffer(): Promise<void> {
    if (!this.backend) {
      this.offer = 'unavailable'
      this.changed()
      return
    }
    if (this.offer === 'loading') return
    this.offer = 'loading'
    this.changed()
    try {
      const price = await withTimeout(this.backend.lifetimePrice())
      if (price) {
        this.price = price
        this.offer = 'ready'
        this.save()
      } else {
        console.warn('[purchases] offering web_lifetime / $rc_lifetime not found')
        this.offer = 'failed'
      }
    } catch (e) {
      console.warn('[purchases] offerings failed', e)
      this.offer = 'failed'
    }
    this.changed()
  }

  /** Opens Paddle's checkout. Pro unlocks on success; the redemption link is kept for iPhone. */
  async buy(locale: string): Promise<BuyResult> {
    if (!this.backend) return { kind: 'failed', reason: 'checkout', detail: 'Payments are not configured.' }
    try {
      const { facts, redeemUrl } = await this.backend.purchase(locale)
      // Paddle confirmed the order; RevenueCat may lag a moment behind it.
      this.status = 'pro'
      this.membership = facts.membership ?? { kind: 'lifetime', since: Date.now() }
      this.redeemUrl = redeemUrl ?? this.redeemUrl
      this.save()
      this.changed()
      if (!facts.pro) setTimeout(() => void this.refresh(true), 4000)
      return { kind: 'purchased', redeemUrl }
    } catch (e) {
      if (e instanceof PurchaseFailure) {
        if (e.reason === 'cancelled') return { kind: 'cancelled' }
        return { kind: 'failed', reason: e.reason, detail: e.detail }
      }
      return { kind: 'failed', reason: 'checkout', detail: String(e) }
    }
  }

  /** The free tier for this visit, after the store failed (never a dead end). */
  fallBackToFree(): void {
    this.freeFallback = true
    storage('session')?.setItem(FALLBACK_KEY, '1')
    this.changed()
  }

  private save(): void {
    const cache: Cache = {
      status: this.status === 'unknown' ? undefined : this.status,
      membership: this.membership,
      price: this.price,
      redeemUrl: this.redeemUrl,
    }
    storage('local')?.setItem(CACHE_KEY, JSON.stringify(cache))
  }
}

export const purchases = new PurchaseStore()

/** Starts the store once (main.tsx) and refreshes when the tab comes back. */
export function startPurchases(legacyId?: string, accountId?: string): void {
  purchases.hydrate()
  void import('./revenuecat').then(({ RevenueCatBackend, generateAnonymousId }) =>
    purchases.start({
      legacyId,
      accountId,
      backend: (id) => new RevenueCatBackend(RC_WEB_KEY, id),
      generateId: generateAnonymousId,
    }),
  )
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void purchases.refresh()
    })
    window.addEventListener('focus', () => void purchases.refresh())
    window.addEventListener('online', () => {
      void purchases.refresh(true)
      if (purchases.offer === 'failed') void purchases.loadOffer()
    })
  }
}

/** Re-renders on any change of the store; returns it. */
export function usePurchases(): PurchaseStore {
  useSyncExternalStore(purchases.subscribe, purchases.getVersion)
  return purchases
}
