// Port of App/Features/Play/CoachCard.swift: Training interrupt: the move's class, a plain-words
// explanation and the three ways on. Opaque `surface` with a hairline edge.
import type { Verdict } from '../../core/analysis/Classifier'
import { explain, type MoveWording } from '../../core/analysis/Explainer'
import { t } from '../../i18n'
import { CoachAvatar, CoachText, marked, poseFor } from '../../ui/Coach'
import { ClassPill, PrimaryButton, SecondaryButton, TextButton } from '../../ui/components'
import { LockedExplanation, ProGate } from '../../ui/ProGate'
import s from './CoachCard.module.css'

export function CoachCard({
  verdict,
  wording,
  onTakeBack,
  onShowBest,
  onContinue,
}: {
  verdict: Verdict
  wording: MoveWording
  onTakeBack: () => void
  onShowBest: () => void
  onContinue: () => void
}) {
  return (
    <div className={s.card} data-testid="coach-card" role="region" aria-label={t('Coach')}>
      <div className={s.top}>
        <CoachAvatar pose={poseFor(verdict.classification)} size={44} className={s.avatar} />
        <div className={s.words}>
          <ClassPill moveClass={verdict.classification} />
          <ProGate feature="trainingExplanations" locked={<LockedExplanation />}>
            <CoachText text={marked(explain(verdict, wording), verdict.san)} />
          </ProGate>
        </div>
      </div>
      <div className={s.buttons}>
        <SecondaryButton title={t('Take back')} onClick={onTakeBack} testId="coach-take-back" />
        <PrimaryButton title={t('Show best')} onClick={onShowBest} testId="coach-show-best" />
      </div>
      <TextButton title={t('Continue')} onClick={onContinue} className={s.continue} testId="coach-continue" />
    </div>
  )
}
