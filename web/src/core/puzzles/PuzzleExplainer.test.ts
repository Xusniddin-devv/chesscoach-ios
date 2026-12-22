import { beforeAll, expect, test } from 'vitest'
import { makePuzzle } from './Puzzle'
import { PuzzleBank } from './PuzzleBank'
import { PuzzleExplainer } from './PuzzleExplainer'

const puzzle = (fen: string, moves: string[], themes: string[]) =>
  makePuzzle({ id: 't', fen, moves, rating: 1000, themes, hasSetupMove: false })

beforeAll(async () => {
  await PuzzleBank.load()
})

test('forkNamesBothTargetsAsChips', () => {
  const p = puzzle('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', ['d5c7'], ['fork'])
  expect(PuzzleExplainer.line(p)).toBe('**Nc7+** hits the king on [e8] and the rook on [a8] at once.')
})

test('backRankMate', () => {
  const p = puzzle('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', ['a1a8'], ['mateIn1', 'backRankMate'])
  expect(PuzzleExplainer.line(p)).toBe('**Ra8#** mates on the back rank.')
})

test('hangingPieceIsTaken', () => {
  const p = puzzle('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', ['d1d5'], ['hangingPiece'])
  expect(PuzzleExplainer.line(p)).toBe('**Rxd5** takes the queen on [d5]. Nothing was guarding it.')
})

test('everyBankPuzzleGetsALine', () => {
  for (const p of PuzzleBank.all.slice(0, 500)) expect(PuzzleExplainer.line(p), p.id).toBeDefined()
})
