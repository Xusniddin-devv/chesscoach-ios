// Port of ChessCore/Persistence/GameSnapshot.swift.
//
// A finished or abandoned game, as stored for later review. Decoding is lenient like the Swift
// `Decodable`: every field that is not the game itself has a default, a verdict that fails to
// decode is dropped rather than the game, unknown keys are ignored. `id`, `date`, `botId`,
// `userColor`, `mode`, `startFen`, `moves` and `result` are required.
//
// Web storage format (`encodeSnapshot`): a plain JSON object with sorted keys; `date` is epoch
// milliseconds. `decodeSnapshot` also accepts a Date object or an ISO string for `date`.
import { decodeVerdict, type Verdict } from '../analysis/Classifier'
import { decodeGameAnalysis, isFullAnalysis, type GameAnalysis } from '../analysis/GameAnalysis'
import { PlayerProfile } from '../play/PlayerProfile'
import type { Color } from '../rules/Rules'

export type PlayMode = 'training' | 'silent'
export const ALL_PLAY_MODES: readonly PlayMode[] = ['training', 'silent']

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*'
/** Swift case names → stored raw values. */
export const GameResult = {
  whiteWins: '1-0',
  blackWins: '0-1',
  draw: '1/2-1/2',
  ongoing: '*',
} as const satisfies Record<string, GameResult>

const ALL_RESULTS: readonly string[] = ['1-0', '0-1', '1/2-1/2', '*']

/** Where a game came from (`GameSnapshot.Source`). Undefined = a game against our bots. */
export const SnapshotSource = {
  freeplay: 'freeplay',
  chesscom: 'chesscom',
  lichess: 'lichess',
  /** A top-level game from a Lichess broadcast (Pro games): no part of the user's record. */
  pro: 'pro',
} as const

/** One player of a pro game, as the broadcast names them. */
export interface ProSide {
  name: string
  title?: string
  rating?: number
  fideId?: number
  /** FIDE federation, e.g. "UZB". */
  fed?: string
  /** Photo URL (Lichess broadcast photos). */
  photo?: string
}

/** Who played a pro game and where (`GameSnapshot.pro`). */
export interface ProInfo {
  white: ProSide
  black: ProSide
  /** The broadcast's name. */
  event: string
  /** The round as the broadcast names it ("Game 6", "Round 8"). */
  round?: string
  tourId?: string
  roundId?: string
  /** Lichess's game id inside the round (live refresh finds the game by it). */
  gameId?: string
}

/** Accuracies a platform reported for one game (either side may be missing). */
export interface PlatformAccuracy {
  white?: number
  black?: number
  /** "chesscom" or "lichess". */
  source: string
}

export function platformAccuracyFor(a: PlatformAccuracy, color: Color): number | undefined {
  return color === 'w' ? a.white : a.black
}

export interface GameSnapshot {
  id: string
  date: Date
  botId: string
  userColor: Color
  mode: PlayMode
  startFen: string
  moves: string[]
  sans: string[]
  result: GameResult
  verdicts: Verdict[]
  analysisVersion: number
  playerRatingUsed: number
  schemaVersion: number
  analysis?: GameAnalysis
  openingName?: string
  /** Undefined for bot games, `freeplay` for the analysis board, `chesscom` / `lichess` for imports. */
  source?: string
  /** Imported games: the human opponent (bots are named by `botId`). */
  opponentName?: string
  opponentRating?: number
  /** Imported games: the game's page on the platform. */
  externalURL?: string
  /** Imported games: the accuracies the platform itself computed. */
  platformAccuracy?: PlatformAccuracy
  /** Pro games: both players and the event. */
  pro?: ProInfo
}

/** Version of this stored format. Data saved before the field existed is version 1. */
export const currentSchemaVersion = 1

type Required_ = Pick<
  GameSnapshot,
  'id' | 'date' | 'botId' | 'userColor' | 'mode' | 'startFen' | 'moves' | 'sans' | 'result' | 'verdicts' | 'analysisVersion' | 'playerRatingUsed'
>

/** Swift's memberwise init with defaults. */
export function makeSnapshot(s: Required_ & Partial<GameSnapshot>): GameSnapshot {
  return { ...s, schemaVersion: s.schemaVersion ?? currentSchemaVersion }
}

/** An analysis-board game: excluded from the rating, Profile, the ladder and Home's recent games. */
export function isFreeplay(s: GameSnapshot): boolean {
  return s.source === SnapshotSource.freeplay
}

/** True for games brought in from chess.com or Lichess. */
export function isImported(s: GameSnapshot): boolean {
  return s.source === SnapshotSource.chesscom || s.source === SnapshotSource.lichess
}

/** A pro game (Pro games): never counted in the user's rating, stats, plan or streak. */
export function isProGame(s: GameSnapshot): boolean {
  return s.source === SnapshotSource.pro
}

/** No analysis yet, or only a quick one. */
export function needsFullAnalysis(s: GameSnapshot): boolean {
  return !(s.analysis !== undefined && isFullAnalysis(s.analysis))
}

/** The user's accuracy to show: the platform's own number first, else this app's analysis. */
export function userAccuracy(s: GameSnapshot): number | undefined {
  const platform = s.platformAccuracy ? platformAccuracyFor(s.platformAccuracy, s.userColor) : undefined
  if (platform !== undefined) return platform
  if (!s.analysis) return undefined
  return s.userColor === 'w' ? s.analysis.accuracyWhite : s.analysis.accuracyBlack
}

// MARK: Encoding

function sortKeys(value: unknown): unknown {
  if (value instanceof Date) return value.getTime()
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[k]
      if (v !== undefined) out[k] = sortKeys(v)
    }
    return out
  }
  return value
}

/** A plain JSON-safe object with sorted keys (deterministic `JSON.stringify`). */
export function encodeSnapshot(s: GameSnapshot): Record<string, unknown> {
  return sortKeys(s) as Record<string, unknown>
}

// MARK: Decoding

export class SnapshotDecodeError extends Error {}

function decodeDate(x: unknown): Date {
  if (x instanceof Date && !Number.isNaN(x.getTime())) return new Date(x.getTime())
  if (typeof x === 'number' && Number.isFinite(x)) return new Date(x)
  if (typeof x === 'string') {
    const d = new Date(x)
    if (!Number.isNaN(d.getTime())) return d
  }
  throw new SnapshotDecodeError('date')
}

function decodeProSide(x: unknown): ProSide | undefined {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  if (typeof o.name !== 'string') return undefined
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : undefined)
  return { name: o.name, title: str(o.title), rating: int(o.rating), fideId: int(o.fideId), fed: str(o.fed), photo: str(o.photo) }
}

function decodeProInfo(x: unknown): ProInfo | undefined {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  const white = decodeProSide(o.white)
  const black = decodeProSide(o.black)
  if (!white || !black) return undefined
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
  return { white, black, event: str(o.event) ?? '', round: str(o.round), tourId: str(o.tourId), roundId: str(o.roundId), gameId: str(o.gameId) }
}

function decodePlatformAccuracy(x: unknown): PlatformAccuracy | undefined {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  return { white: num(o.white), black: num(o.black), source: typeof o.source === 'string' ? o.source : '' }
}

/** Lenient decode of a stored snapshot (see file header). Throws when a core field is missing. */
export function decodeSnapshot(json: unknown): GameSnapshot {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new SnapshotDecodeError('snapshot')
  const o = json as Record<string, unknown>
  const str = (k: string): string => {
    if (typeof o[k] !== 'string') throw new SnapshotDecodeError(k)
    return o[k] as string
  }
  const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
  const optInt = (k: string): number | undefined => {
    const v = o[k]
    if (v === undefined || v === null) return undefined
    if (!isInt(v)) throw new SnapshotDecodeError(k)
    return v
  }
  const tryStr = (k: string): string | undefined => (typeof o[k] === 'string' ? (o[k] as string) : undefined)
  const strArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

  // The game itself: without these there is nothing to show.
  const id = str('id')
  const date = decodeDate(o.date)
  const botId = str('botId')
  const userColor = o.userColor
  if (userColor !== 'w' && userColor !== 'b') throw new SnapshotDecodeError('userColor')
  if (!strArray(o.moves)) throw new SnapshotDecodeError('moves')
  const moves = [...o.moves]
  const mode = o.mode
  if (mode !== 'training' && mode !== 'silent') throw new SnapshotDecodeError('mode')
  const startFen = str('startFen')
  const result = o.result
  if (typeof result !== 'string' || !ALL_RESULTS.includes(result)) throw new SnapshotDecodeError('result')

  // Everything else has a default.
  let sans: string[] = []
  if (o.sans !== undefined && o.sans !== null) {
    if (!strArray(o.sans)) throw new SnapshotDecodeError('sans')
    sans = [...o.sans]
  }
  const verdicts: Verdict[] = []
  if (Array.isArray(o.verdicts)) {
    for (const raw of o.verdicts) {
      try {
        verdicts.push(decodeVerdict(raw))
      } catch {
        // one bad element does not fail the whole array
      }
    }
  } else if (o.verdicts !== undefined && o.verdicts !== null) {
    throw new SnapshotDecodeError('verdicts')
  }
  let analysis: GameAnalysis | undefined
  if (o.analysis !== undefined && o.analysis !== null) {
    try {
      analysis = decodeGameAnalysis(o.analysis)
    } catch {
      // A broken or newer analysis block is dropped: the game stays viewable.
      analysis = undefined
    }
  }
  const opponentRating = isInt(o.opponentRating) ? o.opponentRating : undefined

  return {
    id,
    date,
    botId,
    userColor,
    mode,
    startFen,
    moves,
    sans,
    result: result as GameResult,
    verdicts,
    analysisVersion: optInt('analysisVersion') ?? 1,
    playerRatingUsed: optInt('playerRatingUsed') ?? PlayerProfile.defaultRating,
    schemaVersion: optInt('schemaVersion') ?? 1,
    analysis,
    openingName: tryStr('openingName'),
    source: tryStr('source'),
    opponentName: tryStr('opponentName'),
    opponentRating,
    externalURL: tryStr('externalURL'),
    platformAccuracy: decodePlatformAccuracy(o.platformAccuracy),
    pro: decodeProInfo(o.pro),
  }
}
