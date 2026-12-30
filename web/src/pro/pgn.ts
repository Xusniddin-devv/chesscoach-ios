// Broadcast PGN (a round or a whole tour, many games in one text) → pro games, and a pro game →
// a GameSnapshot that opens in Review like any other game (source "pro", both players named).
import { PGNGame, PGNImporter } from '../core/import/PGNImport'
import { makeSnapshot, SnapshotSource, type GameResult, type GameSnapshot, type ProSide } from '../core/persistence/GameSnapshot'
import { PlayerProfile } from '../core/play/PlayerProfile'
import { Rules, START_FEN, type Color } from '../core/rules/Rules'

export interface ProPgnGame {
  /** This game's PGN text. */
  pgn: string
  tags: Record<string, string>
  /** Lichess's game id inside the round, from GameURL / Site. */
  gameId: string
  roundId?: string
  white: ProSide
  black: ProSide
  result: GameResult
  /** The broadcast's name. */
  event: string
  /** The round tag ("6", "8.7"). */
  round?: string
  /** The round as the broadcast names it in its URL ("Game 6", "Round 8"). */
  roundName?: string
  date?: Date
  /** Plies in the main line. */
  plies: number
}

/** The games of a multi-game PGN, each with its own tags and moves. */
export function splitPgn(text: string): string[] {
  const out: string[] = []
  let current: string[] = []
  let seenMoves = false
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    const isTag = trimmed.startsWith('[') && trimmed.endsWith(']')
    if (isTag && seenMoves) {
      out.push(current.join('\n').trim())
      current = []
      seenMoves = false
    }
    if (!isTag && trimmed !== '') seenMoves = true
    current.push(line)
  }
  const last = current.join('\n').trim()
  if (last) out.push(last)
  return out
}

const int = (s: string | undefined) => (s !== undefined && /^\d+$/.test(s) ? Number(s) : undefined)

/** The last path segment of a broadcast URL and the one before it (round id / game id). */
function urlIds(url: string | undefined): { roundId?: string; gameId?: string } {
  if (!url) return {}
  const parts = url.split('?')[0].split('/').filter(Boolean)
  const id = (s: string | undefined) => (s && /^[A-Za-z0-9]{8}$/.test(s) ? s : undefined)
  return { gameId: id(parts.at(-1)), roundId: id(parts.at(-2)) }
}

function side(tags: Record<string, string>, color: 'White' | 'Black'): ProSide {
  return {
    name: tags[color] ?? '?',
    title: tags[`${color}Title`] || undefined,
    rating: int(tags[`${color}Elo`]),
    fideId: int(tags[`${color}FideId`]),
    fed: tags[`${color}Fed`] || undefined,
  }
}

/** ".../game-6/L3j03TZq" → "Game 6". */
function roundNameOf(url: string | undefined): string | undefined {
  const parts = url?.split('?')[0].split('/').filter(Boolean) ?? []
  const slug = parts.at(-2)
  if (!slug || parts.length < 3 || slug === '-') return undefined
  const words = slug.split('-').filter(Boolean)
  if (words.length === 0) return undefined
  return words.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ')
}

const RESULTS: readonly GameResult[] = ['1-0', '0-1', '1/2-1/2', '*']

/** Every game of a broadcast PGN that names both players. */
export function parseProPgn(text: string): ProPgnGame[] {
  const out: ProPgnGame[] = []
  for (const pgn of splitPgn(text)) {
    const game = PGNGame.parse(pgn)
    if (!game || !game.tags.White || !game.tags.Black) continue
    const tags = game.tags
    const ids = urlIds(tags.GameURL ?? tags.Site)
    const roundFromBroadcast = urlIds(tags.BroadcastURL).gameId
    const gameId = ids.gameId ?? PGNImporter.stableId('lichess', pgn).slice(0, 8)
    out.push({
      pgn,
      tags,
      gameId,
      roundId: ids.roundId ?? roundFromBroadcast,
      white: side(tags, 'White'),
      black: side(tags, 'Black'),
      result: RESULTS.find((r) => r === tags.Result) ?? '*',
      event: tags.BroadcastName ?? tags.Event ?? '',
      round: tags.Round,
      roundName: roundNameOf(tags.BroadcastURL),
      date: PGNImporter.date(tags),
      plies: game.sans.length,
    })
  }
  return out
}

/** The snapshot id of a pro game: the same broadcast game always maps to the same record. */
export function proGameId(gameId: string): string {
  return `pro-${gameId}`
}

/**
 * A pro game as a stored game: both players in `pro`, the board facing `side`, silent mode, no
 * analysis yet (Review runs the coach on it). Undefined when a move doesn't parse.
 */
export function proSnapshot(game: ProPgnGame, extra: { side?: Color; tourId?: string; roundName?: string; photos?: Partial<Record<Color, string>> } = {}): GameSnapshot | undefined {
  const parsed = PGNGame.parse(game.pgn)
  if (!parsed) return undefined
  const startFen = (parsed.tags.SetUp === '1' ? parsed.tags.FEN : undefined) ?? START_FEN
  let fen = startFen
  const moves: string[] = []
  const sans: string[] = []
  for (const san of parsed.sans) {
    const uci = PGNImporter.uci(san, fen)
    const applied = uci !== undefined ? Rules.apply(uci, fen) : undefined
    if (uci === undefined || !applied) return undefined
    moves.push(uci)
    sans.push(applied.san)
    fen = applied.fenAfter
  }
  const side = extra.side ?? 'w'
  const url = game.tags.GameURL ?? game.tags.Site
  const white = { ...game.white, photo: extra.photos?.w ?? game.white.photo }
  const black = { ...game.black, photo: extra.photos?.b ?? game.black.photo }
  const s = makeSnapshot({
    id: proGameId(game.gameId),
    date: game.date ?? new Date(),
    botId: '',
    userColor: side,
    mode: 'silent',
    startFen,
    moves,
    sans,
    result: game.result,
    verdicts: [],
    analysisVersion: 1,
    playerRatingUsed: PlayerProfile.defaultRating,
    source: SnapshotSource.pro,
    pro: {
      white,
      black,
      event: game.event,
      round: extra.roundName ?? game.roundName ?? game.round,
      tourId: extra.tourId,
      roundId: game.roundId,
      gameId: game.gameId,
    },
  })
  const other = side === 'w' ? black : white
  s.opponentName = other.name
  if (other.rating !== undefined) s.opponentRating = other.rating
  if (url?.startsWith('https://')) s.externalURL = url
  return s
}
