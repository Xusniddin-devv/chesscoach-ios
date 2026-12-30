// Port of ChessCore/Puzzles/PuzzleExplainer.swift: the coach's one line about a puzzle's
// solution, in CoachText markup (key move in bold, squares as [e4] chips).
import { t } from '../../i18n'
import { objectPhrase } from '../analysis/Explainer'
import { Position, Rules, type Color, type Piece, type PieceKind, type Square } from '../rules/Rules'
import { firstSolverIndex, solverColor, solvingFen, type Puzzle } from './Puzzle'

const KIND_RANK: Record<PieceKind, number> = { k: 6, q: 5, r: 4, b: 3, n: 2, p: 1 }

function takesUnguarded(move: string, kind: PieceKind, sq: string): string {
  switch (kind) {
    case 'p': return t('%@ takes the pawn on [%@]. Nothing was guarding it.', move, sq)
    case 'n': return t('%@ takes the knight on [%@]. Nothing was guarding it.', move, sq)
    case 'b': return t('%@ takes the bishop on [%@]. Nothing was guarding it.', move, sq)
    case 'r': return t('%@ takes the rook on [%@]. Nothing was guarding it.', move, sq)
    case 'q': return t('%@ takes the queen on [%@]. Nothing was guarding it.', move, sq)
    case 'k': return t('%@ takes the king on [%@]. Nothing was guarding it.', move, sq)
  }
}

function wins(move: string, kind: PieceKind, sq: string): string {
  switch (kind) {
    case 'p': return t('%@ wins the pawn on [%@].', move, sq)
    case 'n': return t('%@ wins the knight on [%@].', move, sq)
    case 'b': return t('%@ wins the bishop on [%@].', move, sq)
    case 'r': return t('%@ wins the rook on [%@].', move, sq)
    case 'q': return t('%@ wins the queen on [%@].', move, sq)
    case 'k': return t('%@ wins the king on [%@].', move, sq)
  }
}

function goesAfter(move: string, kind: PieceKind, sq: string): string {
  switch (kind) {
    case 'p': return t('%@ goes after the pawn on [%@].', move, sq)
    case 'n': return t('%@ goes after the knight on [%@].', move, sq)
    case 'b': return t('%@ goes after the bishop on [%@].', move, sq)
    case 'r': return t('%@ goes after the rook on [%@].', move, sq)
    case 'q': return t('%@ goes after the queen on [%@].', move, sq)
    case 'k': return t('%@ goes after the king on [%@].', move, sq)
  }
}

export const PuzzleExplainer = {
  line(puzzle: Puzzle): string | undefined {
    const fen = solvingFen(puzzle)
    const first = firstSolverIndex(puzzle)
    if (fen === undefined || first >= puzzle.moves.length) return undefined
    const uci = puzzle.moves[first]
    const applied = Rules.apply(uci, fen)
    if (!applied) return undefined
    const move = `**${applied.san}**`
    const mover = solverColor(puzzle)
    const themes = new Set(puzzle.themes)
    const mateIn = [1, 2, 3, 4, 5].find((n) => themes.has(`mateIn${n}`))

    if (Rules.isCheckmate(applied.fenAfter)) {
      return themes.has('backRankMate') ? t('%@ mates on the back rank.', move) : t('%@ is checkmate.', move)
    }
    if (mateIn !== undefined && mateIn > 1) return t('%@ starts a mate in %lld. Every reply loses.', move, mateIn)
    const to = uci.slice(2, 4)
    const targets = PuzzleExplainer.attackedTargets(applied.fenAfter, to, mover)
    if (targets.length >= 2) {
      const named = targets.slice(0, 2).map((p) => objectPhrase(p.kind, `[${p.square}]`))
      return t('%@ hits %@ and %@ at once.', move, named[0], named[1])
    }
    if (applied.isCapture) {
      const taken = Rules.piece(to, fen)
      if (taken) {
        const sq = taken.square
        if (themes.has('hangingPiece')) return takesUnguarded(move, taken.kind, sq)
        if (themes.has('capturingDefender')) return t('%@ removes the defender. What it guarded falls next.', move)
        return wins(move, taken.kind, sq)
      }
    }
    if (themes.has('pin')) return t('%@ pins a piece to something worth more behind it.', move)
    if (themes.has('skewer')) return t('%@ skewers: the piece in front moves, the one behind falls.', move)
    if (themes.has('discoveredAttack')) return t('%@ uncovers an attack from the piece behind it.', move)
    if (targets.length > 0) return goesAfter(move, targets[0].kind, targets[0].square)
    if (applied.san.endsWith('+')) return t('%@ with check takes the initiative.', move)
    return t('%@ is the move. The point shows a move later.', move)
  },

  /**
   * Enemy pieces worth a knight or more (and the king) that the moved piece on `square`
   * attacks after the move, the most valuable first.
   */
  attackedTargets(fen: string, square: Square, mover: Color): Piece[] {
    const position = Position.parse(fen)
    if (!position) return []
    return position.pieces
      .filter((p) => p.color !== mover && p.kind !== 'p')
      .filter((p) => Rules.attackers(p.square, mover, position).includes(square))
      .sort((a, b) => KIND_RANK[b.kind] - KIND_RANK[a.kind])
  },
}
