// Port of ChessCore/Analysis/Explainer.swift (web-rules.md "Explanation template").
import { t } from '../../i18n'
import { Rules, type PieceKind } from '../rules/Rules'
import type { Verdict } from './Classifier'
import { uciSquares } from './Material'
import type { MoveClass } from './MoveClass'
import type { Motif } from './Motifs'
import { idiv, roundHalfAway } from '../util'

export type MoveWording = 'words' | 'notation'

/**
 * "the knight on e5" as the object of a verb ("takes …", "hits …"). `square` is a square name
 * ("e5") or a coach chip ("[e5]"). One string per piece so translations can inflect the noun.
 */
export function objectPhrase(kind: PieceKind, square: string): string {
  switch (kind) {
    case 'p': return t('the pawn on %@', square)
    case 'n': return t('the knight on %@', square)
    case 'b': return t('the bishop on %@', square)
    case 'r': return t('the rook on %@', square)
    case 'q': return t('the queen on %@', square)
    case 'k': return t('the king on %@', square)
  }
}

function motifText(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('your piece can simply be captured there')
    case 'missed-mate': return t('you had a forced checkmate available')
    case 'allowed-mate': return t('this allows a forced checkmate against you')
    case 'allowed-fork': return t('this lets the opponent fork two of your pieces')
    case 'missed-capture': return t('you missed a capture that wins material')
    case 'opening-principle': return t('this breaks an opening principle (develop minor pieces before the queen)')
  }
}

/** The better move in words: "your knight moves from g1 to f3", "your pawn on e4 takes the pawn on d5". */
function describe(uci: string, fen: string): string {
  const squares = uciSquares(uci)
  if (!squares) return uci
  const [f, to] = squares
  const mover = Rules.piece(f, fen)
  if (!mover) return uci
  const target = Rules.piece(to, fen)
  if (target) {
    const victim = objectPhrase(target.kind, to)
    switch (mover.kind) {
      case 'p': return t('your pawn on %@ takes %@', f, victim)
      case 'n': return t('your knight on %@ takes %@', f, victim)
      case 'b': return t('your bishop on %@ takes %@', f, victim)
      case 'r': return t('your rook on %@ takes %@', f, victim)
      case 'q': return t('your queen on %@ takes %@', f, victim)
      case 'k': return t('your king on %@ takes %@', f, victim)
    }
  }
  switch (mover.kind) {
    case 'p': return t('your pawn moves from %@ to %@', f, to)
    case 'n': return t('your knight moves from %@ to %@', f, to)
    case 'b': return t('your bishop moves from %@ to %@', f, to)
    case 'r': return t('your rook moves from %@ to %@', f, to)
    case 'q': return t('your queen moves from %@ to %@', f, to)
    case 'k': return t('your king moves from %@ to %@', f, to)
  }
}

/** One-decimal, "." separated, locale independent. */
function pawns(cpLoss: number): string {
  const tenths = Math.trunc(roundHalfAway(cpLoss / 10))
  return `${idiv(tenths, 10)}.${Math.abs(tenths % 10)}`
}

/** "Ng5 is a blunder: <why>. Better was <better>." One sentence per class. */
function verdictSentence(cls: MoveClass, san: string, why: string, better: string): string {
  switch (cls) {
    case 'book': return t('%@ is a book: %@. Better was %@.', san, why, better)
    case 'brilliant': return t('%@ is a brilliant: %@. Better was %@.', san, why, better)
    case 'great': return t('%@ is a great: %@. Better was %@.', san, why, better)
    case 'best': return t('%@ is a best: %@. Better was %@.', san, why, better)
    case 'excellent': return t('%@ is a excellent: %@. Better was %@.', san, why, better)
    case 'good': return t('%@ is a good: %@. Better was %@.', san, why, better)
    case 'forced': return t('%@ is a forced: %@. Better was %@.', san, why, better)
    case 'inaccuracy': return t('%@ is a inaccuracy: %@. Better was %@.', san, why, better)
    case 'mistake': return t('%@ is a mistake: %@. Better was %@.', san, why, better)
    case 'miss': return t('%@ is a miss: %@. Better was %@.', san, why, better)
    case 'blunder': return t('%@ is a blunder: %@. Better was %@.', san, why, better)
  }
}

export function explain(v: Verdict, wording: MoveWording): string {
  const words = wording === 'words'
  const bestUci = v.facts.bestUci
  const bestSan = Rules.apply(bestUci, v.facts.fenBefore)?.san ?? bestUci
  const p = pawns(v.cpLoss)
  const why =
    v.motifs.length > 0
      ? motifText(v.motifs[0])
      : words
        ? t('it gives up about %@ pawns of advantage (chess engines measure positions in pawn-units: +1.0 means being one pawn ahead)', p)
        : t('it gives up about %@ pawns of advantage', p)
  const better = words ? t('%@ - %@', bestSan, describe(bestUci, v.facts.fenBefore)) : bestSan
  return verdictSentence(v.classification, v.san, why, better)
}
