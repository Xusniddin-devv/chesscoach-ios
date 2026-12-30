// Port of App/Features/Paywall/ProGate.swift's gate: `children` for Pro, `locked` otherwise.
// `useIsPro()` is a stub that returns true until RevenueCat web lands (spec → Pro).
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { modalBackground, type ModalState } from '../app/modal'
import { useIsPro } from '../data/player'
import { t } from '../i18n'
import { useIsDesktop } from './observable'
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
  | 'repertoire'

export function ProGate({ feature, children, locked }: { feature: ProFeature; children: ReactNode; locked: ReactNode }) {
  const pro = useIsPro()
  return <span data-pro-feature={feature} style={{ display: 'contents' }}>{pro ? children : locked}</span>
}

/** The Training card's explanation for free users: one line and the upgrade link. */
export function LockedExplanation() {
  const open = useUpgrade('trainingExplanations')
  return (
    <span className={s.locked}>
      <span>{t("Why it's a mistake, in plain words, is part of Pro.")}</span>
      <button type="button" className={s.upgrade} onClick={open}>
        {t('Unlock explanations')}
      </button>
    </span>
  )
}

/**
 * Opens the paywall for `feature` (iOS `UpgradeButton`'s sheet; here the /paywall route). On
 * desktop it opens as a modal over the current screen, which stays as it is underneath.
 */
export function useUpgrade(feature?: ProFeature): () => void {
  const navigate = useNavigate()
  const location = useLocation()
  const desktop = useIsDesktop()
  return () => {
    const to = feature ? `/paywall?feature=${feature}` : '/paywall'
    if (!desktop) return navigate(to)
    const state: ModalState = { background: modalBackground(location.state) ?? location }
    navigate(to, { state })
  }
}

/** Accent headline text button that opens the paywall: "Keep solving with Pro". */
export function UpgradeButton({ feature, title, children }: { feature?: ProFeature; title?: string; children?: ReactNode }) {
  const open = useUpgrade(feature)
  return (
    <button type="button" className={children ? s.plain : s.upgradeHeadline} onClick={open} data-testid={`upgrade-${feature ?? 'pro'}`}>
      {children ?? title}
    </button>
  )
}
