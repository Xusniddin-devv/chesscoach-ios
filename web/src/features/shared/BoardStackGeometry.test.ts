import { expect, test } from 'vitest'
import { boardStackGeometry } from './BoardStackGeometry'

const phone = { width: 390, height: 700, margin: 8, above: 80, below: 82 }

test('no card: full width, centred', () => {
  const g = boardStackGeometry({ ...phone, covered: 0 })
  expect(g.side).toBe(374)
  expect(g.top).toBe((700 - 80 - 374 - 82) / 2)
})

test('card shrinks first by up to 8%, then moves the stack up', () => {
  const g = boardStackGeometry({ ...phone, covered: 300 })
  expect(g.side).toBeLessThan(374)
  expect(g.top + 80 + g.side).toBeCloseTo(400)
})

test('moves first keeps the side while there is room', () => {
  const g = boardStackGeometry({ ...phone, covered: 146, kept: 44, movesFirst: true })
  expect(g.side).toBe(374)
  expect(g.top + 80 + 374 + 44).toBeLessThanOrEqual(700 - 146 + 1e-9)
})
