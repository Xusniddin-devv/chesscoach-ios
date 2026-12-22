import { expect, test } from 'vitest'
import { PieceTracker } from './PieceTracker'

test('trackerCastlingEnPassantPromotion', () => {
  const fen = '4k3/P7/8/3pP3/8/8/8/4K2R w K d6 0 1'
  let t = PieceTracker.fromFen(fen)
  const rookId = t.pieces.find((p) => p.square === 'h1')!.id
  t = t.apply('e1g1', fen)
  expect(t.pieces.find((p) => p.id === rookId)!.square).toBe('f1')
  const u = PieceTracker.fromFen(fen).apply('e5d6', fen)
  expect(u.pieces.some((p) => p.square === 'd5')).toBe(false)
  const pfen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'
  let v = PieceTracker.fromFen(pfen)
  const promoId = v.pieces.find((p) => p.square === 'a7')!.id
  v = v.apply('a7a8q', pfen)
  const promo = v.pieces.find((p) => p.id === promoId)
  expect(promo?.piece.kind === 'q' && promo?.square === 'a8').toBe(true)
})

test('trackerIllegalMoveLeavesUnchanged', () => {
  const fen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'
  const t = PieceTracker.fromFen(fen)
  expect(t.apply('e1e5', fen)).toEqual(t)
})

test('trackerCaptureRemovesCapturedId', () => {
  const fen = '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'
  let t = PieceTracker.fromFen(fen)
  const pawnId = t.pieces.find((p) => p.square === 'e4')!.id
  const victimId = t.pieces.find((p) => p.square === 'd5')!.id
  t = t.apply('e4d5', fen)
  expect(t.pieces.find((p) => p.id === pawnId)?.square).toBe('d5')
  expect(t.pieces.some((p) => p.id === victimId)).toBe(false)
  expect(t.pieces.length).toBe(3)
})
