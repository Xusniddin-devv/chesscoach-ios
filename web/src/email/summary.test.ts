// The weekly summary from fixture data in a real (fake-indexeddb) database: the week's games
// only, the week's mistake theme, the line to fix by name, puzzles solved this week, the rating
// change against a week ago. Nothing about the games themselves goes into it.
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, test } from 'vitest'
import type { Verdict } from '../core/analysis/Classifier'
import { makeGameAnalysis } from '../core/analysis/GameAnalysis'
import type { MoveClass } from '../core/analysis/MoveClass'
import type { Motif } from '../core/analysis/Motifs'
import { OpeningBook } from '../core/analysis/OpeningBook'
import { makeSnapshot, type GameResult, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { Rules, START_FEN, type Color } from '../core/rules/Rules'
import { ChessDB, newPuzzleProgress, putPuzzleProgress, putRatingSnapshot, saveGame, saveProfile, setPref, setStreak } from '../data/db'
import { loadWeeklySummary } from './summary'

const NOW = new Date(2026, 11, 14, 12, 0, 0)
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3600 * 1000)

beforeAll(async () => {
  await OpeningBook.load()
})

interface Mistake {
  ply: number
  cls: MoveClass
  motifs: Motif[]
  best?: string
}

function game(id: string, date: Date, color: Color, sans: string, result: GameResult, o: { review?: Mistake[]; accuracy?: number; source?: string } = {}): GameSnapshot {
  let fen = START_FEN
  const moves: string[] = []
  const out: string[] = []
  const verdicts: Verdict[] = []
  sans.split(' ').forEach((san, i) => {
    const uci = Rules.uci(san, fen)!
    const applied = Rules.apply(uci, fen)!
    const ply = i + 1
    const m = o.review?.find((x) => x.ply === ply)
    const mover: Color = ply % 2 === 1 ? 'w' : 'b'
    verdicts.push({
      ply, san: applied.san, uci, mover, classification: m?.cls ?? 'good', cpLoss: 0, winDrop: m ? 15 : 0, evalWhiteCp: 0,
      bestMove: m?.best ?? uci, bestSan: m?.best ? (Rules.apply(m.best, fen)?.san ?? '') : applied.san, bestLineSan: [], motifs: m?.motifs ?? [],
      facts: { fenBefore: fen, fenAfter: applied.fenAfter, playedUci: uci, playedSan: applied.san, bestUci: m?.best ?? '', bestPv: m?.best ? [m.best] : [], bestReplyUci: '', cpLoss: 0, evalAfterWhiteCp: 0, moveNumber: Math.ceil(ply / 2), mover },
    })
    moves.push(uci)
    out.push(applied.san)
    fen = applied.fenAfter
  })
  const s = makeSnapshot({ id, date, botId: 'ron', userColor: color, mode: 'training', startFen: START_FEN, moves, sans: out, result, verdicts: [], analysisVersion: 1, playerRatingUsed: 1200, source: o.source })
  if (o.review) {
    const acc = o.accuracy ?? 80
    s.analysis = makeGameAnalysis({ depth: 14, verdicts, whiteWin: verdicts.map(() => 50).concat(50), accuracyWhite: acc, accuracyBlack: acc })
  }
  return s
}

const FRIED = 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 d4 exd4'
const hung: Mistake = { ply: 11, cls: 'mistake', motifs: ['hanging-piece'], best: 'g5f7' }
const fork = (ply: number): Mistake => ({ ply, cls: 'blunder', motifs: ['allowed-fork'] })

let n = 0
async function fixture(): Promise<ChessDB> {
  const d = new ChessDB(`weekly-${++n}`)
  const games = [
    // This week: two lost Two Knights games with the same mistake, a win as Black, a draw.
    game('w1', daysAgo(1), 'w', `${FRIED} O-O Be7`, '0-1', { review: [hung], accuracy: 70 }),
    game('w2', daysAgo(2), 'w', `${FRIED} Bxd5 Qxd5`, '0-1', { review: [{ ...hung, cls: 'blunder' }], accuracy: 60 }),
    game('b1', daysAgo(3), 'b', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', '0-1', { review: [], accuracy: 92 }),
    game('d1', daysAgo(4), 'w', 'd4 d5 c4 e6 Nc3 Nf6', '1/2-1/2'),
    // Not this week's games: older, unfinished, the analysis board, a pro game.
    game('old', daysAgo(10), 'w', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6', '0-1', { review: [fork(3), fork(5), fork(7)] }),
    game('open', daysAgo(1), 'w', 'e4 e5 Nf3 Nc6', '*'),
    game('free', daysAgo(1), 'w', 'e4 e5 Nf3 Nc6', '1-0', { source: 'freeplay' }),
    game('pro', daysAgo(1), 'w', 'e4 e5 Nf3 Nc6', '1-0', { source: 'pro' }),
  ]
  for (const g of games) await saveGame(g, d)
  // A linked chess.com account: its rating is the player's rating, 1205 a week ago.
  await saveProfile({ platform: 'chesscom', username: 'someone', currentRating: 1240 }, d)
  await putRatingSnapshot({ day: '2026-12-06', rating: 1205, at: daysAgo(8) }, d)
  const solved = (id: string, when: Date) => ({ ...newPuzzleProgress(id, 'bank'), solvedCount: 1, lastSolved: when })
  await putPuzzleProgress(solved('p1', daysAgo(1)), d)
  await putPuzzleProgress(solved('p2', daysAgo(6)), d)
  await putPuzzleProgress(solved('p3', daysAgo(9)), d)
  await putPuzzleProgress({ ...newPuzzleProgress('p4', 'blunder'), failedCount: 2, lastAttempt: daysAgo(1) }, d)
  await setStreak({ count: 4, lastDay: NOW }, d)
  await setPref('rush.best', 18, d)
  return d
}

describe('loadWeeklySummary', () => {
  test('the week in numbers, from the saved data', async () => {
    const s = await loadWeeklySummary('uz', NOW, await fixture())
    expect(s).toEqual({
      v: 1,
      games: 4,
      wins: 1,
      losses: 2,
      draws: 1,
      accuracy: 74, // (70 + 60 + 92) / 3; the draw has no accuracy
      theme: 'hanging-piece', // this week's; overall it would be the old game's forks
      puzzles: 2,
      rushBest: 18,
      rating: 1240,
      ratingChange: 35,
      streak: 4,
      line: expect.stringContaining('Two Knights'),
      lang: 'uz',
    })
  })

  test('nothing personal: only the known fields, no game ids, moves or usernames', async () => {
    const s = await loadWeeklySummary('en', NOW, await fixture())
    expect(Object.keys(s).sort()).toEqual(['accuracy', 'draws', 'games', 'lang', 'line', 'losses', 'puzzles', 'rating', 'ratingChange', 'rushBest', 'streak', 'theme', 'v', 'wins'])
    const json = JSON.stringify(s)
    for (const leak of ['someone', 'w1', 'e2e4', 'ron', 'Nxf7']) expect(json).not.toContain(leak)
  })

  test('a new player: zeros and nulls', async () => {
    const s = await loadWeeklySummary('en', NOW, new ChessDB(`weekly-empty-${++n}`))
    expect(s).toEqual({ v: 1, games: 0, wins: 0, losses: 0, draws: 0, accuracy: null, theme: null, puzzles: 0, rushBest: null, rating: null, ratingChange: null, streak: 0, line: null, lang: 'en' })
  })
})
