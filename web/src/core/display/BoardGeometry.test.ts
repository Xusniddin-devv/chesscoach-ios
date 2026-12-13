import { expect, test } from 'vitest'
import { BoardGeometry } from './BoardGeometry'

test('geometryBothOrientations', () => {
  expect(BoardGeometry.rect('a1', 'w', 800)).toEqual({ x: 0, y: 700, width: 100, height: 100 })
  expect(BoardGeometry.rect('a1', 'b', 800)).toEqual({ x: 700, y: 0, width: 100, height: 100 })
  expect(BoardGeometry.square({ x: 750, y: 50 }, 'w', 800)).toBe('h8')
  expect(BoardGeometry.square({ x: 801, y: 50 }, 'w', 800)).toBeUndefined()
})
