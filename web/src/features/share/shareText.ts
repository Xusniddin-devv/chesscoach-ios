// The words on a share card: a headline number, one line under it and a small label, for a game
// review, a Guess-the-GM session, a Puzzle Rush and a friend's challenge.
import { t } from '../../i18n'
import { integer } from '../../ui/format'

export interface ShareWords {
  /** The big number: "84%", "7/10", "23". */
  headline: string
  /** What it is: "accuracy vs Rookie Ron". */
  line: string
  /** Top right, small: the mode. */
  label: string
}

export const SHARE_HOST = 'chessc.kalandarov.uz'

export const ShareText = {
  /** "84%" · "accuracy vs Rookie Ron". */
  review(accuracy: number, opponent: string): ShareWords {
    return { headline: `${integer(Math.round(accuracy))}%`, line: t('accuracy vs %@', opponent), label: t('Game review') }
  },
  /** "7/10" · "of Gukesh's moves guessed". */
  guess(matched: number, total: number, player: string): ShareWords {
    return { headline: `${integer(matched)}/${integer(total)}`, line: t("of %@'s moves guessed", player), label: t('Guess the move') }
  },
  /** "23" · "puzzles in 3 minutes". */
  rush(score: number): ShareWords {
    return { headline: integer(score), line: score === 1 ? t('puzzle in 3 minutes') : t('puzzles in 3 minutes'), label: t('Puzzle Rush') }
  },
  /** A practice set: "7/10" · "solved first try". */
  set(score: number, total: number, title: string): ShareWords {
    return { headline: `${integer(score)}/${integer(total)}`, line: t('solved first try'), label: title }
  },
  /** A finished challenge: "25–23" · "beat Aziz" / "lost to Aziz" / "tied with Aziz". */
  challenge(mine: number, theirs: number, name: string | undefined, rush: boolean): ShareWords {
    const who = name ?? t('a friend')
    const line = mine > theirs ? t('beat %@', who) : mine < theirs ? t('lost to %@', who) : t('tied with %@', who)
    return { headline: `${integer(mine)}–${integer(theirs)}`, line, label: rush ? t('Puzzle Rush') : t('Puzzle challenge') }
  },
  /** The message beside the shared image or link. */
  message(words: ShareWords): string {
    return `${words.headline} ${words.line}`
  },
}
