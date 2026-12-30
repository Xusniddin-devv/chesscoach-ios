// Port of ChessCore/Setup/PositionValidator.swift.
import { t } from '../../i18n'
import { Position, Rules, opposite, rankValue, type Color, type Square } from '../rules/Rules'
import { countColor, countPiece, sameSetupPiece, setupFen, setupPiece, type BoardSetup } from './BoardSetup'

/** Something that makes an edited position impossible to analyse. */
export type PositionProblem =
  /** `count` kings of `color` (one is needed). */
  | { kind: 'kingCount'; color: Color; count: number }
  /** The side that is not to move is in check: it would be captured next move. */
  | { kind: 'sideNotToMoveInCheck'; color: Color }
  /** A pawn on the first or last rank. */
  | { kind: 'pawnOnBackRank' }
  /** More than 16 pieces of `color`. */
  | { kind: 'tooManyPieces'; color: Color }
  /** More than 8 pawns of `color`. */
  | { kind: 'tooManyPawns'; color: Color }

/** One friendly sentence for the editor's inline message. */
export function problemMessage(p: PositionProblem): string {
  switch (p.kind) {
    case 'kingCount':
      if (p.count === 0) return p.color === 'w' ? t('Add a white king.') : t('Add a black king.')
      return p.color === 'w' ? t('Only one white king, please.') : t('Only one black king, please.')
    case 'sideNotToMoveInCheck':
      return p.color === 'w'
        ? t("White's king is in check, so it has to be White to move.")
        : t("Black's king is in check, so it has to be Black to move.")
    case 'pawnOnBackRank':
      return t("Pawns can't stand on the first or last rank.")
    case 'tooManyPieces':
      return p.color === 'w' ? t('White has more than 16 pieces.') : t('Black has more than 16 pieces.')
    case 'tooManyPawns':
      return p.color === 'w' ? t('White has more than 8 pawns.') : t('Black has more than 8 pawns.')
  }
}

/** The side not to move, when its king is attacked. */
function sideNotToMoveInCheck(setup: BoardSetup): Color | undefined {
  const waiting = opposite(setup.sideToMove)
  const king = (Object.entries(setup.pieces) as [Square, BoardSetup['pieces'][string]][]).find(([, p]) => sameSetupPiece(p, setupPiece(waiting, 'k')))?.[0]
  const position = Position.parse(setupFen(setup))
  if (king === undefined || !position) return undefined
  return Rules.attackers(king, setup.sideToMove, position).length === 0 ? undefined : waiting
}

/**
 * Checks an edited position before it is analysed: one king each, the side not to move not in
 * check, no pawns on the back ranks, at most 16 pieces (8 pawns) a side.
 */
export const PositionValidator = {
  /** Every problem, most important first (kings, then check, then the rest). Empty: valid. */
  problems(setup: BoardSetup): PositionProblem[] {
    const problems: PositionProblem[] = []
    for (const color of ['w', 'b'] as Color[]) {
      const kings = countPiece(setup, setupPiece(color, 'k'))
      if (kings !== 1) problems.push({ kind: 'kingCount', color, count: kings })
    }
    if (problems.length === 0) {
      const checked = sideNotToMoveInCheck(setup)
      if (checked !== undefined) problems.push({ kind: 'sideNotToMoveInCheck', color: checked })
    }
    const backRankPawn = Object.entries(setup.pieces).some(([sq, p]) => p?.kind === 'p' && (rankValue(sq) === 1 || rankValue(sq) === 8))
    if (backRankPawn) problems.push({ kind: 'pawnOnBackRank' })
    for (const color of ['w', 'b'] as Color[]) {
      if (countColor(setup, color) > 16) problems.push({ kind: 'tooManyPieces', color })
      if (countPiece(setup, setupPiece(color, 'p')) > 8) problems.push({ kind: 'tooManyPawns', color })
    }
    return problems
  },

  isValid(setup: BoardSetup): boolean {
    return PositionValidator.problems(setup).length === 0
  },
}
