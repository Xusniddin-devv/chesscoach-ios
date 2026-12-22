// Port of PlanStep.swift: the coach presents the week in the path language of Home's Today's
// plan: today as connected chunky tokens (its practice steps, then the bot to play as the boss),
// then days 2-7 as a vertical track of day tokens with the day's focus and what's in it.
import { motifShortName } from '../../core/onboarding/OnboardingAnalysis'
import type { PlanDay, TrainingPlan } from '../../core/onboarding/TrainingPlan'
import { Bot } from '../../core/play/Bots'
import { BotLadder } from '../../core/play/BotLadder'
import { getLanguage, t } from '../../i18n'
import { CoachBubble } from '../../ui/Coach'
import { botAvatar } from '../../ui/components'
import { useIsDesktop, useObserved } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import { planSteps } from '../home/HomeScreen'
import { PlanPath } from '../home/PlanPath'
import type { OnboardingModel } from './OnboardingModel'
import { OnboardingScaffold } from './OnboardingParts'
import s from './Onboarding.module.css'

export function PlanStep({ model, startTitle, onStart }: { model: OnboardingModel; startTitle: string; onStart: () => void }) {
  useObserved(model)
  const plan = model.plan
  const desktop = useIsDesktop()
  return (
    <OnboardingScaffold
      model={model}
      testId="onb-plan"
      footer={
        <ChunkyButton onClick={onStart} testId="onb-start">
          {startTitle}
        </ChunkyButton>
      }
    >
      {!desktop && <CoachBubble pose="pleased" text={planCoachText(model)} avatarSize={80} />}
      {plan && <WeekView plan={plan} />}
    </OnboardingScaffold>
  )
}

export function planCoachText(model: OnboardingModel): string {
  const plan = model.plan
  if (!plan) return t("Here's your week.")
  const lang = getLanguage()
  const focus = plan.focus.slice(0, 2).map((m) => motifShortName(m).toLocaleLowerCase(lang))
  const pace = model.frequency === 'daily' ? t('About fifteen minutes a day.') : model.frequency === 'weekends' ? t('Short sessions, made for weekends.') : t('Ten minutes a day.')
  if (focus.length === 2) return t("Here's your week: **%@ and %@** first. %@", focus[0], focus[1], pace)
  return t("Here's your week: **%@** first. %@", focus[0] ?? '', pace)
}

function weekday(plan: TrainingPlan, index: number): string {
  const date = new Date(plan.created)
  date.setDate(date.getDate() + index)
  return new Intl.DateTimeFormat(getLanguage(), { weekday: 'short' }).format(date)
}

/** What a later day holds: "8 puzzles · Play Cadet". */
function summary(day: PlanDay): string {
  const puzzles = day.tasks.filter((x) => x.kind === 'puzzles').reduce((n, x) => n + x.count, 0)
  const parts = puzzles > 0 ? [t('%lld puzzles', puzzles)] : []
  for (const task of day.tasks) {
    if (task.kind === 'ownMistakes') parts.push(t('%lld of your mistakes', task.count))
    else if (task.kind === 'lesson' || task.kind === 'play') parts.push(task.title)
  }
  return parts.join(' · ')
}

function WeekView({ plan }: { plan: TrainingPlan }) {
  const today = plan.days.find((d) => d.index === 0)
  const boss = new BotLadder({}, plan.rating).next ?? Bot.all[0]
  const steps = today ? planSteps(plan, [], boss, plan.created) : []
  const later = plan.days.filter((d) => d.index !== 0)
  return (
    <div data-testid="onb-week">
      {today && (
        <>
          <div className={s.today}>
            <span>{t('Today · %@', today.focus)}</span>
            <span className={s.weekday}>{weekday(plan, today.index)}</span>
          </div>
          <div style={{ paddingTop: 'var(--space-sm)' }}>
            <PlanPath steps={steps} state={(x) => (x.id === steps[0]?.id ? 'current' : 'next')} />
          </div>
        </>
      )}
      <div className={s.week}>
        {later.map((day, i) => {
          const first = i === 0
          const last = i === later.length - 1
          const botTask = day.tasks.find((x) => x.kind === 'play')
          const bot = botTask ? Bot.all.find((b) => b.id === botTask.botId) : undefined
          return (
            <div key={day.index} className={s.dayRow}>
              <div className={s.dayToken} aria-label={t('Day %lld', day.index + 1)}>
                {later.length > 1 && <span className={s.dayTrack} style={{ top: first ? 32 : 0, bottom: last ? 32 : 0 }} />}
                <span className={s.dayDisc} style={{ background: bot ? 'var(--color-board-dark)' : 'var(--color-surface2)' }}>
                  {bot ? <img src={botAvatar(bot)} alt="" width={34} height={34} /> : day.index + 1}
                </span>
              </div>
              <div className={s.dayText}>
                <span className={s.dayTitle}>{`${weekday(plan, day.index)} · ${day.focus}`}</span>
                <span className={s.daySummary}>{summary(day)}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
