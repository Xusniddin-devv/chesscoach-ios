import { beforeAll, expect, test } from 'vitest'
import { calendarFor } from '../calendar'
import { Rules } from '../rules/Rules'
import { makePuzzle, solverMoveCount, solvingFen } from './Puzzle'
import { PuzzleBank, inRange } from './PuzzleBank'
import { PuzzleSolver } from './PuzzleSolver'

beforeAll(async () => {
  await PuzzleBank.load()
})

/** Lichess 0S92h (mate in 3): White's Re6 is the setup; Black mates with Rc1+, Rxe1+, Rxf1#. */
const mateIn3 = makePuzzle({
  id: '0S92h', fen: '2r3k1/p3n1p1/1p2q2p/3p1p2/5P2/P4Q2/6PP/4R2K w - - 0 43',
  moves: ['e1e6', 'c8c1', 'e6e1', 'c1e1', 'f3f1', 'e1f1'], rating: 447, themes: ['mateIn3'],
})

/** Black's Kh8 sets up a back-rank mate; Re8# and Ra8# both mate. */
const twoMates = makePuzzle({ id: 'two-mates', fen: '6k1/5ppp/8/8/8/8/5PPP/R3R1K1 b - - 0 1', moves: ['g8h8', 'e1e8'], rating: 600, themes: ['mateIn1'] })

test('puzzleSolverPlaysSetupThenAlternates', () => {
  const s = new PuzzleSolver(mateIn3)
  expect(s.status).toBe('setup')
  expect(s.solverColor).toBe('b')
  expect(solverMoveCount(mateIn3)).toBe(3)
  expect(s.playSetup()).toBe('e1e6')
  expect(s.status).toBe('solving')
  expect(s.submit('c8c1')).toEqual({ kind: 'correct', reply: 'e6e1' })
  expect(s.playReply()).toBe('e6e1')
  expect(s.submit('c1e1')).toEqual({ kind: 'correct', reply: 'f3f1' })
  s.playReply()
  expect(s.submit('e1f1')).toEqual({ kind: 'solved' })
  expect(s.solvedClean).toBe(true)
  expect(s.played).toEqual(mateIn3.moves)
})

test('puzzleSolverFailsOnWrongMoveAndRetries', () => {
  const s = new PuzzleSolver(mateIn3)
  s.playSetup()
  expect(s.submit('c8c2')).toEqual({ kind: 'wrong' })
  expect(s.status).toBe('failed')
  expect(s.wrongMove).toBe('c8c2')
  expect(s.expectedMove).toBe('c8c1')
  s.retry()
  expect(s.status).toBe('solving')
  expect(s.fen).toBe(solvingFen(mateIn3))
  expect(s.failures).toBe(1)
  s.submit('c8c1'); s.playReply()
  s.submit('c1e1'); s.playReply()
  expect(s.submit('e1f1')).toEqual({ kind: 'solved' })
  expect(s.solvedClean).toBe(false)
})

test('puzzleSolverRejectsIllegalAndOutOfTurnMoves', () => {
  const s = new PuzzleSolver(mateIn3)
  expect(s.submit('c8c1')).toEqual({ kind: 'illegal' })
  s.playSetup()
  expect(s.submit('c8c9')).toEqual({ kind: 'illegal' })
  expect(s.submit('e6e1')).toEqual({ kind: 'illegal' })
  expect(s.status).toBe('solving')
})

test('puzzleSolverAcceptsAnyMateWhenTheExpectedMoveMates', () => {
  const s = new PuzzleSolver(twoMates)
  s.playSetup()
  expect(s.submit('a1a8')).toEqual({ kind: 'solved' })
  expect(s.solvedClean).toBe(true)
})

test('puzzleSolverHintShowsFromSquareAndCostsTheCleanSolve', () => {
  const s = new PuzzleSolver(twoMates)
  s.playSetup()
  expect(s.hintSquare).toBeUndefined()
  s.showHint()
  expect(s.hintSquare).toBe('e1')
  expect(s.submit('e1e8')).toEqual({ kind: 'solved' })
  expect(s.solvedClean).toBe(false)
})

test('puzzleWithoutSetupStartsSolving', () => {
  const p = makePuzzle({ id: 'x', fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', moves: ['a1a8'], rating: 500, themes: [], hasSetupMove: false })
  const s = new PuzzleSolver(p)
  expect(s.status).toBe('solving')
  expect(s.solverColor).toBe('w')
  expect(s.submit('a1a8')).toEqual({ kind: 'solved' })
})

// MARK: Bank

test('bankLoadsSixThousandPuzzlesAcrossBands', () => {
  const all = PuzzleBank.all
  expect(all.length).toBe(6000)
  expect(new Set(all.map((p) => p.id)).size).toBe(all.length)
  for (let lower = 400; lower < 2400; lower += 100) {
    expect(all.filter((p) => p.rating >= lower && p.rating < lower + 100).length).toBe(300)
  }
  for (const theme of PuzzleBank.practiceThemes) {
    expect(all.filter((p) => p.themes.includes(theme)).length, theme).toBeGreaterThanOrEqual(100)
  }
})

test('bankPuzzlesAreLegalLines', () => {
  for (const p of PuzzleBank.all) {
    expect(p.moves.length >= 2, p.id).toBe(true)
    expect(p.moves.length % 2, `${p.id} ends on the solver's move`).toBe(0)
    expect(Rules.fen(p.fen, p.moves), p.id).toBeDefined()
  }
}, 60_000)

test('bankFiltersByBandThemeAndExclusion', () => {
  const band = PuzzleBank.band(800)
  expect(band).toEqual({ lowerBound: 700, upperBound: 900 })
  const forks = PuzzleBank.puzzles(band, 'fork')
  expect(forks.length).toBeGreaterThan(0)
  expect(forks.every((p) => inRange(band, p.rating) && p.themes.includes('fork'))).toBe(true)
  const first = forks[0].id
  expect(PuzzleBank.puzzles(band, 'fork', new Set([first])).some((p) => p.id === first)).toBe(false)
  expect(PuzzleBank.band(300)).toEqual({ lowerBound: 400, upperBound: 600 })
  expect(PuzzleBank.band(2400)).toEqual({ lowerBound: 2200, upperBound: 2400 })
})

test('dailyHashMatchesWebAndIsDeterministic', () => {
  expect(PuzzleBank.hashString('2026-06-11')).toBe(1_161_814_716)
  expect(PuzzleBank.hashString('2026-11-24')).toBe(1_162_589_316)
  const utc = calendarFor('UTC')
  const d1 = utc.date(2026, 11, 24, 1)
  const d2 = utc.date(2026, 11, 24, 23)
  const d3 = utc.date(2026, 11, 25, 1)
  expect(PuzzleBank.dayKey(d1, utc)).toBe('2026-11-24')
  const a = PuzzleBank.daily(d1, utc)
  expect(a).toBeDefined()
  expect(a).toEqual(PuzzleBank.daily(d2, utc))
  expect(a).not.toEqual(PuzzleBank.daily(d3, utc))
  expect(inRange(PuzzleBank.dailyBand, a!.rating)).toBe(true)
})

test('weaknessMapsMotifsToThemes', () => {
  expect(PuzzleBank.themes('hanging-piece')).toEqual(['hangingPiece'])
  expect(PuzzleBank.themes('allowed-fork')).toEqual(['fork'])
  expect(PuzzleBank.themes('missed-mate')).toEqual(['mateIn1', 'mateIn2'])
  expect(PuzzleBank.themes('missed-capture')).toEqual(['hangingPiece', 'capturingDefender'])
  expect(PuzzleBank.themes('opening-principle')).toEqual(['opening'])
  const forks = PuzzleBank.forWeakness('allowed-fork', 800)
  expect(forks.length).toBeGreaterThan(0)
  expect(forks.every((p) => p.themes.includes('fork') && Math.abs(p.rating - 800) <= 300)).toBe(true)
})
