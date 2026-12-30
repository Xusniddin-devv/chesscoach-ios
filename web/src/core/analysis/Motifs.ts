// Port of ChessCore/Analysis/Motifs.swift.
import { Position, Rules, opposite } from '../rules/Rules'
import type { MoveFacts } from './Classifier'
import { isEnPrise, pieceValue, uciSquares } from './Material'

export const ALL_MOTIFS = [
  'allowed-mate', 'missed-mate', 'hanging-piece', 'allowed-fork', 'missed-capture', 'opening-principle',
] as const
export type Motif = (typeof ALL_MOTIFS)[number]

export function isMotif(x: unknown): x is Motif {
  return typeof x === 'string' && (ALL_MOTIFS as readonly string[]).includes(x)
}

/** Why a move was bad, in the web app's fixed order. Call only for negative classes. */
export function detectMotifs(f: MoveFacts): Motif[] {
  const motifs: Motif[] = []
  if (f.mateAgainstMoverAfter !== undefined) motifs.push('allowed-mate')
  if (f.mateForMoverBefore !== undefined && f.mateAgainstMoverAfter === undefined && f.cpLoss > 200) {
    motifs.push('missed-mate')
  }
  if (isEnPrise(f.fenAfter, f.playedUci, f.mover)) motifs.push('hanging-piece')
  if (allowsFork(f)) motifs.push('allowed-fork')
  if (f.cpLoss >= 100 && Rules.apply(f.bestUci, f.fenBefore)?.isCapture === true) motifs.push('missed-capture')
  if (f.moveNumber <= 5 && f.cpLoss >= 50 && movedQueen(f)) motifs.push('opening-principle')
  return motifs
}

function allowsFork(f: MoveFacts): boolean {
  if (f.bestReplyUci === '' || f.cpLoss < 150) return false
  const reply = Rules.apply(f.bestReplyUci, f.fenAfter)
  const squares = uciSquares(f.bestReplyUci)
  if (!reply || !squares) return false
  const position = Position.parse(reply.fenAfter)
  if (!position) return false
  const to = squares[1]
  const forked = position.pieces.filter(
    (piece) =>
      piece.color === f.mover &&
      pieceValue(piece.kind) >= 3 &&
      Rules.attackers(piece.square, opposite(f.mover), position).includes(to),
  )
  return forked.length >= 2
}

function movedQueen(f: MoveFacts): boolean {
  const squares = uciSquares(f.playedUci)
  if (!squares) return false
  return Rules.piece(squares[0], f.fenBefore)?.kind === 'q'
}
