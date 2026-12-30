import { describe, expect, test } from 'vitest'
import { Position, Rules } from '../rules/Rules'
import { ALL_CASTLING_RIGHTS, BoardSetup, availableCastling, cloneSetup, setupFen, setupFromFen, setupPiece } from './BoardSetup'
import { PositionValidator, problemMessage } from './PositionValidator'

const setup = (fen: string) => setupFromFen(fen)!

describe('PositionValidator', () => {
  test('startPositionIsValid', () => {
    expect(PositionValidator.problems(BoardSetup.start)).toEqual([])
    expect(setupFen(BoardSetup.start)).toBe(Rules.startFen)
  })

  test('emptyBoardNeedsBothKings', () => {
    expect(PositionValidator.problems(BoardSetup.empty)).toEqual([
      { kind: 'kingCount', color: 'w', count: 0 },
      { kind: 'kingCount', color: 'b', count: 0 },
    ])
    expect(problemMessage({ kind: 'kingCount', color: 'w', count: 0 })).toBe('Add a white king.')
  })

  test('twoKingsOfOneColourIsInvalid', () => {
    const board = setup('4k3/8/8/8/8/8/8/4K3 w - - 0 1')
    board.pieces.a1 = setupPiece('w', 'k')
    expect(PositionValidator.problems(board)).toEqual([{ kind: 'kingCount', color: 'w', count: 2 }])
    expect(problemMessage({ kind: 'kingCount', color: 'w', count: 2 })).toBe('Only one white king, please.')
  })

  test('sideNotToMoveInCheckIsInvalid', () => {
    const board = setup('4k3/8/8/8/8/8/8/R3K2r w - - 0 1')
    const checked = setup('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')
    expect(PositionValidator.problems(checked)).toEqual([{ kind: 'sideNotToMoveInCheck', color: 'b' }])
    expect(problemMessage({ kind: 'sideNotToMoveInCheck', color: 'b' })).toContain('Black to move')
    expect(PositionValidator.problems(board)).toEqual([])
    const fixed = cloneSetup(checked)
    fixed.sideToMove = 'b'
    expect(PositionValidator.isValid(fixed)).toBe(true)
  })

  test('pawnsOnBackRanksAreInvalid', () => {
    expect(PositionValidator.problems(setup('4k2P/8/8/8/8/8/8/4K3 w - - 0 1'))).toEqual([{ kind: 'pawnOnBackRank' }])
    expect(PositionValidator.problems(setup('4k3/8/8/8/8/8/8/p3K3 w - - 0 1'))).toEqual([{ kind: 'pawnOnBackRank' }])
  })

  test('moreThanSixteenPiecesIsInvalid', () => {
    const board = BoardSetup.start
    board.pieces.e4 = setupPiece('w', 'q')
    expect(PositionValidator.problems(board)).toEqual([{ kind: 'tooManyPieces', color: 'w' }])
    const pawns = BoardSetup.start
    delete pawns.pieces.e2
    pawns.pieces.d3 = setupPiece('b', 'p')
    pawns.pieces.d7 = setupPiece('b', 'n')
    pawns.pieces.e5 = setupPiece('b', 'p')
    expect(PositionValidator.problems(pawns)).toContainEqual({ kind: 'tooManyPieces', color: 'b' })
  })

  test('moreThanEightPawnsIsInvalid', () => {
    const board = setup('4k3/8/8/8/8/8/PPPPPPPP/4K3 w - - 0 1')
    board.pieces.e4 = setupPiece('w', 'p')
    expect(PositionValidator.problems(board)).toEqual([{ kind: 'tooManyPawns', color: 'w' }])
  })

  test('castlingNeedsKingAndRookAtHome', () => {
    const board = BoardSetup.start
    expect(availableCastling(board)).toEqual(new Set(ALL_CASTLING_RIGHTS))
    delete board.pieces.h1
    board.pieces.h3 = setupPiece('w', 'r')
    expect(availableCastling(board).has('K')).toBe(false)
    expect(setupFen(board).split(' ')[2]).toBe('Qkq')
    delete board.pieces.h3
    board.pieces.h1 = setupPiece('w', 'r')
    expect(setupFen(board).split(' ')[2]).toBe('KQkq')
    delete board.pieces.e8
    board.pieces.d8 = setupPiece('b', 'k')
    expect(setupFen(board).split(' ')[2]).toBe('KQ')
  })

  test('fenRoundTripsAndKeepsSideToMove', () => {
    const fen = 'r3k2r/pp3ppp/8/3q4/8/8/PP3PPP/R3K2R b Kq - 0 1'
    const board = setup(fen)
    expect(setupFen(board)).toBe(fen)
    expect(board.sideToMove).toBe('b')
    expect(Position.parse(setupFen(board))).toBeDefined()
  })
})
