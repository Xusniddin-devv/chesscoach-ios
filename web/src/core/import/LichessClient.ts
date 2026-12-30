// Port of ChessCore/Import/LichessClient.swift: Lichess public API (no token): `api/user/{u}`
// for the account and its perfs, `api/games/user/{u}?max=N&moves=true&pgnInJson=true&evals=true&accuracy=true`
// as NDJSON for the games; games analysed on Lichess carry per-ply evals and each side's accuracy.
import type { PlatformAccuracy } from '../persistence/GameSnapshot'
import {
  decodePlatformEval,
  fetchBody,
  fetchHTTPClient,
  ImportError,
  isObj,
  optInt,
  optNum,
  optStr,
  parseJSON,
  sanitizedUsername,
  type GameImportClient,
  type HTTPClient,
  type ImportedGame,
  type ImportPlatform,
  type Obj,
  type PlatformEval,
  type PlatformProfile,
} from './ImportTypes'

const NDJSON = 'application/x-ndjson'

export class LichessClient implements GameImportClient {
  readonly http: HTTPClient
  readonly base: string
  readonly platform: ImportPlatform = 'lichess'

  constructor(http: HTTPClient = fetchHTTPClient, base = 'https://lichess.org/') {
    this.http = http
    this.base = base.endsWith('/') ? base : base + '/'
  }

  async profile(username: string, signal?: AbortSignal): Promise<PlatformProfile> {
    const name = sanitizedUsername(username)
    if (name === undefined) throw ImportError.userNotFound()
    const user = parseJSON(await fetchBody(this.http, `${this.base}api/user/${name}`, undefined, signal))
    if (!isObj(user)) throw ImportError.badResponse(200)
    // Closed accounts answer 200 with `disabled`; banned ones with `tosViolation`.
    const shownName = optStr(user.username)
    if (user.disabled === true || shownName === undefined) throw ImportError.userNotFound()
    const ratings: Record<string, number> = {}
    const perfs = isObj(user.perfs) ? user.perfs : {}
    for (const key of ['rapid', 'blitz', 'bullet', 'classical']) {
      const perf = perfs[key]
      if (!isObj(perf)) continue
      const rating = optInt(perf.rating)
      if (rating !== undefined && (optInt(perf.games) ?? 1) > 0) ratings[key] = rating
    }
    const p: PlatformProfile = { platform: 'lichess', username: shownName, ratings }
    const title = optStr(user.title)
    const all = isObj(user.count) ? optInt(user.count.all) : undefined
    const createdAt = optNum(user.createdAt)
    if (title !== undefined) p.title = title
    if (all !== undefined) p.gameCount = all
    if (createdAt !== undefined) p.joined = new Date(createdAt)
    return p
  }

  private gamesURL(name: string, query: [string, string][]): string {
    const qs = query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
    return `${this.base}api/games/user/${name}?${qs}`
  }

  async recentGames(username: string, limit = 20, progress: (n: number) => void = () => {}, signal?: AbortSignal): Promise<ImportedGame[]> {
    const name = sanitizedUsername(username)
    if (name === undefined) throw ImportError.userNotFound()
    // Ask for a few extra: variant games are skipped below.
    const url = this.gamesURL(name, [
      ['max', String(limit + 10)],
      ['moves', 'true'],
      ['pgnInJson', 'true'],
      ['clocks', 'false'],
      ['evals', 'true'],
      ['accuracy', 'true'],
    ])
    const body = await fetchBody(this.http, url, NDJSON, signal)
    return LichessClient.parseNDJSON(body, limit, progress)
  }

  /** Auto-sync: games created since `since` (Lichess filters by `since`, newest first), up to the first stored game. */
  async games(username: string, since: Date, limit: number, isKnown: (g: ImportedGame) => boolean, signal?: AbortSignal): Promise<ImportedGame[]> {
    const name = sanitizedUsername(username)
    if (name === undefined) throw ImportError.userNotFound()
    const url = this.gamesURL(name, [
      ['since', String(Math.floor(since.getTime() / 1000) * 1000)],
      ['max', String(limit)],
      ['moves', 'true'],
      ['pgnInJson', 'true'],
      ['clocks', 'false'],
      ['evals', 'true'],
      ['accuracy', 'true'],
    ])
    const body = await fetchBody(this.http, url, NDJSON, signal)
    return LichessClient.parseNDJSON(body, limit, () => {}, isKnown)
  }

  /**
   * Standard games' PGNs from an NDJSON body, in order (Lichess sends newest first), up to the
   * first one `stopAt` matches.
   */
  static parseNDJSON(
    data: string,
    limit: number,
    progress: (n: number) => void = () => {},
    stopAt: (g: ImportedGame) => boolean = () => false,
  ): ImportedGame[] {
    const pgns: ImportedGame[] = []
    for (const line of data.split('\n')) {
      if (line === '') continue
      const game = parseJSON(line)
      if (!isObj(game)) continue
      const variant = optStr(game.variant)
      const pgn = optStr(game.pgn)
      if ((variant ?? 'standard') !== 'standard' || pgn === undefined || pgn === '') continue
      const white = sideAccuracy(game.players, 'white')
      const black = sideAccuracy(game.players, 'black')
      const imported: ImportedGame = { pgn }
      if (white !== undefined || black !== undefined) {
        const accuracy: PlatformAccuracy = { source: 'lichess' }
        if (white !== undefined) accuracy.white = white
        if (black !== undefined) accuracy.black = black
        imported.accuracy = accuracy
      }
      const evals = decodeEvals(game.analysis)
      if (evals && evals.length > 0) imported.evals = evals
      if (stopAt(imported)) break
      pgns.push(imported)
      progress(pgns.length)
      if (pgns.length === limit) break
    }
    return pgns
  }
}

function sideAccuracy(players: unknown, side: 'white' | 'black'): number | undefined {
  if (!isObj(players)) return undefined
  const s = players[side]
  if (!isObj(s) || !isObj(s.analysis)) return undefined
  return optNum((s.analysis as Obj).accuracy)
}

function decodeEvals(x: unknown): PlatformEval[] | undefined {
  if (!Array.isArray(x)) return undefined
  const out: PlatformEval[] = []
  for (const item of x) {
    const e = decodePlatformEval(item)
    if (!e) return undefined
    out.push(e)
  }
  return out
}
