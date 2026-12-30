// Port of ChessCore/Import/PGNImport.swift (plus the PGNImporter extension in GameSync.swift):
// PGN parsing and platform PGN → GameSnapshot.
import { Chess, type Move } from 'chess.js'
import { PlayerProfile } from '../play/PlayerProfile'
import { GameResult, makeSnapshot, type GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, START_FEN, type Color } from '../rules/Rules'
import type { ImportedGame, ImportPlatform } from './ImportTypes'
import { PlatformEvals } from './PlatformEvals'

/**
 * One PGN game: its tag pairs and its mainline SAN moves (comments, variations, NAGs, move
 * numbers and the result token removed).
 */
export interface PGNGame {
  tags: Record<string, string>
  sans: string[]
}

const RESULT_TOKENS = ['1-0', '0-1', '1/2-1/2', '½-½', '*']

export const PGNGame = {
  /** Parses the first game in `text`. Undefined when there is no movetext and no tags. */
  parse(text: string): PGNGame | undefined {
    const tags: Record<string, string> = {}
    let movetext = ''
    for (const rawLine of text.split(/\r\n|[\n\r\u000B\u000C\u0085\u2028\u2029]/)) {
      const line = rawLine.replace(/^[ \t ]+|[ \t ]+$/g, '')
      const space = line.indexOf(' ')
      if (line.startsWith('[') && line.endsWith(']') && space >= 0) {
        const key = line.slice(1, space)
        let value = line.slice(space + 1, line.length - 1).replace(/^[ \t ]+|[ \t ]+$/g, '')
        if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
          value = value.slice(1, -1).replaceAll('\\"', '"')
        }
        tags[key] = value
      } else {
        movetext += line + ' '
      }
    }
    const sans = PGNGame.tokens(movetext)
    if (Object.keys(tags).length === 0 && sans.length === 0) return undefined
    return { tags, sans }
  },

  /** Mainline SAN tokens of a movetext. */
  tokens(movetext: string): string[] {
    const out: string[] = []
    let depth = 0 // variation nesting
    let inComment = false // { … }
    let current = ''

    const flush = () => {
      let token = current
      current = ''
      if (token === '' || depth !== 0) return
      // "12." / "12..." prefixes, sometimes glued to the move ("12.e4").
      token = token.replace(/^\d+\.+/, '')
      if (token === '' || token.startsWith('$') || RESULT_TOKENS.includes(token)) return
      out.push(token)
    }

    let skipLine = false // ";" comment to end of line (already joined, so to the end)
    for (const ch of movetext) {
      if (skipLine) continue
      if (inComment) {
        if (ch === '}') inComment = false
        continue
      }
      switch (ch) {
        case '{':
          flush()
          inComment = true
          break
        case '(':
          flush()
          depth += 1
          break
        case ')':
          flush()
          depth = Math.max(0, depth - 1)
          break
        case ';':
          flush()
          skipLine = true
          break
        case ' ':
        case '\t':
        case '\n':
        case '\r':
          flush()
          break
        default:
          current += ch
      }
    }
    flush()
    return out
  },
}

export type PGNImportFailureKind =
  /** The username plays neither side. */
  | { kind: 'notUsersGame' }
  /** A move does not parse or is illegal (non-standard start, corrupt PGN). */
  | { kind: 'illegalMove'; ply: number; san: string }

/** Swift `PGNImporter.Failure`. */
export class PGNImportFailure extends Error {
  readonly failure: PGNImportFailureKind
  constructor(failure: PGNImportFailureKind) {
    super(failure.kind === 'illegalMove' ? `illegalMove(ply: ${failure.ply}, san: ${failure.san})` : failure.kind)
    this.name = 'PGNImportFailure'
    this.failure = failure
  }
}

/** Swift `Int(String)`: optional sign and ASCII digits only. */
function parseIntStrict(s: string | undefined): number | undefined {
  if (s === undefined || !/^[+-]?\d+$/.test(s)) return undefined
  return Number(s)
}

const stripSanMarks = (s: string) => s.replace(/[+#!?]/g, '')

const MASK64 = (1n << 64n) - 1n

export interface PGNImporterApi {
  /**
   * A `GameSnapshot` from one PGN: the user's colour by username (case-insensitive), `source`
   * set, opponent name and rating from the tags, the user's rating in `playerRatingUsed`.
   * Silent mode, no verdicts: analysis comes later. Throws `PGNImportFailure`.
   */
  snapshot(pgn: string, username: string, platform: ImportPlatform, fallbackDate?: Date): GameSnapshot
  /**
   * `snapshot(pgn)` plus what the platform already knew: its accuracies, and a quick analysis
   * from its per-ply evals when they cover every ply (source marked).
   */
  snapshotFromGame(game: ImportedGame, username: string, platform: ImportPlatform, fallbackDate?: Date): GameSnapshot
  /** The legal move written `san`: only moves to the SAN's destination square are tried. */
  uci(san: string, fen: string): string | undefined
  /** UTCDate + UTCTime (both platforms), else Date. */
  date(tags: Record<string, string>): Date | undefined
  /** The game's start (UTC tags), as `snapshot(pgn)` dates it. */
  dateOfPgn(pgn: string): Date | undefined
  /** The same platform game always gets the same id, so a re-import replaces instead of duplicating. */
  stableId(platform: ImportPlatform, key: string): string
  /** The id a game gets when imported, from its PGN tags alone. */
  stableIdOfPgn(platform: ImportPlatform, pgn: string): string | undefined
}

export const PGNImporter: PGNImporterApi = {
  snapshot(pgn, username, platform, fallbackDate = new Date()) {
    const game = PGNGame.parse(pgn)
    if (!game) throw new PGNImportFailure({ kind: 'illegalMove', ply: 0, san: '' })
    const me = username.toLowerCase()
    const white = game.tags.White ?? ''
    const black = game.tags.Black ?? ''
    let userColor: Color
    if (white.toLowerCase() === me) userColor = 'w'
    else if (black.toLowerCase() === me) userColor = 'b'
    else throw new PGNImportFailure({ kind: 'notUsersGame' })

    const startFen = (game.tags.SetUp === '1' ? game.tags.FEN : undefined) ?? START_FEN
    let fen = startFen
    const moves: string[] = []
    const sans: string[] = []
    game.sans.forEach((san, i) => {
      const uci = PGNImporter.uci(san, fen)
      const applied = uci !== undefined ? Rules.apply(uci, fen) : undefined
      if (uci === undefined || !applied) throw new PGNImportFailure({ kind: 'illegalMove', ply: i + 1, san })
      moves.push(uci)
      sans.push(applied.san)
      fen = applied.fenAfter
    })

    const resultTag = game.tags.Result ?? '*'
    const result: GameResult = (['1-0', '0-1', '1/2-1/2', '*'] as const).find((r) => r === resultTag) ?? GameResult.ongoing
    const opponentKey = userColor === 'w' ? 'Black' : 'White'
    const myElo = parseIntStrict(game.tags[userColor === 'w' ? 'WhiteElo' : 'BlackElo'] ?? '')
    const site = game.tags.Link ?? game.tags.Site
    const s = makeSnapshot({
      id: PGNImporter.stableId(platform, site ?? pgn),
      date: PGNImporter.date(game.tags) ?? fallbackDate,
      botId: platform,
      userColor,
      mode: 'silent',
      startFen,
      moves,
      sans,
      result,
      verdicts: [],
      analysisVersion: 1,
      playerRatingUsed: myElo ?? PlayerProfile.defaultRating,
      source: platform,
    })
    const opponentName = game.tags[opponentKey]
    const opponentRating = parseIntStrict(game.tags[opponentKey + 'Elo'] ?? '')
    if (opponentName !== undefined) s.opponentName = opponentName
    if (opponentRating !== undefined) s.opponentRating = opponentRating
    if (site !== undefined && site.startsWith('http')) s.externalURL = site
    return s
  },

  snapshotFromGame(game, username, platform, fallbackDate = new Date()) {
    const s = PGNImporter.snapshot(game.pgn, username, platform, fallbackDate)
    if (game.accuracy) s.platformAccuracy = game.accuracy
    if (game.evals) {
      const analysis = PlatformEvals.analysis(s.startFen, s.moves, game.evals, platform)
      if (analysis) s.analysis = analysis
    }
    return s
  },

  uci(san, fen) {
    let clean = stripSanMarks(san)
    if (clean === '0-0' || clean === '0-0-0') clean = clean.replaceAll('0', 'O')
    if (clean === '' || clean === '--') return undefined
    // Swift tries the legal moves to the SAN's destination and compares their SAN. chess.js's
    // strict SAN parser does the same search (narrowed by piece type) far faster; the final
    // comparison keeps Swift's exact-SAN rule (no "a8Q" for "a8=Q").
    let move: Move
    try {
      move = new Chess(fen, { skipValidation: true }).move(clean, { strict: true })
    } catch {
      return undefined
    }
    if (stripSanMarks(move.san) !== clean) return undefined
    return move.from + move.to + (move.promotion ?? '')
  },

  date(tags) {
    const day = tags.UTCDate ?? tags.Date
    if (day === undefined || day.includes('?')) return undefined
    const d = /^(\d{4})\.(\d{1,2})\.(\d{1,2})$/.exec(day)
    if (!d) return undefined
    const [y, mo, da] = [Number(d[1]), Number(d[2]), Number(d[3])]
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return undefined
    const time = tags.UTCTime
    if (time !== undefined) {
      const t = /^(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(time)
      if (t && Number(t[1]) < 24 && Number(t[2]) < 60 && Number(t[3]) < 60) {
        return new Date(Date.UTC(y, mo - 1, da, Number(t[1]), Number(t[2]), Number(t[3])))
      }
    }
    return new Date(Date.UTC(y, mo - 1, da))
  },

  dateOfPgn(pgn) {
    const game = PGNGame.parse(pgn)
    return game ? PGNImporter.date(game.tags) : undefined
  },

  stableId(platform, key) {
    // Two FNV-1a passes with different seeds → 128 bits.
    let a = 0xcbf29ce484222325n
    let b = 0x84222325cbf29ce4n
    for (const byte of new TextEncoder().encode(platform + ':' + key)) {
      a = ((a ^ BigInt(byte)) * 0x100000001b3n) & MASK64
      b = (((b ^ BigInt(byte)) * 0x100000001b3n) + 0x9e3779b97f4a7c15n) & MASK64
    }
    const bytes = new Array<number>(16)
    for (let i = 0; i < 8; i++) {
      bytes[i] = Number((a >> BigInt(8 * i)) & 0xffn)
      bytes[8 + i] = Number((b >> BigInt(8 * i)) & 0xffn)
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x50 // version 5-style
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = bytes.map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  },

  stableIdOfPgn(platform, pgn) {
    const game = PGNGame.parse(pgn)
    if (!game) return undefined
    return PGNImporter.stableId(platform, game.tags.Link ?? game.tags.Site ?? pgn)
  },
}
