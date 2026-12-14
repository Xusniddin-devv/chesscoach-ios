// The desktop paywall's left half: what Pro does, shown with the app's own parts. A real board
// with a graded move (the blunder tinted and badged, the better square ringed), the coach saying
// why in plain words, and four short lines.
import { t } from '../../i18n'
import { CoachAvatar, CoachText } from '../../ui/Coach'
import { Icon, MiniBoard } from '../../ui/components'
import { MoveMarkExtras } from '../onboarding/OnboardingParts'
import s from './ProShowcase.module.css'

// Black just played ...Nf6?? into Qxf7#; ...g6 held.
const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'

export function ProShowcase({ board = 380 }: { board?: number }) {
  return (
    <div className={s.showcase} data-testid="pro-showcase">
      <div className={s.stage}>
        <div className={s.board} style={{ width: board, height: board }}>
          <MiniBoard fen={FEN} size={board} orientation="w" highlight="f6" badge="blunder" />
          <MoveMarkExtras uci="g8f6" bestUci="g7g6" orientation="w" size={board} />
        </div>
        <div className={s.card}>
          <CoachAvatar pose="concerned" size={64} />
          <span className={s.cardText}>
            <CoachText text={t('[Nf6] lets the queen mate on [f7]. [g6] holds.')} />
          </span>
        </div>
      </div>
      <ul className={s.lines}>
        {[t('Every move graded'), t('Why, in plain words'), t('Unlimited puzzles'), t('Every lesson')].map((line) => (
          <li key={line}>
            <span className={s.check}>
              <Icon name="check" size={13} />
            </span>
            {line}
          </li>
        ))}
      </ul>
    </div>
  )
}
