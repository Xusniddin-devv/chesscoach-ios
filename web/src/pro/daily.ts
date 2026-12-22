// Guess the GM's move: one decisive game a day from the year's elite events, guessed from the
// winner's side ("Find Sindarov's move"). Free players get one pro game to guess a day; Coach Pro
// any number.
import { currentCalendar } from '../core/calendar'
import { PGNGame, PGNImporter } from '../core/import/PGNImport'
import { Rules, START_FEN, type Color } from '../core/rules/Rules'
import { readPref, writePref } from '../data/prefsStore'
import { ProApi } from './api'
import type { ProPgnGame } from './pgn'

/** The pool, one event a day in turn: World Championship, Candidates, Tata Steel Masters 2026. */
export const DAILY_TOURS = ['qfkdt8mn', 'BLA70Vds', '3COxSfdj'] as const
/** Short games teach little: at least 30 moves. */
export const MIN_PLIES = 60

export interface DailyGuess {
  game: ProPgnGame
  tourId: string
  /** The side to guess: the winner's. */
  side: Color
  /** The card's picture: the position after move 15. */
  fen: string
}

/** The position after `plies` half-moves of a PGN (fewer when the game is shorter). */
export function fenAfter(pgn: string, plies: number): string {
  const game = PGNGame.parse(pgn)
  let fen = START_FEN
  for (const san of game?.sans.slice(0, plies) ?? []) {
    const uci = PGNImporter.uci(san, fen)
    const applied = uci ? Rules.apply(uci, fen) : undefined
    if (!applied) break
    fen = applied.fenAfter
  }
  return fen
}

/** Days since 1970 in the local calendar (the daily choice changes at local midnight). */
export function dayNumber(date: Date): number {
  const start = currentCalendar().startOfDay(date)
  return Math.floor((start.getTime() - start.getTimezoneOffset() * 60_000) / 86_400_000)
}

/** Local day as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const d = currentCalendar().startOfDay(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The day's game from one event's games: decisive, long enough, the same all day. */
export function pickDaily(games: ProPgnGame[], day: number): { game: ProPgnGame; side: Color } | undefined {
  const pool = games
    .filter((g) => (g.result === '1-0' || g.result === '0-1') && g.plies >= MIN_PLIES)
    .sort((a, b) => a.gameId.localeCompare(b.gameId))
  if (pool.length === 0) return undefined
  const game = pool[(((day * 7919) % pool.length) + pool.length) % pool.length]
  return { game, side: game.result === '1-0' ? 'w' : 'b' }
}

/** Today's game; tries the next event when one can't be read. */
export async function loadDaily(now: Date = new Date()): Promise<DailyGuess | undefined> {
  const day = dayNumber(now)
  for (let i = 0; i < DAILY_TOURS.length; i++) {
    const tourId = DAILY_TOURS[(day + i) % DAILY_TOURS.length]
    const answer = await ProApi.tourPgn(tourId, 24 * 60 * 60 * 1000).catch(() => undefined)
    const pick = answer ? pickDaily(answer.data, day) : undefined
    if (pick) return { ...pick, tourId, fen: fenAfter(pick.game.pgn, 30) }
  }
  return undefined
}

/** One pro game to guess a day for free players; Coach Pro is unlimited. */
export const ProGuessAllowance = {
  canGuess(gameId: string, isPro: boolean, now: Date = new Date(), last = { day: readPref('pro.guessDay'), gameId: readPref('pro.guessGameId') }): boolean {
    if (isPro) return true
    return last.day !== dayKey(now) || last.gameId === gameId
  },
  /** Called when a guess on a pro game starts. */
  async record(gameId: string, now: Date = new Date()): Promise<void> {
    if (readPref('pro.guessDay') === dayKey(now) && readPref('pro.guessGameId') === gameId) return
    await writePref('pro.guessDay', dayKey(now))
    await writePref('pro.guessGameId', gameId)
  },
}
