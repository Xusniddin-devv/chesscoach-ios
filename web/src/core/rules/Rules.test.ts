import { describe, expect, test } from 'vitest'
import { Position, Rules } from './Rules'

describe('Rules', () => {
  test('pawnAndKnightAttackers', () => {
    const p = Position.parse('4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1')!
    expect(new Set(Rules.attackers('d5', 'w', p))).toEqual(new Set(['c3']))
    expect(Rules.attackers('e4', 'b', p)).toEqual(['d5'])
  })
  test('slidingAttackersAreBlocked', () => {
    const p = Position.parse('4k3/8/8/8/R2p3q/8/8/4K3 w - - 0 1')!
    expect(Rules.attackers('h4', 'w', p)).toEqual([])
  })
  test('applyHandlesPromotionCastleEnPassant', () => {
    expect(Rules.apply('a7a8n', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1')?.san).toBe('a8=N')
    expect(Rules.apply('e1g1', '4k3/8/8/8/8/8/8/4K2R w K - 0 1')?.isCastle).toBe(true)
    const ep = Rules.apply('e5d6', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2')
    expect(ep?.isEnPassant === true && ep?.isCapture === true).toBe(true)
    expect(Rules.apply('e2e5', Rules.startFen)).toBeUndefined()
  })
  test('legalMoveCountAndStates', () => {
    expect(Rules.legalMoveCount(Rules.startFen)).toBe(20)
    expect(Rules.state('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', [])).toEqual({ kind: 'stalemate' })
    expect(Rules.state('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', [])).toEqual({ kind: 'checkmate', winner: 'w' })
  })
  test('threefoldFromHistory', () => {
    const moves = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']
    const fen = Rules.fen(Rules.startFen, moves)!
    expect(Rules.state(fen, moves)).toEqual({ kind: 'threefold' })
  })
  test('threefoldFromCustomStart', () => {
    const start = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1'
    const moves = ['a1a2', 'e8d8', 'a2a1', 'd8e8', 'a1a2', 'e8d8', 'a2a1', 'd8e8']
    const fen = Rules.fen(start, moves)!
    expect(Rules.state(fen, moves, start)).toEqual({ kind: 'threefold' })
  })
  // Web-only parity checks with ChessKit.
  test('doublePushAlwaysWritesEnPassantSquareLikeChessKit', () => {
    expect(Rules.apply('e2e4', Rules.startFen)?.fenAfter).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')
    expect(Rules.apply('g1f3', Rules.startFen)?.fenAfter).toBe('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1')
  })
  test('promotionNeedsSuffixAndLegalMovesSpellAllFour', () => {
    expect(Rules.apply('a7a8', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1')).toBeUndefined()
    expect(Rules.apply('e1e2q', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1')).toBeUndefined()
    expect(Rules.legalMoves('4k3/P7/8/8/8/8/8/4K3 w - - 0 1').filter((m) => m.startsWith('a7'))).toEqual(['a7a8b', 'a7a8n', 'a7a8q', 'a7a8r'])
    expect(Rules.uci('Nf3', Rules.startFen)).toBe('g1f3')
  })
  test('piecesInChessKitOrder', () => {
    const p = Position.parse('4k3/8/8/8/8/8/PP6/R3K3 w - - 0 1')!
    expect(p.pieces.map((x) => x.square)).toEqual(['e8', 'e1', 'a1', 'a2', 'b2'])
  })
})
