// Port of App/Features/Play/GameOverSheet.swift: the result panel over the final position: both
// players facing each other with the score between them, each side's accuracy and move classes
// as badge chips with counts, the key moment on a mini board with one coach line, then Review
// game (primary), Rematch and New bot. Confetti on a win only.
import type { Verdict } from '../../core/analysis/Classifier'
import type { MoveWording } from '../../core/analysis/Explainer'
import { moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { RatingTier } from '../../core/profile/ProfileStats'
import type { Color } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { AvatarImage, ClassPill, InlineErrorRow, MiniBoard, MoveBadge, PrimaryButton, SecondaryButton, botAvatar, tierAvatar } from '../../ui/components'
import { integer, oneDecimal, percent } from '../../ui/format'
import { Sheet } from '../../ui/Sheet'
import { reviewComment } from '../review/comment'
import { Confetti } from './Confetti'
import type { PlayModel } from './PlayModel'
import s from './GameOverSheet.module.css'

export function GameOverSheet({
  model,
  tier,
  wording,
  saveFailed,
  isOpeningReview,
  onReview,
  onRematch,
  onNewBot,
  onClose,
  onCloseWithoutSaving,
}: {
  model: PlayModel
  tier: RatingTier
  wording: MoveWording
  saveFailed: boolean
  isOpeningReview: boolean
  onReview: () => void
  onRematch: () => void
  onNewBot: () => void
  onClose: () => void
  onCloseWithoutSaving: () => void
}) {
  const session = model.session
  const user = session.userColor
  const other: Color = user === 'w' ? 'b' : 'w'
  const outcome = model.outcome
  const score = outcome === 'won' ? '1 - 0' : outcome === 'lost' ? '0 - 1' : '½ - ½'
  const moment = model.summaryKeyMoment
  const busy = model.isSaving || isOpeningReview
  const reviewTitle =
    isOpeningReview && model.summaryProgress !== undefined ? t('Analysing… %@', percent(model.summaryProgress)) : t('Review game')

  return (
    <Sheet onClose={busy ? undefined : onClose} closeButton dim={false} closeOnBackdrop={false} desktopWidth={560} label={model.resultLine} testId="game-over" className={s.sheet}>
      <div className={s.content}>
        <div className={s.header}>
          {outcome === 'won' && (
            <div className={s.confetti}>
              <Confetti />
            </div>
          )}
          <PlayerColumn avatar={tierAvatar(tier)} name={t('You')} detail={RatingTier.name(tier)} isWinner={outcome === 'won'} />
          <div className={s.score}>
            <div className={s.scoreText}>{score}</div>
            <div className={s.reason} data-testid="result-line">
              {model.resultLine}
            </div>
          </div>
          <PlayerColumn avatar={botAvatar(model.bot)} name={model.bot.name} detail={integer(model.bot.elo)} mono isWinner={outcome === 'lost'} />
        </div>

        <div className={s.accuracyRow}>
          <AccuracyNumber value={model.summaryAccuracy(user)} pending={session.pendingGradeCount > 0} />
          <span className={s.accuracyLabel}>{t('Accuracy')}</span>
          <AccuracyNumber value={model.summaryAccuracy(other)} pending={model.summaryProgress !== undefined} />
        </div>

        <div className={s.chipsRow}>
          <ClassChips counts={model.summaryCounts(user)} />
          {model.summaryProgress !== undefined ? (
            <div className={s.analysing}>
              <span>{t("Checking %@'s moves", model.bot.name)}</span>
              <span className={s.analysingBar}>
                <span style={{ transform: `scaleX(${Math.min(Math.max(model.summaryProgress, 0), 1)})` }} />
              </span>
            </div>
          ) : (
            <ClassChips counts={model.summaryCounts(other)} />
          )}
        </div>

        {session.hasEngineError && session.pendingGradeCount > 0 && (
          <div className={s.gap}>
            <InlineErrorRow message={t('Analysis stopped.')} actionTitle={t('Retry')} onAction={() => session.retry()} />
          </div>
        )}
        {saveFailed && (
          <div className={s.gap}>
            <InlineErrorRow message={t("Couldn't save this game.")} actionTitle={t('Close anyway')} onAction={onCloseWithoutSaving} />
          </div>
        )}
        {moment && (
          <KeyMoment
            key={moment.ply}
            verdict={moment}
            fen={model.fenAfter(moment.ply)}
            orientation={user}
            text={reviewComment(moment, moment.mover === user, model.bot.name, wording)}
          />
        )}
      </div>
      <div className={s.buttons}>
        <PrimaryButton title={reviewTitle} onClick={onReview} disabled={busy} testId="review-game" />
        <div className={s.buttonRow}>
          <SecondaryButton title={t('Rematch')} onClick={onRematch} disabled={busy} testId="rematch" />
          <SecondaryButton title={t('New bot')} onClick={onNewBot} disabled={busy} />
        </div>
      </div>
    </Sheet>
  )
}

function PlayerColumn({ avatar, name, detail, mono, isWinner }: { avatar: string; name: string; detail: string; mono?: boolean; isWinner: boolean }) {
  return (
    <div className={s.player}>
      <span className={s.playerAvatar}>
        <AvatarImage src={avatar} size={64} />
        {isWinner && <span className={s.winnerRing} />}
      </span>
      <span className={s.playerName}>{name}</span>
      <span className={s.playerDetail} style={{ fontFamily: mono ? 'var(--font-mono)' : undefined }}>
        {detail}
      </span>
    </div>
  )
}

function AccuracyNumber({ value, pending }: { value: number | undefined; pending: boolean }) {
  return (
    <span
      className={s.accuracy}
      style={{ color: value === undefined ? 'var(--color-text-secondary)' : undefined, opacity: pending && value === undefined ? 0.5 : 1 }}
    >
      {value === undefined ? '-' : oneDecimal(value)}
    </span>
  )
}

function ClassChips({ counts }: { counts: { moveClass: MoveClass; count: number }[] }) {
  return (
    <div className={s.chips}>
      {counts.map((c) => (
        <span key={c.moveClass} className={s.chip} aria-label={`${c.count} ${moveClassLabel(c.moveClass)}`}>
          <span className={s.chipBadge}>
            <MoveBadge moveClass={c.moveClass} scale={0.82} />
          </span>
          {c.count}
        </span>
      ))}
    </div>
  )
}

function KeyMoment({ verdict, fen, orientation, text }: { verdict: Verdict; fen: string; orientation: Color; text: string }) {
  return (
    <div className={s.moment}>
      <MiniBoard fen={fen} size={112} orientation={orientation} highlight={verdict.uci.slice(2, 4)} badge={verdict.classification} />
      <div className={s.momentText}>
        <span className={s.momentTitle}>{t('Key moment · move %lld', Math.floor((verdict.ply + 1) / 2))}</span>
        <ClassPill moveClass={verdict.classification} />
        <span className={s.momentLine}>{text}</span>
      </div>
    </div>
  )
}
