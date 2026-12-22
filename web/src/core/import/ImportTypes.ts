// Port of ChessCore/Import/ImportTypes.swift: platforms, errors, the HTTP seam and the client
// interface shared by the chess.com and Lichess importers.
import type { PlatformAccuracy } from '../persistence/GameSnapshot'

/** Where imported games come from. */
export type ImportPlatform = 'chesscom' | 'lichess'
export const ALL_IMPORT_PLATFORMS: readonly ImportPlatform[] = ['chesscom', 'lichess']

export function importPlatformTitle(p: ImportPlatform): string {
  return p === 'chesscom' ? 'chess.com' : 'Lichess'
}

export type ImportErrorReason = 'userNotFound' | 'rateLimited' | 'network' | 'badResponse'

/** Swift `ImportError`: compare with `isImportError(e, reason)` or `e.reason`. */
export class ImportError extends Error {
  readonly reason: ImportErrorReason
  /** `badResponse` only: the HTTP status. */
  readonly status?: number

  constructor(reason: ImportErrorReason, status?: number) {
    super(reason === 'badResponse' ? `badResponse(${status})` : reason)
    this.name = 'ImportError'
    this.reason = reason
    this.status = status
  }

  /** The platform has no (open) account with that name. */
  static userNotFound(): ImportError {
    return new ImportError('userNotFound')
  }
  /** HTTP 429: try again in a minute. */
  static rateLimited(): ImportError {
    return new ImportError('rateLimited')
  }
  /** Offline, timeout, DNS… */
  static network(): ImportError {
    return new ImportError('network')
  }
  /** Any other unexpected status or body. */
  static badResponse(status: number): ImportError {
    return new ImportError('badResponse', status)
  }
}

export function isImportError(e: unknown, reason?: ImportErrorReason): e is ImportError {
  return e instanceof ImportError && (reason === undefined || e.reason === reason)
}

/** The account as the platform reports it. */
export interface PlatformProfile {
  platform: ImportPlatform
  /** As typed by the platform (display case), e.g. "Hikaru". */
  username: string
  realName?: string
  title?: string
  avatarURL?: string
  /** Ratings by time control key: "rapid", "blitz", "bullet", "daily"/"classical". */
  ratings: Record<string, number>
  /** Games played there (all time controls), when the platform says. */
  gameCount?: number
  /** When the account was opened. */
  joined?: Date
}

/** Order in which a time control speaks for the player's level (spec: rapid, then blitz). */
export const ratingPreference = ['rapid', 'blitz', 'classical', 'bullet', 'daily'] as const

export function currentRatingKey(p: PlatformProfile): string | undefined {
  return ratingPreference.find((k) => p.ratings[k] !== undefined)
}

/** The rating that stands for the player: rapid, then blitz, then the rest. */
export function currentRating(p: PlatformProfile): number | undefined {
  const key = currentRatingKey(p)
  return key === undefined ? undefined : p.ratings[key]
}

/** The eval after one ply, White's point of view (Lichess `analysis[i]`). */
export interface PlatformEval {
  cp?: number
  /** Mate in N for White (> 0) or Black (< 0). */
  mate?: number
  /** UCI best move in the position *before* this ply (only on judged plies). */
  best?: string
  /** SAN line from that position, space separated. */
  variation?: string
}

export const platformEvalHasScore = (e: PlatformEval): boolean => e.cp !== undefined || e.mate !== undefined

/** One game as a platform hands it over: the PGN plus whatever the platform already worked out. */
export interface ImportedGame {
  pgn: string
  /** chess.com `accuracies` (games reviewed there) or Lichess `players.*.analysis.accuracy`. */
  accuracy?: PlatformAccuracy
  /** Lichess per-ply evals (`analysis`), present when the game was analysed on Lichess. */
  evals?: PlatformEval[]
}

/** Minimal HTTP seam so the clients run against fixtures in tests. */
export interface HTTPClient {
  /** Returns the body and the status code. Rejects only for transport failures. */
  get(url: string, accept?: string, signal?: AbortSignal): Promise<{ body: string; status: number }>
}

/**
 * fetch-backed client. Browsers own the User-Agent header, so none is set here. Transport
 * failures become `ImportError.network`; an abort rethrows the AbortError.
 */
export const fetchHTTPClient: HTTPClient = {
  async get(url, accept, signal) {
    const headers: Record<string, string> = {}
    if (accept !== undefined) headers.Accept = accept
    const timeout = AbortSignal.timeout(30_000)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      const response = await fetch(url, { headers, signal: combined })
      return { body: await response.text(), status: response.status }
    } catch (e) {
      if (signal?.aborted) throw signal.reason ?? e
      throw ImportError.network()
    }
  },
}

/** GET and map the status: 404/410 → userNotFound, 429 → rateLimited, other non-2xx → badResponse. */
export async function fetchBody(http: HTTPClient, url: string, accept?: string, signal?: AbortSignal): Promise<string> {
  const { body, status } = await http.get(url, accept, signal)
  if (status >= 200 && status < 300) return body
  if (status === 404 || status === 410) throw ImportError.userNotFound()
  if (status === 429) throw ImportError.rateLimited()
  throw ImportError.badResponse(status)
}

/** One platform's import API. */
export interface GameImportClient {
  readonly platform: ImportPlatform
  /** Throws `ImportError.userNotFound` for an unknown or closed account. */
  profile(username: string, signal?: AbortSignal): Promise<PlatformProfile>
  /**
   * The latest standard-chess games, newest first, at most `limit`, with any accuracy or
   * evals the platform already has. `progress(fetched)` fires as games arrive.
   */
  recentGames(username: string, limit?: number, progress?: (n: number) => void, signal?: AbortSignal): Promise<ImportedGame[]>
  /**
   * Auto-sync: standard games started after `since`, newest first, at most `limit`, stopping
   * at the first one `isKnown` (already stored). Optional: `gamesSince()` falls back to
   * `recentGames` cut there.
   */
  games?(username: string, since: Date, limit: number, isKnown: (g: ImportedGame) => boolean, signal?: AbortSignal): Promise<ImportedGame[]>
}

/** Swift's protocol-extension default for `games(_:since:limit:isKnown:)`. */
export async function gamesSince(
  client: GameImportClient,
  username: string,
  since: Date,
  limit: number,
  isKnown: (g: ImportedGame) => boolean,
  signal?: AbortSignal,
): Promise<ImportedGame[]> {
  if (client.games) return client.games(username, since, limit, isKnown, signal)
  const recent = await client.recentGames(username, limit, () => {}, signal)
  const out: ImportedGame[] = []
  for (const g of recent) {
    if (isKnown(g)) break
    out.push(g)
  }
  return out
}

/** Usernames go into URL paths: keep only what both platforms allow. */
export function sanitizedUsername(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 30 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) return undefined
  return trimmed
}

// MARK: Lenient JSON helpers (Swift's `try? decodeIfPresent`)

export type Obj = Record<string, unknown>
export const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
export const optStr = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined)
export const optInt = (x: unknown): number | undefined => (typeof x === 'number' && Number.isInteger(x) ? x : undefined)
export const optNum = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)

export function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A Lichess `analysis[i]` entry (`eval` → cp); undefined when not an object. */
export function decodePlatformEval(x: unknown): PlatformEval | undefined {
  if (!isObj(x)) return undefined
  const e: PlatformEval = {}
  const cp = optInt(x.eval)
  const mate = optInt(x.mate)
  const best = optStr(x.best)
  const variation = optStr(x.variation)
  if (cp !== undefined) e.cp = cp
  if (mate !== undefined) e.mate = mate
  if (best !== undefined) e.best = best
  if (variation !== undefined) e.variation = variation
  return e
}
