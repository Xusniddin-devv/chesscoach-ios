// The signed-in account: the worker turns a Google or Apple ID token into a user id, and that
// id becomes the RevenueCat app user id, so a Coach Pro purchase follows the account. Kept in
// localStorage ('chessc.account'); signing out goes back to a fresh anonymous id.
// The worker also hands out a session token (worker/token.js) that proves the account on later
// API calls (the weekly email); calls that answer with a fresh one keep it going.
import { useSyncExternalStore } from 'react'
import { purchases } from '../purchases/store'
import { Observable } from '../ui/observable'
import type { Provider } from './config'

const KEY = 'chessc.account'

export interface Account {
  userId: string
  provider: Provider
  email?: string
  name?: string
  /** Session token for authenticated API calls (`Authorization: Bearer`), and its expiry in seconds. */
  token?: string
  tokenExp?: number
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function isAccount(x: unknown): x is Account {
  const a = x as Partial<Account> | null
  return !!a && typeof a.userId === 'string' && a.userId.startsWith('acct_') && (a.provider === 'google' || a.provider === 'apple')
}

/** The saved account, if any (main.tsx hands its id to the purchase store before the first render). */
export function loadAccount(): Account | undefined {
  try {
    const parsed: unknown = JSON.parse(storage()?.getItem(KEY) ?? 'null')
    return isAccount(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export interface AccountDeps {
  fetch: typeof fetch
  /** The purchase store's user switch (undefined = a fresh anonymous user). */
  switchUser: (userId?: string) => Promise<void>
}

export class AccountStore extends Observable {
  account?: Account = loadAccount()
  /** A sign-in is on its way to the worker. */
  busy = false
  /** The last sign-in failed (shown under the buttons until the next try). */
  failed = false

  private readonly deps: AccountDeps

  constructor(deps: AccountDeps) {
    super()
    this.deps = deps
  }

  /** Checks the provider's ID token with the worker and makes the account the purchase user. */
  async signIn(provider: Provider, idToken: string, extra: { name?: string; email?: string } = {}): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    this.failed = false
    this.changed()
    try {
      const res = await this.deps.fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider, idToken }),
      })
      if (!res.ok) throw new Error(`session ${res.status}: ${await res.text().catch(() => '')}`)
      const body = (await res.json()) as Partial<Account>
      const account: Account = {
        userId: body.userId ?? '',
        provider,
        email: body.email ?? extra.email,
        name: body.name ?? extra.name,
      }
      if (typeof body.token === 'string' && typeof body.tokenExp === 'number') {
        account.token = body.token
        account.tokenExp = body.tokenExp
      }
      if (!isAccount(account)) throw new Error('session: no user id')
      storage()?.setItem(KEY, JSON.stringify(account))
      // Pro is known before anyone sees the account (the paywall then skips a checkout it has).
      await this.deps.switchUser(account.userId)
      this.account = account
      return true
    } catch (e) {
      console.warn('[auth] sign-in failed', e)
      this.failed = true
      return false
    } finally {
      this.busy = false
      this.changed()
    }
  }

  /** A session token still good for a minute, if any. */
  sessionToken(now: number = Date.now()): string | undefined {
    const a = this.account
    return a?.token && (a.tokenExp ?? 0) * 1000 > now + 60_000 ? a.token : undefined
  }

  /** Keeps a fresh session token from an API answer (same account only). */
  refreshToken(userId: string, token: unknown, tokenExp: unknown): void {
    const a = this.account
    if (!a || a.userId !== userId || typeof token !== 'string' || typeof tokenExp !== 'number') return
    if (tokenExp <= (a.tokenExp ?? 0)) return
    this.account = { ...a, token, tokenExp }
    storage()?.setItem(KEY, JSON.stringify(this.account))
    this.changed()
  }

  /** Forgets the account; Pro goes with it (a fresh anonymous, free user). */
  async signOut(): Promise<void> {
    storage()?.removeItem(KEY)
    this.account = undefined
    this.failed = false
    this.changed()
    await this.deps.switchUser(undefined)
  }

  /** A provider error the user should see (not a closed popup). */
  fail(): void {
    this.failed = true
    this.changed()
  }
}

export const accounts = new AccountStore({
  fetch: (...args) => globalThis.fetch(...args),
  switchUser: (id) => purchases.switchUser(id),
})

export function useAccount(): AccountStore {
  useSyncExternalStore(accounts.subscribe, accounts.getVersion)
  return accounts
}
