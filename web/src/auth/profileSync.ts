// The coach's setup kept with the signed-in account (worker/profile.js), so a browser with nothing
// stored (a new device, a private window, Safari dropping the site's data after a week away) skips
// onboarding after signing in. Only the setup travels: linked chess.com / Lichess name, ratings,
// goal, the plan's focus and how often the player plays. Games stay on the device; on a new one
// Settings › Import games reads them again.
//
// When it goes up: right after onboarding, after a sign-in on a browser that is already set up,
// and at most once a day on app open (so Settings changes follow). When it comes down: a sign-in
// on a browser that isn't set up. Settings › Reset deletes it.
import { ALL_MOTIFS, isMotif, type Motif } from '../core/analysis/Motifs'
import { currentCalendar } from '../core/calendar'
import { TrainingPlan, type PlayFrequency } from '../core/onboarding/TrainingPlan'
import { PuzzleBank } from '../core/puzzles/PuzzleBank'
import { completedLessonIds, getProfile, latestPlan, savePlan, saveProfile } from '../data/db'
import { readPref, writePref } from '../data/prefsStore'
import { notifyDataChanged } from '../data/training'
import { accounts, type AccountStore } from './account'

/** What the server keeps (worker/profile.js `validateProfile`). */
export interface CloudProfile {
  v: 1
  platform: '' | 'chesscom' | 'lichess'
  username: string
  avatarURL?: string
  currentRating: number
  goalRating?: number
  /** ISO 8601. */
  goalDate?: string
  puzzleRating?: number
  frequency?: PlayFrequency
  focus: Motif[]
}

/** The device side: what is set up here, and putting a setup in place. */
export interface LocalProfile {
  /** This browser's setup, or undefined when onboarding hasn't been done here. */
  read(): Promise<CloudProfile | undefined>
  /** Saves the setup and marks onboarding done. */
  restore(profile: CloudProfile): Promise<void>
}

export interface ProfileSyncDeps {
  fetch: typeof fetch
  accounts: Pick<AccountStore, 'account' | 'sessionToken' | 'refreshToken'>
  local: LocalProfile
  /** Local day, YYYY-MM-DD. */
  today: () => string
  storage: () => Storage | undefined
}

/** restored: this browser got the account's setup. none: the account has none yet. saved: this browser's setup went up. */
export type AfterSignIn = 'restored' | 'none' | 'saved' | 'failed'

const KEY = 'chessc.profileSync'

const rating = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? undefined : Math.min(4000, Math.max(0, Math.round(n))))

export class ProfileSync {
  private readonly deps: ProfileSyncDeps

  constructor(deps: ProfileSyncDeps) {
    this.deps = deps
  }

  private async call(method: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
    const userId = this.deps.accounts.account?.userId
    const token = this.deps.accounts.sessionToken()
    if (!userId || !token) return { status: 401, body: { error: 'no_token' } }
    const res = await this.deps.fetch('/api/profile', {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
    this.deps.accounts.refreshToken(userId, json.token, json.tokenExp)
    return { status: res.status, body: json }
  }

  /** Sends this browser's setup. False when there is none, no session, or the server said no. */
  async push(): Promise<boolean> {
    try {
      const mine = await this.deps.local.read()
      if (!mine) return false
      const { status } = await this.call('PUT', mine)
      if (status !== 200) return false
      const userId = this.deps.accounts.account?.userId
      if (userId) this.deps.storage()?.setItem(KEY, JSON.stringify({ userId, day: this.deps.today() }))
      return true
    } catch (e) {
      console.warn('[profile] push failed', e)
      return false
    }
  }

  /**
   * Right after a sign-in. A browser already set up keeps its own setup and sends it (it is the
   * newest); one that isn't takes the account's.
   */
  async afterSignIn(): Promise<AfterSignIn> {
    try {
      if (await this.deps.local.read()) return (await this.push()) ? 'saved' : 'failed'
      const { status, body } = await this.call('GET')
      if (status !== 200) return 'failed'
      const cloud = parseCloudProfile(body.profile)
      if (!cloud) return 'none'
      await this.deps.local.restore(cloud)
      this.deps.storage()?.setItem(KEY, JSON.stringify({ userId: this.deps.accounts.account?.userId, day: this.deps.today() }))
      return 'restored'
    } catch (e) {
      console.warn('[profile] sign-in sync failed', e)
      return 'failed'
    }
  }

  /** On app open: sends the setup at most once a day per account. */
  async pushIfDue(): Promise<boolean> {
    const userId = this.deps.accounts.account?.userId
    if (!userId || !this.deps.accounts.sessionToken()) return false
    try {
      const last = JSON.parse(this.deps.storage()?.getItem(KEY) ?? 'null') as { userId?: string; day?: string } | null
      if (last?.userId === userId && last.day === this.deps.today()) return false
    } catch {
      // unreadable: send again
    }
    return this.push()
  }

  /** Settings › Reset: the account's copy goes too (no account here: nothing to do). Throws when the server can't be told. */
  async forgetForReset(): Promise<void> {
    this.deps.storage()?.removeItem(KEY)
    if (!this.deps.accounts.account || !this.deps.accounts.sessionToken()) return
    const { status } = await this.call('DELETE')
    if (status !== 200) throw new Error(`profile: delete failed (${status})`)
  }
}

/** The server's answer as a setup, or undefined (missing or from a newer build). */
export function parseCloudProfile(x: unknown): CloudProfile | undefined {
  const p = x as Partial<CloudProfile> | null | undefined
  if (!p || p.v !== 1 || typeof p.currentRating !== 'number' || typeof p.username !== 'string') return undefined
  if (p.platform !== '' && p.platform !== 'chesscom' && p.platform !== 'lichess') return undefined
  return { ...p, focus: Array.isArray(p.focus) ? p.focus.filter(isMotif) : [] } as CloudProfile
}

// MARK: The app's storage

function today(): string {
  const [y, m, d] = currentCalendar().ymd(new Date())
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export const appLocalProfile: LocalProfile = {
  async read() {
    const profile = await getProfile()
    if (!profile || !readPref('hasOnboarded')) return undefined
    const platform = profile.platform === 'chesscom' || profile.platform === 'lichess' ? profile.platform : ''
    const plan = await latestPlan().catch(() => undefined)
    const out: CloudProfile = {
      v: 1,
      platform,
      username: platform ? profile.username : '',
      currentRating: rating(profile.currentRating) ?? 0,
      focus: (plan?.plan.focus ?? []).filter((m) => (ALL_MOTIFS as readonly string[]).includes(m)),
    }
    if (platform && profile.avatarURL?.startsWith('https://')) out.avatarURL = profile.avatarURL
    const goal = rating(profile.goalRating)
    if (goal !== undefined) out.goalRating = goal
    if (profile.goalDate && !Number.isNaN(profile.goalDate.getTime())) out.goalDate = profile.goalDate.toISOString()
    const puzzles = rating(readPref('puzzles.rating'))
    if (puzzles !== undefined) out.puzzleRating = puzzles
    const frequency = readPref('onboarding.frequency')
    if (frequency) out.frequency = frequency
    return out
  },

  async restore(p) {
    await saveProfile({
      platform: p.platform,
      username: p.username,
      avatarURL: p.avatarURL,
      currentRating: p.currentRating,
      goalRating: p.goalRating,
      goalDate: p.goalDate ? new Date(p.goalDate) : undefined,
    })
    if (p.puzzleRating !== undefined) await writePref('puzzles.rating', p.puzzleRating)
    if (p.frequency) await writePref('onboarding.frequency', p.frequency)
    // A fresh week from the same focus (the games, and their own-mistake puzzles, aren't here).
    await PuzzleBank.load().catch(() => {})
    const plan = TrainingPlan.make({
      weaknesses: p.focus,
      rating: p.currentRating,
      ownMistakes: 0,
      completedLessons: await completedLessonIds().catch(() => new Set<string>()),
      frequency: p.frequency ?? 'fewTimesAWeek',
    })
    await savePlan(plan)
    await writePref('hasOnboarded', true)
    notifyDataChanged()
  },
}

export const profileSync = new ProfileSync({
  fetch: (...args) => globalThis.fetch(...args),
  accounts,
  local: appLocalProfile,
  today,
  storage,
})
