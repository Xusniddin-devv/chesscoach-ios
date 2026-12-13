// Port of App/Features/Paywall/ProGate.swift's gate: `children` for Pro, `locked` otherwise.
// `useIsPro()` is a stub that returns true until RevenueCat web lands (spec → Pro).
import type { ReactNode } from 'react'
import { useIsPro } from '../data/player'
import { t } from '../i18n'
import s from './ProGate.module.css'

export type ProFeature =
  | 'trainingExplanations'
  | 'fullReview'
  | 'unlimitedPuzzles'
  | 'allLessons'
  | 'gameImport'
  | 'guessTheMove'
  | 'deepAnalysis'
  | 'allWeaknesses'
  | 'autoSync'

export function ProGate({ feature, children, locked }: { feature: ProFeature; children: ReactNode; locked: ReactNode }) {
  const pro = useIsPro()
  return <span data-pro-feature={feature} style={{ display: 'contents' }}>{pro ? children : locked}</span>
}

/** The Training card's explanation for free users: one line and the upgrade link. */
export function LockedExplanation() {
  return (
    <span className={s.locked}>
      <span>{t("Why it's a mistake, in plain words, is part of Pro.")}</span>
      <button type="button" className={s.upgrade}>
        {t('Unlock explanations')}
      </button>
    </span>
  )
}
