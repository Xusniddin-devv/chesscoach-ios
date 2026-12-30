// ReviewModel.comment (App/Features/Review/ReviewModel.swift): a negative move of the user's gets
// the full explanation (`explain`); everything else one plain sentence, in the user's voice for
// their moves and the bot's name for its own. Whole sentences per class so each language can
// order its words.
import { explain, type MoveWording } from '../../core/analysis/Explainer'
import type { Verdict } from '../../core/analysis/Classifier'
import { t } from '../../i18n'

export function reviewComment(verdict: Verdict, byUser: boolean, botName: string, wording: MoveWording): string {
  const san = verdict.san
  const best = verdict.bestSan
  const otherBest = best !== '' && best !== san
  if (byUser) {
    switch (verdict.classification) {
      case 'inaccuracy':
      case 'mistake':
      case 'miss':
      case 'blunder':
        return explain(verdict, wording)
      case 'brilliant': return t('%@ is brilliant: you give up material, and it works.', san)
      case 'great': return t('%@ is great: the only strong move here.', san)
      case 'best': return t('%@ is the best move.', san)
      case 'excellent': return otherBest ? t('%@ is excellent, almost as strong as %@.', san, best) : t('%@ is excellent.', san)
      case 'good': return otherBest ? t('%@ is good. The best move was %@.', san, best) : t('%@ is good.', san)
      case 'book': return t('%@ is a book move: standard opening play.', san)
      case 'forced': return t('%@ was forced: the only legal move.', san)
    }
  }
  switch (verdict.classification) {
    case 'inaccuracy':
      return otherBest ? t('%@ played %@, an inaccuracy. Better was %@.', botName, san, best) : t('%@ played %@, an inaccuracy.', botName, san)
    case 'mistake':
      return otherBest ? t('%@ played %@, a mistake. Better was %@.', botName, san, best) : t('%@ played %@, a mistake.', botName, san)
    case 'miss':
      return otherBest ? t('%@ played %@, a miss. Better was %@.', botName, san, best) : t('%@ played %@, a miss.', botName, san)
    case 'blunder':
      return otherBest ? t('%@ played %@, a blunder. Better was %@.', botName, san, best) : t('%@ played %@, a blunder.', botName, san)
    case 'brilliant': return t('%@ played %@, a brilliant sacrifice.', botName, san)
    case 'great': return t('%@ played %@, the only strong move.', botName, san)
    case 'best': return t('%@ played %@, the best move.', botName, san)
    case 'excellent': return t('%@ played %@, an excellent move.', botName, san)
    case 'good':
      return otherBest ? t('%@ played %@, a good move. Best was %@.', botName, san, best) : t('%@ played %@, a good move.', botName, san)
    case 'book': return t('%@ played %@, a book move.', botName, san)
    case 'forced': return t('%@ played %@, the only legal move.', botName, san)
  }
}

/** Inverse of `winPercent` (within its ±1500 cp clamp). */
export function cpFromWhiteWin(win: number): number {
  const p = Math.min(Math.max(win, 0.01), 99.99) / 100
  return -Math.log(1 / p - 1) / 0.00368208
}

export function uciSquarePair(uci: string): { from: string; to: string } | undefined {
  if (uci.length < 4) return undefined
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) }
}
