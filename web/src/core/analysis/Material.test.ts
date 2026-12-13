import { expect, test } from 'vitest'
import { Rules } from '../rules/Rules'
import { capturedValue, isEnPrise, isSacrifice, pieceValue } from './Material'

test('pieceValues', () => {
  expect(pieceValue('p')).toBe(1)
  expect(pieceValue('n')).toBe(3)
  expect(pieceValue('b')).toBe(3)
  expect(pieceValue('r')).toBe(5)
  expect(pieceValue('q')).toBe(9)
  expect(pieceValue('k')).toBe(100)
})

test('evenQueenTradeIsNotASacrifice', () => {
  const before = '6k1/8/6q1/8/8/6Q1/5P2/6K1 b - - 0 1'
  const after = Rules.apply('g6g3', before)!.fenAfter
  expect(isEnPrise(after, 'g6g3', 'b')).toBe(true)
  expect(capturedValue(before, 'g6g3')).toBe(9)
  expect(isSacrifice(before, after, 'g6g3', 'b')).toBe(false)
})

test('rookOfferedToPawnIsASacrifice', () => {
  const before = '4k3/8/3p4/8/8/8/8/2R1K3 w - - 0 1'
  const after = Rules.apply('c1c5', before)!.fenAfter
  expect(isSacrifice(before, after, 'c1c5', 'w')).toBe(true)
})

test('enPassantCapturedValueIsOne', () => {
  expect(capturedValue('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6')).toBe(1)
})
