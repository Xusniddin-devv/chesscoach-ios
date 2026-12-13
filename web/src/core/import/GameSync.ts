// Port of ChessCore/Import/GameSync.swift: auto-sync of the linked chess.com / Lichess account
// (the games played since the newest one already stored, newest first) and its schedule.
import type { GameSnapshot } from '../persistence/GameSnapshot'
import { gamesSince, isImportError, type GameImportClient, type ImportPlatform } from './ImportTypes'
import { PGNImporter } from './PGNImport'

export interface GameSyncApi {
  /** At most this many games per sync (a first sync, or a long break). */
  readonly limit: number
  /**
   * The newest stored game's date for `platform`: games of the other platform (an earlier
   * linked account) never move it.
   */
  cursor(platform: ImportPlatform, stored: readonly GameSnapshot[]): Date | undefined
  /**
   * The account's games not stored yet, newest first, as snapshots from the user's side.
   * Throws the client's errors (`ImportError` rateLimited, network) for the caller's backoff.
   */
  newGames(client: GameImportClient, username: string, stored: readonly GameSnapshot[], limit?: number, signal?: AbortSignal): Promise<GameSnapshot[]>
}

/**
 * The cursor is the newest stored game's date (nothing else is kept); a client reads newest
 * first and stops at the first game it already has, so a sync with nothing new costs one or two
 * requests. Games are deduplicated by the platform game id (`PGNImporter.stableId`), the same id
 * onboarding's import gives them.
 */
export const GameSync: GameSyncApi = {
  limit: 20,

  cursor(platform, stored) {
    let max: Date | undefined
    for (const s of stored) {
      if (s.source === platform && (max === undefined || s.date.getTime() > max.getTime())) max = s.date
    }
    return max
  },

  async newGames(client, username, stored, limit = GameSync.limit, signal) {
    const platform = client.platform
    const known = new Set(stored.map((s) => s.id))
    const since = GameSync.cursor(platform, stored)
    const fetched =
      since !== undefined
        ? await gamesSince(
            client,
            username,
            since,
            limit,
            (game) => {
              const id = PGNImporter.stableIdOfPgn(platform, game.pgn)
              return id !== undefined && known.has(id)
            },
            signal,
          )
        : await client.recentGames(username, limit, () => {}, signal)
    const seen = new Set(known)
    const result: GameSnapshot[] = []
    for (const game of fetched) {
      let snapshot: GameSnapshot
      try {
        snapshot = PGNImporter.snapshotFromGame(game, username, platform)
      } catch {
        continue
      }
      if (seen.has(snapshot.id)) continue
      seen.add(snapshot.id)
      result.push(snapshot)
    }
    return result.sort((a, b) => b.date.getTime() - a.date.getTime())
  },
}

const THROTTLE_MS = 15 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 3_600 * 1000

/**
 * When the next auto-sync may run: at most every `throttle` on its own, any time on a pull to
 * refresh, and after a rate limit or a network failure not before `retryAfter` (15 min,
 * doubling per failure, capped at `maxBackoff`). Stored as JSON (`encodeSyncSchedule`).
 */
export interface SyncSchedule {
  lastAttempt?: Date
  lastSuccess?: Date
  failures: number
  retryAfter?: Date
}

export interface SyncScheduleApi {
  /** Seconds, as in Swift. */
  readonly throttle: number
  readonly maxBackoff: number
  make(): SyncSchedule
  isDue(s: SyncSchedule, now: Date, force: boolean): boolean
  started(s: SyncSchedule, now: Date): SyncSchedule
  succeeded(s: SyncSchedule, now: Date): SyncSchedule
  /** Any failure backs off; an account that is gone (`userNotFound`) waits the longest. */
  failed(s: SyncSchedule, now: Date, error: unknown): SyncSchedule
  encode(s: SyncSchedule): Record<string, unknown>
  decode(json: unknown): SyncSchedule
}

const toDate = (x: unknown): Date | undefined => {
  if (x instanceof Date) return x
  if (typeof x === 'number' && Number.isFinite(x)) return new Date(x)
  if (typeof x === 'string' && !Number.isNaN(Date.parse(x))) return new Date(x)
  return undefined
}

export const SyncSchedule: SyncScheduleApi = {
  throttle: THROTTLE_MS / 1000,
  maxBackoff: MAX_BACKOFF_MS / 1000,

  make() {
    return { failures: 0 }
  },

  isDue(s, now, force) {
    if (s.retryAfter && now.getTime() < s.retryAfter.getTime()) return false
    if (force) return true
    if (!s.lastAttempt) return true
    return now.getTime() - s.lastAttempt.getTime() >= THROTTLE_MS
  },

  started(s, now) {
    return { ...s, lastAttempt: now }
  },

  succeeded(s, now) {
    return { ...s, lastSuccess: now, failures: 0, retryAfter: undefined }
  },

  failed(s, now, error) {
    const failures = s.failures + 1
    const wait = isImportError(error, 'userNotFound')
      ? MAX_BACKOFF_MS
      : Math.min(THROTTLE_MS * 2 ** (Math.min(failures, 16) - 1), MAX_BACKOFF_MS)
    return { ...s, failures, retryAfter: new Date(now.getTime() + wait) }
  },

  /** Dates as epoch ms; undefined fields left out. */
  encode(s) {
    const out: Record<string, unknown> = { failures: s.failures }
    if (s.lastAttempt) out.lastAttempt = s.lastAttempt.getTime()
    if (s.lastSuccess) out.lastSuccess = s.lastSuccess.getTime()
    if (s.retryAfter) out.retryAfter = s.retryAfter.getTime()
    return out
  },

  decode(json) {
    const o = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {}
    const s: SyncSchedule = { failures: typeof o.failures === 'number' && Number.isInteger(o.failures) ? o.failures : 0 }
    const lastAttempt = toDate(o.lastAttempt)
    const lastSuccess = toDate(o.lastSuccess)
    const retryAfter = toDate(o.retryAfter)
    if (lastAttempt) s.lastAttempt = lastAttempt
    if (lastSuccess) s.lastSuccess = lastSuccess
    if (retryAfter) s.retryAfter = retryAfter
    return s
  },
}
