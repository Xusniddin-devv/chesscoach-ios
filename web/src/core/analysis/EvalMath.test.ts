import { expect, test } from 'vitest'
import { toCp, winPercent } from './EvalMath'

test('toCpEncodesMate', () => {
  expect(toCp({ mate: 3 }, 'w')).toBe(9970)
  expect(toCp({ mate: -2 }, 'w')).toBe(-9980)
  expect(toCp({ cp: 40 }, 'b')).toBe(-40)
})

test('toCpMateZeroMeansSideToMoveIsMated', () => {
  expect(toCp({ mate: 0 }, 'b')).toBe(10000)
  expect(toCp({ mate: 0 }, 'w')).toBe(-10000)
})

test('toCpStalemateCpZeroIsUnaffected', () => {
  expect(toCp({ cp: 0 }, 'b') === 0).toBe(true)
})

test('winPercentCurve', () => {
  expect(winPercent(0)).toBe(50)
  expect(Math.abs(winPercent(500) - 86.3) < 0.1).toBe(true)
  expect(winPercent(5000)).toBe(winPercent(1500))
  expect(Math.abs(winPercent(1500) - 99.6) < 0.01).toBe(true)
})
