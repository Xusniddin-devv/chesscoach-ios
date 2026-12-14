// Port of WelcomeStep (OnboardingIntroSteps.swift): one confident screen, the coach standing on
// the edge of a board, saying hello.
import { t } from '../../i18n'
import { LEGAL } from '../../purchases/config'
import { usePurchases } from '../../purchases/store'
import { CoachBubble } from '../../ui/Coach'
import { useIsDesktop } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import type { OnboardingModel } from './OnboardingModel'
import { BoardEdge } from './OnboardingParts'
import s from './Onboarding.module.css'

export const WELCOME_LINE = () => t("Hi, I'm your coach. Show me your games and I'll tell you what keeps costing you.")

export function WelcomeStep({ model }: { model: OnboardingModel }) {
  // The first screen is also the product page a visitor (or Paddle's reviewer) lands on: what it
  // is, the price from the live product when known, and the legal pages.
  const store = usePurchases()
  const price = store.configured ? store.price?.formatted : undefined
  // Desktop: the coach and his hello stand in the left half (OnboardingStage).
  const desktop = useIsDesktop()
  return (
    <div className={s.screen} data-testid="onb-welcome">
      <div className={s.brand}>{t('Chess Coach')}</div>
      <div className={s.spacer} />
      {!desktop && (
        <div className={s.stage}>
          <div className={s.onEdge}>
            <CoachBubble pose="pleased" text={WELCOME_LINE()} avatarSize={200} />
          </div>
          <BoardEdge />
        </div>
      )}
      <div className={s.welcomeText}>
        <h1 className={s.hero}>{t('Your games,\nread by a coach.')}</h1>
        <p className={s.body}>{t('Bring your chess.com or Lichess games. Every move is read right here on this device. Powered by Stockfish.')}</p>
        {price && (
          <p className={s.priceLine} data-testid="welcome-price">
            {t('Coach Pro lifetime: %@ once.', price)}
          </p>
        )}
      </div>
      <div className={s.spacer} />
      <div className={s.footer}>
        <ChunkyButton onClick={() => model.go('find')} testId="onb-get-started">
          {t('Get started')}
        </ChunkyButton>
        <nav className={s.legal} aria-label={t('Pricing')}>
          <a href={LEGAL.pricing}>{t('Pricing')}</a>
          <a href={LEGAL.terms}>{t('Terms')}</a>
          <a href={LEGAL.privacy}>{t('Privacy')}</a>
          <a href={LEGAL.refunds}>{t('Refunds')}</a>
        </nav>
      </div>
    </div>
  )
}
