// The coach saying one line at the top of a tab (Puzzles, Learn, Profile): the figure on the
// left, a flat `surface` bubble whose tail points at it.
import { CoachAvatar, CoachText, plain, type CoachPose } from './Coach'
import { t } from '../i18n'
import p from './page.module.css'

export function CoachSays({ pose = 'neutral', text, size = 92, inset = 12, lift = 18 }: { pose?: CoachPose; text: string; size?: number; inset?: number; lift?: number }) {
  return (
    <div className={p.coachRow} aria-label={`${t('Coach')}: ${plain(text)}`} data-testid="coach-says">
      <span style={{ marginLeft: -inset, display: 'flex', flex: 'none' }}>
        <CoachAvatar pose={pose} size={size} />
      </span>
      <div className={p.coachBubble} style={{ marginLeft: 6, marginBottom: lift }} key={text}>
        <CoachText text={text} />
      </div>
    </div>
  )
}
