import { beforeAll, expect, test } from 'vitest'
import { Rules } from '../rules/Rules'
import { OpeningBook } from './OpeningBook'

beforeAll(async () => {
  await OpeningBook.load()
})

test('italianGame', () => {
  const fen = Rules.fen(Rules.startFen, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'])!
  expect(OpeningBook.lookup(fen)?.name.includes('Italian')).toBe(true)
})

test('frenchDefense', () => {
  const fen = Rules.fen(Rules.startFen, ['e2e4', 'e7e6'])!
  expect(OpeningBook.lookup(fen)?.name).toBe('French Defense')
})

test('lookupIgnoresClocks', () => {
  const fen = Rules.fen(Rules.startFen, ['e2e4', 'e7e6'])!
  const altered = fen.split(' ').slice(0, 4).join(' ') + ' 7 42'
  expect(OpeningBook.lookup(altered)?.name).toBe('French Defense')
})

test('transpositionFindsSameOpening', () => {
  const a = Rules.fen(Rules.startFen, ['g1f3', 'e7e5', 'e2e4'])!
  const b = Rules.fen(Rules.startFen, ['e2e4', 'e7e5', 'g1f3'])!
  const na = OpeningBook.lookup(a)
  expect(na).toBeDefined()
  expect(na).toEqual(OpeningBook.lookup(b))
})

test('deepestKeepsLastKnownAfterLeavingBook', () => {
  const italian = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4']
  const deep = OpeningBook.deepest(Rules.startFen, italian)
  expect(deep?.name.includes('Italian')).toBe(true)
  expect(deep).not.toEqual(OpeningBook.deepest(Rules.startFen, ['e2e4', 'e7e5']))
  const out = [...italian, 'a2a3', 'a7a6', 'h2h3', 'h7h6', 'b2b3', 'b7b6']
  expect(OpeningBook.deepest(Rules.startFen, out)).toEqual(deep)
})

test('unknownStartFenReturnsNil', () => {
  expect(OpeningBook.deepest('4k3/8/8/8/8/8/8/4K3 w - - 0 1', ['e1e2'])).toBeUndefined()
  expect(OpeningBook.lookup('garbage')).toBeUndefined()
})
