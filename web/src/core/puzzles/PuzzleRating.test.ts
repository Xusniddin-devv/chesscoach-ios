import { expect, test } from 'vitest'
import { PuzzleRating } from './PuzzleRating'

test('evenPuzzleIsWorthHalfOfK', () => {
  expect(PuzzleRating.delta(1000, 1000, true)).toBe(12)
  expect(PuzzleRating.delta(1000, 1000, false)).toBe(-12)
})

test('harderPuzzlesPayMoreAndCostLess', () => {
  expect(PuzzleRating.delta(800, 1200, true)).toBeGreaterThan(12)
  expect(PuzzleRating.delta(800, 1200, false)).toBeGreaterThan(-12)
  expect(PuzzleRating.updated(110, 2400, false)).toBeGreaterThanOrEqual(100)
})
