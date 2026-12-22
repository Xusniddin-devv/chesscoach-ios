// Port of GoalStep.swift: scrub the rating distribution like an equalizer; the bars between
// today and the target light up. Live "top N %", period chips and an honest estimated chance.
import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { importPlatformTitle } from '../../core/import/ImportTypes'
import { GoalModel, RatingDistribution } from '../../core/onboarding/GoalModel'
import { RatingTier } from '../../core/profile/ProfileStats'
import { idiv } from '../../core/util'
import { getLanguage, t } from '../../i18n'
import { CoachBubble, type CoachPose } from '../../ui/Coach'
import { integer } from '../../ui/format'
import { useIsDesktop, useObserved } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import type { OnboardingModel } from './OnboardingModel'
import { OnboardingScaffold, PieceArt, useElementWidth } from './OnboardingParts'
import s from './Onboarding.module.css'

/** "Top 2.4%" under 1 %, else whole percent. */
export function topPercent(p: number): string {
  const f = new Intl.NumberFormat(getLanguage(), { style: 'percent', minimumFractionDigits: p < 1 ? 1 : 0, maximumFractionDigits: p < 1 ? 1 : 0 })
  return f.format(p < 1 ? p / 100 : Math.round(p) / 100)
}

export const GOAL_LINE = () => t("Pick a target along the players. I'll be honest about the odds.")

/** The coach's face at the odds. */
export function goalPose(chance: number): CoachPose {
  return chance >= 60 ? 'pleased' : chance < 25 ? 'thinking' : 'neutral'
}

export function GoalStep({ model, onSet }: { model: OnboardingModel; onSet: () => void }) {
  useObserved(model)
  const chance = model.chance
  const pose = goalPose(chance)
  const desktop = useIsDesktop()
  const tier = RatingTier.of(model.target)
  const site = model.platform ? importPlatformTitle(model.platform) : 'chess.com'
  const gain = integer(model.target - model.rating)

  return (
    <OnboardingScaffold
      model={model}
      testId="onb-goal"
      footer={
        <ChunkyButton onClick={onSet} testId="onb-set-my-goal">
          {t('Set my goal')}
        </ChunkyButton>
      }
    >
      {!desktop && <CoachBubble pose={pose} text={GOAL_LINE()} avatarSize={72} />}

      <div className={s.readout}>
        <div className={s.readoutTop}>
          <span className={s.target} data-testid="onb-target">
            {integer(model.target)}
          </span>
          <span className={s.readoutTier}>
            <PieceArt kind={RatingTier.pieceKind(tier)} size={30} />
            {RatingTier.name(tier)}
          </span>
        </div>
        <div className={s.readoutLine}>
          {t('Top %@ of %@ players', topPercent(model.distribution.topPercent(model.target)), site)}{' '}
          <span style={{ color: 'var(--color-text-secondary)' }}>{t('· +%@ from today', gain)}</span>
        </div>
      </div>

      <DistributionScrubber distribution={model.distribution} current={model.rating} target={model.target} onChange={(v) => model.setTarget(v)} />

      <div className={s.periods} role="radiogroup">
        {GoalModel.periods.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={model.months === m}
            className={`${s.period} ${model.months === m ? s.periodOn : ''}`}
            onClick={() => model.setMonths(m)}
            data-testid={`onb-period-${m}`}
          >
            {m === 12 ? t('1 year') : m === 1 ? t('1 month') : t('%lld months', m)}
          </button>
        ))}
      </div>

      <div className={s.chanceCard}>
        <div className={s.chanceTop}>
          <span className={s.chance} data-testid="onb-chance">
            {chance}%
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className={s.chanceTitle}>{t('Estimated chance')}</span>
            <span className={s.caption}>{t('An estimate from typical progress, not a promise')}</span>
          </span>
        </div>
        <p className={s.verdict}>{GoalModel.verdict(chance, model.months)}</p>
        <p className={s.promise}>{t('Practice daily with Chess Coach and you can do it.')}</p>
      </div>
    </OnboardingScaffold>
  )
}

/** Vertical bars per 50 points (share of players), the user's rating marked, the target scrubbed with a finger. */
function DistributionScrubber({ distribution, current, target, onChange }: { distribution: RatingDistribution; current: number; target: number; onChange: (v: number) => void }) {
  const chart = useRef<HTMLDivElement>(null)
  const w = useElementWidth(chart, 340)
  const h = 132
  const span = GoalModel.pickerSpan
  const window = GoalModel.pickerWindow(current)
  const bw = RatingDistribution.bucketWidth
  const bars: { rating: number; share: number }[] = []
  for (let r = window.lowerBound; r < window.upperBound; r += bw) bars.push({ rating: r, share: distribution.below(r + bw) - distribution.below(r) })
  const peak = Math.max(...bars.map((b) => b.share), 1e-9)
  const pitch = w / bars.length
  const x = (rating: number) => ((rating - window.lowerBound) / span) * w
  const floor = idiv(current, 50) * 50

  const scrub = (clientX: number) => {
    const el = chart.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const raw = window.lowerBound + Math.trunc(((clientX - box.left) / box.width) * span)
    const snapped = idiv(raw + 25, 50) * 50
    onChange(GoalModel.clampTarget(snapped, current))
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    scrub(e.clientX)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e.clientX)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(GoalModel.clampTarget(target + 50, current))
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(GoalModel.clampTarget(target - 50, current))
    else return
    e.preventDefault()
  }

  return (
    <div className={s.scrubber}>
      <div
        ref={chart}
        className={s.chart}
        role="slider"
        tabIndex={0}
        aria-label={t('Goal rating')}
        aria-valuenow={target}
        aria-valuemin={GoalModel.minimumTarget(current)}
        aria-valuemax={window.upperBound}
        onPointerDown={down}
        onPointerMove={move}
        onKeyDown={key}
        data-testid="onb-scrubber"
      >
        <div className={s.bars}>
          {bars.map((bar) => {
            const lit = bar.rating >= floor && bar.rating < target
            const fill = lit ? 'var(--color-accent)' : bar.rating < current ? 'rgb(236 238 238 / 0.28)' : 'var(--color-surface2)'
            return (
              <span key={bar.rating}>
                <i style={{ width: Math.max(2, pitch * 0.55), height: Math.max(6, (h * bar.share) / peak * 0.92), background: fill }} />
              </span>
            )
          })}
        </div>
        <span className={s.todayLine} style={{ left: x(current) - 1 }} />
        <span className={s.handle} style={{ left: x(target) - 8 }}>
          <span />
          <span />
        </span>
      </div>
      <div className={s.axis}>
        <span className={s.axisYou} style={{ left: Math.max(0, Math.min(w - 70, x(current) - 20)) }}>
          {t('You · %@', integer(current))}
        </span>
        <span className={s.axisEnds}>
          <span>{window.lowerBound}</span>
          <span>{window.upperBound}</span>
        </span>
      </div>
      <span className={s.caption}>{t('Approximate distribution of active players')}</span>
    </div>
  )
}
