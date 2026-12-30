import { expect, test } from 'vitest'
import { Rules } from '../../core/rules/Rules'
import { BoardInteraction } from './BoardInteraction'

const start = Rules.startFen

test('tap selects own piece and lists its targets', () => {
  const i = new BoardInteraction()
  expect(i.tap('e2', start, 'w')).toEqual({ kind: 'selected', square: 'e2', targets: ['e3', 'e4'] })
  expect(i.tap('e4', start, 'w')).toEqual({ kind: 'move', uci: 'e2e4' })
  expect(i.selected).toBeUndefined()
})

test('tap on the other side or the wrong turn clears', () => {
  const i = new BoardInteraction()
  expect(i.tap('e7', start, 'w').kind).toBe('cleared')
  expect(i.tap('e2', start, 'b').kind).toBe('cleared')
})

test('tapping the selected piece again deselects; another own piece reselects', () => {
  const i = new BoardInteraction()
  i.tap('g1', start, 'w')
  expect(i.tap('g1', start, 'w').kind).toBe('cleared')
  i.tap('g1', start, 'w')
  expect(i.tap('b1', start, 'w')).toEqual({ kind: 'selected', square: 'b1', targets: ['a3', 'c3'] })
})

test('drop plays legal moves and keeps the selection on illegal ones', () => {
  const i = new BoardInteraction()
  expect(i.drop('g1', 'f3', start, 'w')).toEqual({ kind: 'move', uci: 'g1f3' })
  expect(i.drop('g1', 'g3', start, 'w').kind).toBe('selected')
  expect(i.selected).toBe('g1')
})

test('promotion asks for the piece', () => {
  const fen = '8/4P1k1/8/8/8/8/8/4K3 w - - 0 1'
  const i = new BoardInteraction()
  i.tap('e7', fen, 'w')
  expect(i.tap('e8', fen, 'w')).toEqual({ kind: 'needsPromotion', from: 'e7', to: 'e8' })
})
