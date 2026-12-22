// Port of ChessCore/Onboarding/CoachCommentary.swift: what the coach says while onboarding reads
// the user's games. Plain rules, no LLM. Localized: keep `[e4]` square chips as they are.
import { t } from '../../i18n'
import { moveClassLabel } from '../analysis/MoveClass'
import { importPlatformTitle, type ImportPlatform } from '../import/ImportTypes'
import type { GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, type PieceKind } from '../rules/Rules'
import { roundHalfAway } from '../util'
import { gameSummary, type WeaknessReport } from './OnboardingAnalysis'

/** The coach character's mood; the app maps it to a pose image. */
export type CoachMood = 'neutral' | 'pleased' | 'thinking' | 'concerned'
export const ALL_COACH_MOODS: readonly CoachMood[] = ['neutral', 'pleased', 'thinking', 'concerned']

/** One thing the coach says. `text` may contain square chips written `[e4]`. */
export interface CoachLine {
  mood: CoachMood
  text: string
}

const line = (mood: CoachMood, text: string): CoachLine => ({ mood, text })

/** "Game 4: your knight on [g5] was left hanging on move 2. Noted." */
function leftHanging(kind: PieceKind, n: number, square: string, move: number): string {
  switch (kind) {
    case 'p': return t('Game %lld: your pawn on [%@] was left hanging on move %lld. Noted.', n, square, move)
    case 'n': return t('Game %lld: your knight on [%@] was left hanging on move %lld. Noted.', n, square, move)
    case 'b': return t('Game %lld: your bishop on [%@] was left hanging on move %lld. Noted.', n, square, move)
    case 'r': return t('Game %lld: your rook on [%@] was left hanging on move %lld. Noted.', n, square, move)
    case 'q': return t('Game %lld: your queen on [%@] was left hanging on move %lld. Noted.', n, square, move)
    case 'k': return t('Game %lld: your king on [%@] was left hanging on move %lld. Noted.', n, square, move)
  }
}

export const CoachCommentary = {
  fetching(platform: ImportPlatform, count: number): CoachLine {
    return line('neutral', t("Pulling your last %lld games from %@. I'll read every move.", count, importPlatformTitle(platform)))
  },

  analysing(index: number, total: number, opponent?: string): CoachLine {
    const text =
      opponent !== undefined
        ? t('Game %lld of %lld against %@. Looking…', index + 1, total, opponent)
        : t('Game %lld of %lld. Looking…', index + 1, total)
    return line('thinking', text)
  },

  /** The remark after game `index` is analysed: the costliest mistake with its square, or praise. */
  afterGame(index: number, snapshot: GameSnapshot): CoachLine {
    const n = index + 1
    const summary = gameSummary(snapshot)
    /** Adds the separate sentence "You won anyway." when the user won. */
    const withTail = (text: string) => (summary.won === true ? text + ' ' + t('You won anyway.') : text)
    const worst = summary.worst
    if (!worst) {
      const acc = summary.accuracy
      if (acc !== undefined && acc >= 85) {
        return line('pleased', t('Game %lld: %lld accuracy, no real mistakes. Sharp.', n, Math.trunc(roundHalfAway(acc))))
      }
      return line('pleased', t('Game %lld: no blunders. Nice and tidy.', n))
    }
    const move = worst.facts.moveNumber
    const to = worst.uci.slice(2, 4)
    const bestTo = worst.bestMove.slice(2, 4)
    const piece = CoachCommentary.pieceKind(worst.uci.slice(0, 2), worst.facts.fenBefore)

    if (worst.motifs.includes('hanging-piece') && piece !== undefined) {
      return line('concerned', withTail(leftHanging(piece, n, to, move)))
    }
    if (worst.motifs.includes('allowed-fork')) {
      return line('concerned', withTail(t("Game %lld: move %lld walked into a fork. We'll fix that one.", n, move)))
    }
    if (worst.motifs.includes('missed-mate') && bestTo.length === 2) {
      return line('thinking', t("Game %lld: mate was there on move %lld, starting on [%@]. You'll see it next time.", n, move, bestTo))
    }
    if (worst.motifs.includes('allowed-mate')) {
      return line('concerned', t('Game %lld: move %lld let a mate through. Noted.', n, move))
    }
    if (worst.motifs.includes('missed-capture') && bestTo.length === 2) {
      return line('thinking', withTail(t('Game %lld: free material on [%@] at move %lld. Take it next time.', n, bestTo, move)))
    }
    if (worst.motifs.includes('opening-principle')) {
      return line('thinking', withTail(t('Game %lld: queen out on move %lld. Develop first, queen later.', n, move)))
    }
    let text: string
    switch (worst.classification) {
      case 'blunder':
        text = t('Game %lld: a blunder on move %lld, [%@]. Noted.', n, move, to)
        break
      case 'mistake':
        text = t('Game %lld: a mistake on move %lld, [%@]. Noted.', n, move, to)
        break
      case 'miss':
        text = t('Game %lld: a miss on move %lld, [%@]. Noted.', n, move, to)
        break
      default:
        text = t('Game %lld: a %@ on move %lld, [%@]. Noted.', n, moveClassLabel(worst.classification).toLowerCase(), move, to)
    }
    return line('thinking', withTail(text))
  },

  done(report: WeaknessReport): CoachLine {
    const games = report.gamesAnalysed
    const top = report.weaknesses[0]
    if (!top) return line('pleased', t("Done. %lld games, and nothing keeps repeating. Let's see where you stand.", games))
    const times = top.count
    let text: string
    switch (top.motif) {
      case 'hanging-piece':
        text = t('Done. One thing keeps coming back: you leave pieces undefended, %lld times in %lld games.', times, games)
        break
      case 'allowed-fork':
        text = t('Done. One thing keeps coming back: you walk into forks, %lld times in %lld games.', times, games)
        break
      case 'missed-capture':
        text = t('Done. One thing keeps coming back: you miss free material, %lld times in %lld games.', times, games)
        break
      case 'allowed-mate':
        text = t('Done. One thing keeps coming back: you let mates through, %lld times in %lld games.', times, games)
        break
      case 'missed-mate':
        text = t('Done. One thing keeps coming back: you miss checkmates, %lld times in %lld games.', times, games)
        break
      case 'opening-principle':
        text = t('Done. One thing keeps coming back: your queen comes out too early, %lld times in %lld games.', times, games)
        break
    }
    return line('thinking', text)
  },

  pieceKind(square: string, fen: string): PieceKind | undefined {
    if (square.length !== 2) return undefined
    return Rules.piece(square, fen)?.kind
  },
}
