// Port of WelcomeStep (OnboardingIntroSteps.swift): one confident screen, the coach standing on
// the edge of a board, saying hello.
import { t } from '../../i18n'
import { CoachBubble } from '../../ui/Coach'
import { ChunkyButton } from '../../ui/training/Chunky'
import type { OnboardingModel } from './OnboardingModel'
import { BoardEdge } from './OnboardingParts'
import s from './Onboarding.module.css'

export function WelcomeStep({ model }: { model: OnboardingModel }) {
  return (
    <div className={s.screen} data-testid="onb-welcome">
      <div className={s.brand}>{t('Chess Coach')}</div>
      <div className={s.spacer} />
      <div className={s.stage}>
        <div className={s.onEdge}>
          <CoachBubble pose="pleased" text={t("Hi, I'm your coach. Show me your games and I'll tell you what keeps costing you.")} avatarSize={200} />
        </div>
        <BoardEdge />
      </div>
      <div className={s.welcomeText}>
        <h1 className={s.hero}>{t('Your games,\nread by a coach.')}</h1>
        <p className={s.body}>{t('Bring your chess.com or Lichess games. Every move is read right here on this device. Powered by Stockfish.')}</p>
      </div>
      <div className={s.spacer} />
      <div className={s.footer}>
        <ChunkyButton onClick={() => model.go('find')} testId="onb-get-started">
          {t('Get started')}
        </ChunkyButton>
      </div>
    </div>
  )
}
