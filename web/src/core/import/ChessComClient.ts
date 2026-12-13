// Port of ChessCore/Import/ChessComClient.swift: chess.com published-data API (no key):
// `pub/player/{u}`, `pub/player/{u}/stats`, `pub/player/{u}/games/archives` and the monthly
// archives, read newest month first.
import type { PlatformAccuracy } from '../persistence/GameSnapshot'
import {
  fetchBody,
  fetchHTTPClient,
  ImportError,
  isImportError,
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
  type PlatformProfile,
} from './ImportTypes'
import { PGNImporter } from './PGNImport'

const isAbort = (e: unknown, signal?: AbortSignal) =>
  signal?.aborted === true || (e instanceof Error && e.name === 'AbortError')

export class ChessComClient implements GameImportClient {
  readonly http: HTTPClient
  readonly base: string
  readonly platform: ImportPlatform = 'chesscom'

  constructor(http: HTTPClient = fetchHTTPClient, base = 'https://api.chess.com/pub/player/') {
    this.http = http
    this.base = base.endsWith('/') ? base : base + '/'
  }

  private url(username: string, path = ''): string {
    const name = sanitizedUsername(username)?.toLowerCase()
    if (name === undefined) throw ImportError.userNotFound()
    return this.base + name + path
  }

  async profile(username: string, signal?: AbortSignal): Promise<PlatformProfile> {
    const player = parseJSON(await fetchBody(this.http, this.url(username), undefined, signal))
    if (!isObj(player)) throw ImportError.badResponse(200)
    // Stats are a nicety: a failure there must not hide an existing account.
    let stats: Obj | undefined
    try {
      const parsed = parseJSON(await fetchBody(this.http, this.url(username, '/stats'), undefined, signal))
      stats = isObj(parsed) ? parsed : undefined
    } catch (e) {
      if (isAbort(e, signal)) throw e
      stats = undefined
    }
    const mode = (key: string): Obj | undefined => (stats && isObj(stats[key]) ? (stats[key] as Obj) : undefined)
    const modes = ['chess_rapid', 'chess_blitz', 'chess_bullet', 'chess_daily'].map(mode)
    const ratings: Record<string, number> = {}
    ;['rapid', 'blitz', 'bullet', 'daily'].forEach((k, i) => {
      const last = modes[i]?.last
      const r = isObj(last) ? optInt(last.rating) : undefined
      if (r !== undefined) ratings[k] = r
    })
    const records = modes.map((m) => (m && isObj(m.record) ? m.record : undefined)).filter((r): r is Obj => r !== undefined)
    const games = records.reduce((sum, r) => sum + (optInt(r.win) ?? 0) + (optInt(r.loss) ?? 0) + (optInt(r.draw) ?? 0), 0)
    const p: PlatformProfile = { platform: 'chesscom', username: optStr(player.username) ?? username, ratings }
    const realName = optStr(player.name)
    const title = optStr(player.title)
    const avatar = optStr(player.avatar)
    const joined = optInt(player.joined)
    if (realName !== undefined) p.realName = realName
    if (title !== undefined) p.title = title
    if (avatar !== undefined && URL.canParse(avatar)) p.avatarURL = avatar
    if (records.length > 0) p.gameCount = games
    if (joined !== undefined) p.joined = new Date(joined * 1000)
    return p
  }

  private async archives(username: string, signal?: AbortSignal): Promise<string[]> {
    const json = parseJSON(await fetchBody(this.http, this.url(username, '/games/archives'), undefined, signal))
    if (!isObj(json) || !Array.isArray(json.archives) || !json.archives.every((a) => typeof a === 'string')) {
      throw ImportError.badResponse(200)
    }
    return json.archives as string[]
  }

  private sameHost(url: string): URL | undefined {
    if (!URL.canParse(url)) return undefined
    const u = new URL(url)
    return u.host === new URL(this.base).host ? u : undefined
  }

  async recentGames(username: string, limit = 20, progress: (n: number) => void = () => {}, signal?: AbortSignal): Promise<ImportedGame[]> {
    const archives = await this.archives(username, signal)
    const pgns: ImportedGame[] = []
    // Archives are listed oldest first; games inside a month too.
    // Two years of months at most: an inactive account should not cost a hundred requests.
    for (const archive of [...archives].reverse().slice(0, 24)) {
      signal?.throwIfAborted()
      if (pgns.length >= limit || !this.sameHost(archive)) continue
      const month = await this.month(archive, signal)
      if (!month) continue
      for (const game of [...month].reverse()) {
        pgns.push(game)
        progress(pgns.length)
        if (pgns.length === limit) break
      }
      if (pgns.length >= limit) break
    }
    return pgns
  }

  /**
   * Auto-sync: the archives from `since`'s month (UTC) onward, newest first, up to the first
   * stored game. A game that started before `since` is skipped (a long daily game can finish
   * after newer ones).
   */
  async games(username: string, since: Date, limit: number, isKnown: (g: ImportedGame) => boolean, signal?: AbortSignal): Promise<ImportedGame[]> {
    const archives = await this.archives(username, signal)
    const sinceMonth = since.getUTCFullYear() * 12 + (since.getUTCMonth() + 1)
    const out: ImportedGame[] = []
    for (const archive of [...archives].reverse()) {
      signal?.throwIfAborted()
      const monthURL = this.sameHost(archive)
      if (!monthURL) continue
      const ym = monthURL.pathname
        .split('/')
        .filter((c) => c !== '')
        .slice(-2)
        .map((c) => (/^[+-]?\d+$/.test(c) ? Number(c) : undefined))
        .filter((n): n is number => n !== undefined)
      if (ym.length !== 2) continue
      if (ym[0] * 12 + ym[1] < sinceMonth) break
      const month = await this.month(archive, signal)
      if (!month) continue
      for (const game of [...month].reverse()) {
        if (isKnown(game)) return out
        const date = PGNImporter.dateOfPgn(game.pgn)
        if (date !== undefined && date.getTime() <= since.getTime()) continue
        out.push(game)
        if (out.length === limit) return out
      }
    }
    return out
  }

  /**
   * One monthly archive's standard games, oldest first; undefined for a broken month (the rest
   * are still read). Rate limits, network failures and cancellation are thrown.
   */
  private async month(monthURL: string, signal?: AbortSignal): Promise<ImportedGame[] | undefined> {
    let json: unknown
    try {
      json = parseJSON(await fetchBody(this.http, monthURL, undefined, signal))
    } catch (e) {
      if (isImportError(e, 'rateLimited') || isImportError(e, 'network') || isAbort(e, signal)) throw e
      return undefined
    }
    if (!isObj(json) || !Array.isArray(json.games) || !json.games.every(isObj)) return undefined
    const out: ImportedGame[] = []
    for (const game of json.games as Obj[]) {
      const rules = optStr(game.rules)
      const pgn = optStr(game.pgn)
      if ((rules ?? 'chess') !== 'chess' || pgn === undefined || pgn === '') continue
      // Present only for games reviewed on chess.com.
      const g: ImportedGame = { pgn }
      const accuracy = decodeAccuracies(game.accuracies)
      if (accuracy) g.accuracy = accuracy
      out.push(g)
    }
    return out
  }
}

/** Lenient: an odd `accuracies` value is dropped, the game is kept. */
function decodeAccuracies(x: unknown): PlatformAccuracy | undefined {
  if (!isObj(x)) return undefined
  const ok = (v: unknown) => v === undefined || v === null || optNum(v) !== undefined
  if (!ok(x.white) || !ok(x.black)) return undefined
  const white = optNum(x.white)
  const black = optNum(x.black)
  if (white === undefined && black === undefined) return undefined
  const a: PlatformAccuracy = { source: 'chesscom' }
  if (white !== undefined) a.white = white
  if (black !== undefined) a.black = black
  return a
}
