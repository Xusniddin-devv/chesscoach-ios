// The repertoire from fixture games (both colours, reviewed and not, plus games that must be left
// out), its insights, and a weak spot played through as a drill.
import { beforeAll, describe, expect, test } from 'vitest'
import type { Verdict } from '../analysis/Classifier'
import { makeGameAnalysis } from '../analysis/GameAnalysis'
import type { MoveClass } from '../analysis/MoveClass'
import { OpeningBook } from '../analysis/OpeningBook'
import { LessonPlayer } from '../lessons/LessonPlayer'
import { makeSnapshot, type GameResult, type GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, START_FEN, type Color } from '../rules/Rules'
import { drillHref, drillLesson, parseDrillQuery } from './Drill'
import { buildRepertoire, familyOf, firstBigMistake, insightsOf, mainLine, nodeAt, scoreOf } from './Repertoire'

beforeAll(async () => {
  await OpeningBook.load()
})

interface Mistake {
  ply: number
  cls: MoveClass
  best: string
  pv?: string[]
  drop?: number
}

function verdict(ply: number, uci: string, san: string, fenBefore: string, cls: MoveClass, best = '', pv: string[] = [], drop = 0): Verdict {
  const mover: Color = ply % 2 === 1 ? 'w' : 'b'
  const bestSan = best ? (Rules.apply(best, fenBefore)?.san ?? best) : ''
  return {
    ply,
    san,
    uci,
    mover,
    classification: cls,
    cpLoss: 0,
    winDrop: drop,
    evalWhiteCp: 0,
    bestMove: best || uci,
    bestSan: bestSan || san,
    bestLineSan: [],
    motifs: [],
    facts: { fenBefore, fenAfter: '', playedUci: uci, playedSan: san, bestUci: best, bestPv: pv, bestReplyUci: '', cpLoss: 0, evalAfterWhiteCp: 0, moveNumber: Math.ceil(ply / 2), mover },
  }
}

/** A game from SAN; `review` adds a full analysis (every move good, except the mistakes). */
function game(id: string, color: Color, sans: string, result: GameResult, o: { review?: Mistake[]; source?: string } = {}): GameSnapshot {
  let fen = START_FEN
  const moves: string[] = []
  const out: string[] = []
  const verdicts: Verdict[] = []
  sans.split(' ').forEach((san, i) => {
    const uci = Rules.uci(san, fen)
    if (!uci) throw new Error(`${id}: ${san}`)
    const applied = Rules.apply(uci, fen)!
    const m = o.review?.find((x) => x.ply === i + 1)
    verdicts.push(verdict(i + 1, uci, applied.san, fen, m?.cls ?? 'good', m?.best, m?.pv, m?.drop))
    moves.push(uci)
    out.push(applied.san)
    fen = applied.fenAfter
  })
  const s = makeSnapshot({
    id,
    date: new Date(2026, 11, Number(id.replace(/\D/g, '')) || 1),
    botId: 'ron',
    userColor: color,
    mode: 'training',
    startFen: START_FEN,
    moves,
    sans: out,
    result,
    verdicts: [],
    analysisVersion: 1,
    playerRatingUsed: 1200,
    source: o.source,
  })
  if (o.review) s.analysis = makeGameAnalysis({ depth: 14, verdicts, whiteWin: verdicts.map(() => 50).concat(50), accuracyWhite: 80, accuracyBlack: 80 })
  return s
}

const FRIED = 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 d4 exd4'
// White: 6.d4 is the spot; the review says 6.Nxf7 (Fried Liver) is the fix, the engine line follows.
const fix = { ply: 11, cls: 'mistake' as const, best: 'g5f7', pv: ['g5f7', 'e8f7', 'd1f3', 'f7e6'], drop: 14 }

const GAMES: GameSnapshot[] = [
  game('w1', 'w', `${FRIED} O-O Be7`, '0-1', { review: [fix] }),
  game('w2', 'w', `${FRIED} Bxd5 Qxd5`, '0-1', { review: [{ ...fix, drop: 22, cls: 'blunder' }] }),
  game('w3', 'w', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6', '1-0', { review: [] }),
  game('w4', 'w', 'd4 d5 c4 e6 Nc3 Nf6', '1/2-1/2'),
  game('w5', 'w', 'e4 c5 h3 Nc6 Nf3 e5', '0-1'),
  game('w6', 'w', 'e4 c5 h3 d6 Nf3 Nf6', '0-1'),
  game('b1', 'b', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', '0-1'),
  game('b2', 'b', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7', '1-0', { review: [{ ply: 10, cls: 'inaccuracy', best: 'a7a6', drop: 6 }] }),
  game('b3', 'b', 'd4 Nf6 c4 e6 Nc3 Bb4', '1-0'),
  // Never part of the repertoire: the analysis board, a pro game, an unfinished game.
  game('x1', 'w', 'e4 e5 Nf3 Nc6', '1-0', { source: 'freeplay' }),
  game('x2', 'b', 'e4 e5 Nf3 Nc6', '0-1', { source: 'pro' }),
  game('x3', 'w', 'e4 e5 Nf3 Nc6', '*'),
]

describe('repertoire tree', () => {
  test('White: games and score by move, most played first', () => {
    const r = buildRepertoire(GAMES, 'w', OpeningBook)
    expect(r.tally).toEqual({ games: 6, wins: 1, draws: 1, losses: 4 })
    expect(r.root.children.map((c) => [c.san, c.games])).toEqual([['e4', 5], ['d4', 1]])
    const e4 = r.root.children[0]
    expect(e4.children.map((c) => c.san)).toEqual(['e5', 'c5'])
    expect(scoreOf(e4)).toBe(20)
    const bc4 = nodeAt(r.root, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'])!
    expect(bc4.games).toBe(3)
    expect(bc4.opening?.name).toBe('Italian Game')
    expect(bc4.children.map((c) => c.san)).toEqual(['Nf6', 'Bc5'])
    expect(nodeAt(r.root, ['a2a3'])).toBeUndefined()
    expect(mainLine(r.root, 4).map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
  })

  test('openings by family, with score; pro, analysis-board and unfinished games left out', () => {
    const w = buildRepertoire(GAMES, 'w', OpeningBook)
    expect(w.openings.map((o) => [o.name, o.games, scoreOf(o)])).toEqual([
      ['Italian Game', 3, 33],
      ['Sicilian Defense', 2, 0],
      ["Queen's Gambit Declined", 1, 50],
    ])
    const b = buildRepertoire(GAMES, 'b', OpeningBook)
    expect(b.tally.games).toBe(3)
    expect(b.openings.map((o) => o.name)).toEqual(['Sicilian Defense', 'Nimzo-Indian Defense'])
    expect(b.openings[0]).toMatchObject({ name: 'Sicilian Defense', games: 2, wins: 1, losses: 1 })
    expect(familyOf('Sicilian Defense: Najdorf Variation, English Attack')).toBe('Sicilian Defense')
  })

  test('weak spots: reviewed mistakes grouped by position, then book exits in lost games', () => {
    const r = buildRepertoire(GAMES, 'w', OpeningBook)
    const [first, second] = r.weakSpots
    expect(first).toMatchObject({ kind: 'mistake', games: 2, losses: 2, moveNumber: 6, drop: 18 })
    expect(first.played).toEqual({ uci: 'd2d4', san: 'd4' })
    expect(first.fix).toEqual({ uci: 'g5f7', san: 'Nxf7', line: ['g5f7', 'e8f7', 'd1f3', 'f7e6'] })
    expect(first.sans.join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5')
    expect(first.opening?.name).toContain('Two Knights')
    expect(first.gameIds.sort()).toEqual(['w1', 'w2'])
    // 2.h3 left the book in both lost Sicilians: one spot, no stored fix (the engine finds it).
    expect(second).toMatchObject({ kind: 'book', games: 2, losses: 2, moveNumber: 2, played: { uci: 'h2h3', san: 'h3' } })
    expect(second.fix).toBeUndefined()
    expect(r.weakSpots).toHaveLength(2)
    // One such loss alone is no pattern.
    expect(buildRepertoire([GAMES[4]], 'w', OpeningBook).weakSpots).toEqual([])
    // Black: only an inaccuracy (not big) in a reviewed game, and unreviewed losses never left the book first.
    expect(buildRepertoire(GAMES, 'b', OpeningBook).weakSpots).toEqual([])
  })

  test('a big mistake after move 12 is no line to fix', () => {
    const long = 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O a4 a6 Re1 Ba7 h3 h6 Nbd2 Re8 Nf1 Be6 Bxe6 Rxe6 Ng3 d5'
    const g = game('w8', 'w', long, '0-1', { review: [{ ply: 25, cls: 'blunder', best: 'd1b3' }] })
    expect(firstBigMistake(g)?.ply).toBe(25)
    expect(buildRepertoire([g], 'w', OpeningBook).weakSpots).toEqual([])
  })

  test('first big mistake ignores the opponent, small mistakes and moves after move 20', () => {
    expect(firstBigMistake(GAMES[0])?.ply).toBe(11)
    expect(firstBigMistake(GAMES[7])).toBeUndefined()
    const late = game('w9', 'w', FRIED, '0-1', { review: [{ ply: 12, cls: 'blunder', best: 'd8d4' }] })
    expect(firstBigMistake(late)).toBeUndefined()
  })

  test('book exit: median move where the player left the book first', () => {
    const w = buildRepertoire(GAMES, 'w', OpeningBook)
    expect(w.bookExit).toBeGreaterThanOrEqual(2)
    expect(w.bookExit).toBeLessThanOrEqual(6)
  })
})

describe('insights', () => {
  test('loses most, costs most, book exit; at most three', () => {
    const reps = [buildRepertoire(GAMES, 'w', OpeningBook), buildRepertoire(GAMES, 'b', OpeningBook)]
    const ins = insightsOf(reps)
    expect(ins).toHaveLength(3)
    expect(ins[0]).toMatchObject({ kind: 'losesMost', color: 'w', opening: { name: 'Sicilian Defense' } })
    expect(ins[1]).toMatchObject({ kind: 'costsMost', color: 'w' })
    expect(ins[2].kind).toBe('leavesBook')
    expect(insightsOf(reps, 10).some((i) => i.kind === 'bestIn')).toBe(false)
  })

  test('nothing to say from no games', () => {
    expect(insightsOf([buildRepertoire([], 'w', OpeningBook)])).toEqual([])
  })
})

describe('drill', () => {
  const spot = () => buildRepertoire(GAMES, 'w', OpeningBook).weakSpots[0]

  test('your moves, the fix, then the engine line, ending on your move', () => {
    const w = spot()
    const lesson = drillLesson({ color: 'w', path: w.path, fix: w.fix!.line, played: w.played.uci, title: 'Italian Game' })!
    expect(lesson.goal).toBe('line')
    expect(lesson.steps.map((s) => s.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+')
    expect(lesson.steps.filter((s) => s.side === 'user')).toHaveLength(7)
    expect(lesson.steps[10].explanation).toBe('You played d4 here. Find better.')
    expect(lesson.steps.at(-1)?.side).toBe('user')
  })

  test('progression: the opponent answers by itself, a wrong move is refused with a hint', () => {
    const w = spot()
    const p = new LessonPlayer(drillLesson({ color: 'w', path: w.path, fix: w.fix!.line, played: w.played.uci })!)
    let done = 0
    while (p.status.kind !== 'completed') {
      if (p.status.kind === 'autoTurn') {
        p.playAuto()
        continue
      }
      expect(p.status.kind).toBe('userTurn')
      const expected = p.expectedMove!
      if (expected === 'g5f7') {
        // The old move again: not played, the piece to move lights up, then the whole move.
        expect(p.submit('d2d4')).toBe('wrong')
        expect(p.hintLevel).toBe(1)
        expect(p.submit('a2a3')).toBe('wrong')
        expect(p.hintLevel).toBe(2)
        expect(p.submit('e1e5')).toBe('illegal')
      }
      expect(p.submit(expected)).toBe('accepted')
      expect(p.hintLevel).toBe(0)
      done += 1
    }
    expect(done).toBe(7)
    expect(p.userMovesDone).toBe(7)
    expect(p.played).toHaveLength(13)
  })

  test('Black drill: the first move is the opponent’s; a fix for the wrong side is refused', () => {
    const lesson = drillLesson({ color: 'b', path: ['e2e4', 'c7c5', 'g1f3'], fix: ['d7d6', 'd2d4'] })!
    expect(lesson.steps.map((s) => s.side)).toEqual(['auto', 'user', 'auto', 'user'])
    const p = new LessonPlayer(lesson)
    expect(p.status.kind).toBe('autoTurn')
    expect(drillLesson({ color: 'w', path: ['e2e4', 'c7c5', 'g1f3'], fix: ['d7d6'] })).toBeUndefined()
    expect(drillLesson({ color: 'b', path: ['e2e4', 'c7c5', 'g1f3'], fix: [] })).toBeUndefined()
    expect(drillLesson({ color: 'b', path: ['e2e5'], fix: ['d7d6'] })).toBeUndefined()
  })

  test('links round-trip; edited links are refused', () => {
    const w = spot()
    const href = drillHref({ color: 'w', path: w.path, fix: w.fix!.line, played: w.played.uci })
    expect(href.startsWith('/you/openings/drill?')).toBe(true)
    expect(parseDrillQuery(href.split('?')[1])).toEqual({ color: 'w', path: w.path, fix: w.fix!.line, played: 'd2d4' })
    expect(parseDrillQuery('c=b&line=e2e4-c7c5')).toEqual({ color: 'b', path: ['e2e4', 'c7c5'], fix: [], played: undefined })
    expect(parseDrillQuery('c=x&line=e2e4')).toBeUndefined()
    expect(parseDrillQuery('c=w&line=e2e4-<b>')).toBeUndefined()
    expect(parseDrillQuery('c=w&line=e2e5')).toBeUndefined()
    expect(parseDrillQuery('c=w&line=e2e4&played=zz')).toBeUndefined()
  })
})
