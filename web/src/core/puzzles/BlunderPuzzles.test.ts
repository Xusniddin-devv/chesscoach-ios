import { beforeAll, expect, test } from 'vitest'
import { classifyPlayed, type Verdict } from '../analysis/Classifier'
import { makeGameAnalysis } from '../analysis/GameAnalysis'
import type { MoveClass } from '../analysis/MoveClass'
import type { PVLine, Score } from '../engine/EngineTypes'
import { SnapshotSource, makeSnapshot, type GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, type Color } from '../rules/Rules'
import { BlunderPuzzles } from './BlunderPuzzles'
import { isServable, makePuzzle, solverColor, solverMoveCount, solvingFen, firstSolverIndex } from './Puzzle'
import { PuzzleBank } from './PuzzleBank'
import { PuzzleSolver } from './PuzzleSolver'

beforeAll(async () => {
  await PuzzleBank.load()
})

const knightFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'
const gameId = '6F1C2B3A-4D5E-4F60-8172-93A4B5C6D7E8'
const pv = (score: Score, moves: string[]): PVLine => ({ multipv: 1, depth: 14, score, pv: moves })

function knightBlunder(cls: MoveClass = 'blunder', mover: Color = 'w'): Verdict {
  const v = classifyPlayed({
    fenBefore: knightFen, fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 3 3',
    playedUci: 'f3g5', playedSan: 'Ng5', mover: 'w', ply: 5,
    before: { bestMove: 'd2d4', lines: [pv({ cp: 20 }, ['d2d4', 'e5d4', 'f3d4', 'c6d4'])] },
    after: { bestMove: 'd8g5', lines: [pv({ cp: 300 }, ['d8g5'])] },
  })
  v.classification = cls
  v.mover = mover
  return v
}

function snapshot(verdicts: Verdict[], userColor: Color = 'w'): GameSnapshot {
  return makeSnapshot({
    id: gameId, date: new Date(1_790_000_000_000), botId: 'ron', userColor, mode: 'training', startFen: Rules.startFen,
    moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f3g5'], sans: ['e4', 'e5', 'Nf3', 'Nc6', 'Ng5'], result: '*', verdicts,
    analysisVersion: 1, playerRatingUsed: 800,
  })
}

test('blunderBecomesPuzzleWithOpponentSetupAndBestLine', () => {
  const puzzles = BlunderPuzzles.from(snapshot([knightBlunder()]))
  expect(puzzles.length).toBe(1)
  const p = puzzles[0]
  expect(p.id).toBe(`${gameId}-5`)
  expect(p.hasSetupMove).toBe(true)
  expect(p.moves).toEqual(['b8c6', 'd2d4', 'e5d4', 'f3d4'])
  expect(solvingFen(p)).toBe(knightFen)
  expect(solverColor(p)).toBe('w')
  expect(p.rating).toBe(800)
  expect(p.themes).toContain('blunder')

  const solver = new PuzzleSolver(p)
  solver.playSetup()
  expect(solver.submit('f3g5')).toEqual({ kind: 'wrong' })
  solver.retry()
  expect(solver.submit('d2d4')).toEqual({ kind: 'solved' })
})

test('onlyTheUsersMistakesBecomePuzzles', () => {
  expect(BlunderPuzzles.from(snapshot([knightBlunder('inaccuracy'), knightBlunder('best')]))).toEqual([])
  expect(BlunderPuzzles.from(snapshot([knightBlunder()], 'b'))).toEqual([])
  expect(BlunderPuzzles.from(snapshot([knightBlunder('miss')])).length).toBe(1)
  expect(BlunderPuzzles.from(snapshot([knightBlunder('mistake')])).length).toBe(1)
})

test('blunderPuzzleWithoutGameHistoryHasNoSetup', () => {
  const snap = snapshot([knightBlunder()])
  snap.moves = []
  const p = BlunderPuzzles.from(snap)[0]
  expect(p.hasSetupMove).toBe(false)
  expect(p.fen).toBe(knightFen)
  expect(p.moves).toEqual(['d2d4', 'e5d4', 'f3d4'])
})

test('analysisVerdictsWinOverLiveVerdicts', () => {
  const snap = snapshot([])
  snap.analysis = makeGameAnalysis({ depth: 14, verdicts: [knightBlunder()], whiteWin: [], accuracyWhite: 0, accuracyBlack: 0 })
  expect(BlunderPuzzles.from(snap).length).toBe(1)
})

test('fixItPutsTheHabitsOwnPositionsFirstThenFillsFromTheBank', () => {
  const blunder = knightBlunder()
  const motif = blunder.motifs[0]
  expect(motif).toBeDefined()
  const own = BlunderPuzzles.fixIt(motif, [snapshot([blunder])], 800, 5)
  expect(own.length).toBe(5)
  expect(own[0]?.id).toBe(`${gameId}-5`)
  const themes = new Set(PuzzleBank.themes(motif))
  expect(own.slice(1).every((p) => p.themes.some((x) => themes.has(x)))).toBe(true)
  expect(new Set(own.map((p) => p.id)).size).toBe(5)
})

test('fixItSkipsAnalysisBoardLines', () => {
  const line = snapshot([knightBlunder()])
  line.source = SnapshotSource.freeplay
  const picked = BlunderPuzzles.fixIt('hanging-piece', [line], 800, 3)
  expect(picked.some((p) => p.id.startsWith(gameId))).toBe(false)
})

test('aFailureOnALaterMoveNamesThatMoveNotTheKeyMove', () => {
  const p = { ...BlunderPuzzles.from(snapshot([knightBlunder()]))[0], endsAfterKeyMove: false }
  const solver = new PuzzleSolver(p)
  solver.playSetup()
  expect(solver.expectedSan).toBe('d4')
  solver.submit('d2d4')
  solver.playReply()
  expect(solver.submit('f3g5')).toEqual({ kind: 'wrong' })
  expect(solver.expectedMove).toBe('f3d4')
  expect(solver.expectedSan).toBe('Nxd4')
  expect(solver.failedOnKeyMove).toBe(false)
  solver.retry()
  expect(solver.expectedSan).toBe('d4')
  expect(solver.submit('b1c3')).toEqual({ kind: 'wrong' })
  expect(solver.expectedSan).toBe('d4')
  expect(solver.failedOnKeyMove).toBe(true)
})

test('aPuzzleWhoseKeyMoveIsNotLegalWhereTheSolverStartsIsDropped', () => {
  const v = knightBlunder()
  v.facts.fenBefore = 'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3'
  expect(BlunderPuzzles.from(snapshot([v]))).toEqual([])

  expect(isServable(makePuzzle({ id: 'ok', fen: knightFen, moves: ['d2d4', 'e5d4', 'f3d4'], rating: 800, themes: [], hasSetupMove: false }))).toBe(true)
  expect(isServable(makePuzzle({ id: 'r', fen: v.facts.fenBefore, moves: ['d2d4'], rating: 800, themes: [], hasSetupMove: false }))).toBe(false)
  expect(isServable(makePuzzle({ id: 's', fen: Rules.startFen, moves: ['e2e4', 'e2e4'], rating: 800, themes: [] }))).toBe(false)
  expect(isServable(makePuzzle({ id: 'e', fen: Rules.startFen, moves: ['e2e4'], rating: 800, themes: [] }))).toBe(false)
  expect(PuzzleBank.all.every(isServable)).toBe(true)
}, 60_000)

test('anOwnMistakePuzzleIsSolvedAfterTheKeyMoveAndDemonstratesTheRest', () => {
  const p = BlunderPuzzles.from(snapshot([knightBlunder()]))[0]
  expect(p.endsAfterKeyMove).toBe(true)
  expect(solverMoveCount(p)).toBe(1)
  const solver = new PuzzleSolver(p)
  solver.playSetup()
  expect(solver.submit('d2d4')).toEqual({ kind: 'solved' })
  expect(solver.status).toBe('solved')
  expect(solver.solvedClean).toBe(true)
  expect(solver.playDemo()).toBe('e5d4')
  expect(solver.playDemo()).toBe('f3d4')
  expect(solver.playDemo()).toBeUndefined()
  expect(solver.status).toBe('solved')
})

test('aBankPuzzleKeepsItsFullLine', () => {
  const bank = PuzzleBank.all.find((p) => solverMoveCount(p) > 1)!
  expect(bank.endsAfterKeyMove).toBe(false)
  const solver = new PuzzleSolver(bank)
  solver.playSetup()
  expect(solver.submit(bank.moves[firstSolverIndex(bank)]).kind).toBe('correct')
  expect(solver.status).toBe('replying')
  expect(solver.playDemo()).toBeUndefined()
})
