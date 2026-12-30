// What masters played in a position (Lichess masters explorer through /api/pro/masters) and
// opening one of their games as a pro game in Review. Review asks only for positions within the
// first 20 moves; no data, offline or a slow explorer all mean "no card".
import { Rules, type Color } from '../core/rules/Rules'
import { getGame } from '../data/db'
import { proText } from './api'
import { storeProGame } from './openGame'
import { parseProPgn, proGameId } from './pgn'

export interface MasterPlayer {
  name: string
  rating?: number
}

export interface MasterGameRef {
  /** The explorer's 8-character game id. */
  id: string
  white: MasterPlayer
  black: MasterPlayer
  winner?: Color
  year?: number
}

export interface MasterMove {
  uci: string
  san: string
  games: number
  white: number
  draws: number
  black: number
  averageRating?: number
  /** One game with this move (the explorer gives it for rare moves). */
  game?: MasterGameRef
}

export interface MastersPosition {
  /** Master games that reached the position. */
  total: number
  /** Most played first. */
  moves: MasterMove[]
  topGames: (MasterGameRef & { uci?: string })[]
  opening?: { eco: string; name: string }
}

/** Review shows the masters card for positions up to this move number. */
export const MASTERS_MAX_MOVE = 20

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0)

function player(x: unknown): MasterPlayer | undefined {
  if (!isObj(x) || typeof x.name !== 'string' || x.name.trim() === '') return undefined
  const rating = typeof x.rating === 'number' && Number.isFinite(x.rating) ? Math.round(x.rating) : undefined
  return { name: x.name.trim(), rating }
}

function gameRef(x: unknown): (MasterGameRef & { uci?: string }) | undefined {
  if (!isObj(x) || typeof x.id !== 'string' || !/^[A-Za-z0-9]{8}$/.test(x.id)) return undefined
  const white = player(x.white)
  const black = player(x.black)
  if (!white || !black) return undefined
  const winner = x.winner === 'white' ? 'w' : x.winner === 'black' ? 'b' : undefined
  const year = typeof x.year === 'number' && Number.isInteger(x.year) ? x.year : undefined
  return { id: x.id, white, black, winner, year, uci: typeof x.uci === 'string' ? x.uci : undefined }
}

/** The explorer's answer, checked field by field (it's untrusted). */
export function parseMasters(json: unknown): MastersPosition {
  if (!isObj(json)) throw new Error('masters')
  const moves: MasterMove[] = []
  for (const m of Array.isArray(json.moves) ? json.moves : []) {
    if (!isObj(m) || typeof m.uci !== 'string' || typeof m.san !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci)) continue
    const white = count(m.white)
    const draws = count(m.draws)
    const black = count(m.black)
    const games = white + draws + black
    if (games === 0) continue
    const avg = typeof m.averageRating === 'number' && m.averageRating > 0 ? Math.round(m.averageRating) : undefined
    const move: MasterMove = { uci: m.uci, san: m.san, games, white, draws, black, averageRating: avg }
    const game = gameRef(m.game)
    if (game) move.game = { id: game.id, white: game.white, black: game.black, winner: game.winner, year: game.year }
    moves.push(move)
  }
  moves.sort((a, b) => b.games - a.games)
  const topGames = (Array.isArray(json.topGames) ? json.topGames : []).map(gameRef).filter((g): g is NonNullable<typeof g> => g !== undefined)
  const total = count(json.white) + count(json.draws) + count(json.black)
  const opening = isObj(json.opening) && typeof json.opening.eco === 'string' && typeof json.opening.name === 'string' ? { eco: json.opening.eco, name: json.opening.name } : undefined
  return { total: Math.max(total, moves.reduce((n, m) => n + m.games, 0)), moves, topGames, opening }
}

/** The move number of `fen`'s side to move (field 6). */
export function moveNumberOf(fen: string): number {
  const n = Number(fen.split(' ')[5])
  return Number.isInteger(n) && n > 0 ? n : 1
}

export const mastersPath = (fen: string) => `masters?fen=${encodeURIComponent(fen.trim().replace(/\s+/g, ' '))}`

const WEEK = 7 * 24 * 3600 * 1000

/** Masters' moves in `fen`; undefined when there are none, offline, or past move 20. */
export async function mastersAt(fen: string): Promise<MastersPosition | undefined> {
  if (moveNumberOf(fen) > MASTERS_MAX_MOVE) return undefined
  try {
    const answer = await proText(mastersPath(fen), WEEK)
    const position = parseMasters(JSON.parse(answer.data))
    return position.moves.length > 0 ? position : undefined
  } catch {
    return undefined
  }
}

/** The share of master games that went `uci`, 0...100. */
export function shareOf(position: MastersPosition, uci: string): number {
  const move = position.moves.find((m) => m.uci === uci)
  return move && position.total > 0 ? Math.round((move.games / position.total) * 100) : 0
}

/** A master game to show for the position: the top move's own game, else the first top game. */
export function sampleGame(position: MastersPosition): MasterGameRef | undefined {
  const top = position.moves[0]
  return position.topGames.find((g) => g.uci === top?.uci) ?? top?.game ?? position.topGames[0] ?? position.moves.find((m) => m.game)?.game
}

/** "Carlsen – Anand · 2012" with family names only. */
export function gameTitle(g: MasterGameRef): string {
  const family = (name: string) => name.split(',')[0].trim()
  return `${family(g.white.name)} – ${family(g.black.name)}${g.year ? ` · ${g.year}` : ''}`
}

/** The ply after the game's first move out of `fen` (Review opens there); 0 when never reached. */
export function plyAfter(startFen: string, moves: string[], fen: string): number {
  const key = (f: string) => f.split(' ').slice(0, 3).join(' ')
  const target = key(fen)
  let current = startFen
  for (let i = 0; i < moves.length; i++) {
    if (key(current) === target) return i + 1
    const applied = Rules.apply(moves[i], current)
    if (!applied) break
    current = applied.fenAfter
  }
  return 0
}

/**
 * A master game stored as a pro game (Review opens it like any broadcast game), the board facing
 * `side`. Undefined when it can't be read (offline and never opened).
 */
export async function storeMasterGame(ref: MasterGameRef, side: Color): Promise<string | undefined> {
  const id = proGameId(ref.id)
  const kept = await getGame(id).catch(() => undefined)
  if (kept) return kept.id
  try {
    const answer = await proText(`masters/pgn/${ref.id}`, 30 * 24 * 3600 * 1000)
    const game = parseProPgn(answer.data)[0]
    if (!game) return undefined
    return await storeProGame({ ...game, gameId: ref.id, roundId: undefined, event: game.tags.Event ?? game.event }, { side })
  } catch {
    return undefined
  }
}
