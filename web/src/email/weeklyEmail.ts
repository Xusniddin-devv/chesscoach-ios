// Settings › Account › "Weekly report by email": the opt-in, and the summary this browser posts
// for it. Only a signed-in account can turn it on; the worker knows the account and its address
// from the session token, never from what we send (worker/weekly.js).
//
// While it's on, opening the app posts this week's numbers (summary.ts) at most once a day; the
// Monday email is made from the latest. Turning it off (here, by the email's link, or with
// Settings › Reset) deletes the server's row. Signing out leaves it alone: with no account here
// nothing new is posted, and the emails stop by themselves a week later.
import { useSyncExternalStore } from 'react'
import { accounts, type AccountStore } from '../auth/account'
import { currentCalendar } from '../core/calendar'
import { getLanguage, type Language } from '../i18n'
import { Observable } from '../ui/observable'
import { loadWeeklySummary, type WeeklySummary } from './summary'

const KEY = 'chessc.weeklyEmail'

/** Kept per account: on or off, and the local day of the last summary posted. */
interface Saved {
  userId: string
  on: boolean
  lastPostDay?: string
}

export type WeeklyEmailError = 'failed' | 'signIn' | 'noEmail'

export interface WeeklyEmailDeps {
  fetch: typeof fetch
  accounts: Pick<AccountStore, 'account' | 'sessionToken' | 'refreshToken'>
  summary: (lang: Language) => Promise<WeeklySummary>
  lang: () => Language
  /** Local day, YYYY-MM-DD. */
  today: () => string
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function today(): string {
  const [y, m, d] = currentCalendar().ymd(new Date())
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export class WeeklyEmailStore extends Observable {
  /** A request is on its way (the switch waits). */
  busy = false
  private lastError?: WeeklyEmailError
  /** The token in use (null: none) when the server last asked to sign in again. */
  private signInFor?: string | null

  /** "Sign in again" still stands: no good token, or still the token the server refused. */
  private get signInStands(): boolean {
    const token = this.deps.accounts.sessionToken()
    return !token || token === this.signInFor
  }

  /** What went wrong last; "sign in again" clears itself once a new sign-in brings a token. */
  get error(): WeeklyEmailError | undefined {
    return this.lastError === 'signIn' && !this.signInStands ? undefined : this.lastError
  }

  /** The sign-in buttons go under the switch: it is on without a token, or a try needed one. */
  get showSignIn(): boolean {
    return (this.on && this.needsSignIn) || (this.lastError === 'signIn' && this.signInStands)
  }

  private readonly deps: WeeklyEmailDeps

  constructor(deps: WeeklyEmailDeps) {
    super()
    this.deps = deps
  }

  private saved(): Saved | undefined {
    const userId = this.deps.accounts.account?.userId
    if (!userId) return undefined
    try {
      const s = JSON.parse(storage()?.getItem(KEY) ?? 'null') as Saved | null
      return s && s.userId === userId ? s : undefined
    } catch {
      return undefined
    }
  }

  private save(next: Saved | undefined): void {
    if (next) storage()?.setItem(KEY, JSON.stringify(next))
    else storage()?.removeItem(KEY)
  }

  /** On for the signed-in account. */
  get on(): boolean {
    return this.saved()?.on ?? false
  }

  /** Signed in, but the session token is missing or expired: sign in again first. */
  get needsSignIn(): boolean {
    return !!this.deps.accounts.account && !this.deps.accounts.sessionToken()
  }

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    const userId = this.deps.accounts.account?.userId
    const token = this.deps.accounts.sessionToken()
    if (!userId || !token) return { status: 401, body: { error: 'no_token' } }
    const res = await this.deps.fetch(path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
    this.deps.accounts.refreshToken(userId, json.token, json.tokenExp)
    return { status: res.status, body: json }
  }

  private finish(error?: WeeklyEmailError): void {
    this.busy = false
    this.lastError = error
    if (error === 'signIn') this.signInFor = this.deps.accounts.sessionToken() ?? null
    this.changed()
  }

  private begin(): boolean {
    if (this.busy) return false
    this.busy = true
    this.lastError = undefined
    this.changed()
    return true
  }

  /** Asks the server whether this account is subscribed (an email link may have turned it off). */
  async refresh(): Promise<void> {
    const userId = this.deps.accounts.account?.userId
    if (!userId || !this.deps.accounts.sessionToken()) return
    try {
      const { status, body } = await this.call('GET', '/api/email')
      if (status !== 200) return
      const on = body.subscribed === true
      const s = this.saved()
      if (on !== (s?.on ?? false)) {
        this.save(on ? { userId, on, lastPostDay: s?.lastPostDay } : undefined)
        this.changed()
      }
    } catch {
      // offline: keep what we have
    }
  }

  /** The switch turned on: consent, then this week's numbers right away. */
  async enable(): Promise<boolean> {
    const userId = this.deps.accounts.account?.userId
    if (!userId) return false
    if (!this.deps.accounts.sessionToken()) {
      this.lastError = 'signIn'
      this.signInFor = null
      this.changed()
      return false
    }
    if (!this.begin()) return false
    try {
      const { status, body } = await this.call('PUT', '/api/email', { consent: true, lang: this.deps.lang() })
      if (status !== 200) {
        this.finish(status === 401 ? 'signIn' : body.error === 'no_email' ? 'noEmail' : 'failed')
        return false
      }
      this.save({ userId, on: true })
      this.finish()
      await this.postIfDue()
      return true
    } catch {
      this.finish('failed')
      return false
    }
  }

  /** The switch turned off: the server deletes the row. */
  async disable(): Promise<boolean> {
    if (!this.begin()) return false
    try {
      const { status } = await this.call('DELETE', '/api/email')
      if (status !== 200) {
        this.finish(status === 401 ? 'signIn' : 'failed')
        return false
      }
      this.save(undefined)
      this.finish()
      return true
    } catch {
      this.finish('failed')
      return false
    }
  }

  /**
   * Settings › Reset: unsubscribes first (throws when that fails, so nothing is half-deleted),
   * then forgets the switch.
   */
  async unsubscribeForReset(): Promise<void> {
    if (this.on && !(await this.disable())) throw new Error('weekly email: unsubscribe failed')
    this.save(undefined)
  }

  /** On app open: posts this week's summary when on and not yet posted today. */
  async postIfDue(): Promise<boolean> {
    const s = this.saved()
    const day = this.deps.today()
    if (!s?.on || s.lastPostDay === day || !this.deps.accounts.sessionToken()) return false
    try {
      const summary = await this.deps.summary(this.deps.lang())
      const { status } = await this.call('POST', '/api/email/summary', summary)
      if (status === 404) {
        // Unsubscribed elsewhere (the email's link): the switch follows.
        this.save(undefined)
        this.changed()
        return false
      }
      if (status !== 200) return false
      this.save({ ...s, lastPostDay: day })
      return true
    } catch (e) {
      console.warn('[weekly email] summary not sent', e)
      return false
    }
  }
}

export const weeklyEmail = new WeeklyEmailStore({
  fetch: (...args) => globalThis.fetch(...args),
  accounts,
  summary: (lang) => loadWeeklySummary(lang),
  lang: getLanguage,
  today,
})

export function useWeeklyEmail(): WeeklyEmailStore {
  useSyncExternalStore(weeklyEmail.subscribe, weeklyEmail.getVersion)
  useSyncExternalStore(accounts.subscribe, accounts.getVersion)
  return weeklyEmail
}
