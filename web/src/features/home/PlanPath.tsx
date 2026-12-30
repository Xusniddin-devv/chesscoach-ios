// Port of PlanPath / StepToken (App/Features/Home/TodayPlanCard.swift): a day as a short path, its
// steps as chunky tokens joined by a track (accent behind done steps). Home's Today's plan and
// onboarding's week both draw days this way.
import type { PlanTask, PlanTaskKind } from '../../core/onboarding/TrainingPlan'
import { Bot } from '../../core/play/Bots'
import { t } from '../../i18n'
import { botAvatar, Icon } from '../../ui/components'
import s from './PlanPath.module.css'

export type StepState = 'done' | 'current' | 'next'

export function glyphFor(kind: PlanTaskKind): string {
  switch (kind) {
    case 'puzzles': return 'puzzle'
    case 'ownMistakes': return 'review'
    case 'lesson': return 'lesson'
    case 'play': return 'play'
  }
}

export function PlanPath({ steps, state, onStep }: { steps: PlanTask[]; state: (task: PlanTask) => StepState; onStep?: (task: PlanTask) => void }) {
  return (
    <div className={s.path}>
      {steps.map((task, i) => (
        <StepToken
          key={task.id}
          task={task}
          state={state(task)}
          leadingLit={i > 0 && state(steps[i - 1]) === 'done'}
          hasLeading={i > 0}
          trailingLit={state(task) === 'done'}
          hasTrailing={i < steps.length - 1}
          onClick={onStep ? () => onStep(task) : undefined}
        />
      ))}
    </div>
  )
}

function StepToken({
  task,
  state,
  leadingLit,
  hasLeading,
  trailingLit,
  hasTrailing,
  onClick,
}: {
  task: PlanTask
  state: StepState
  leadingLit: boolean
  hasLeading: boolean
  trailingLit: boolean
  hasTrailing: boolean
  onClick?: () => void
}) {
  const bot = task.kind === 'play' ? Bot.all.find((b) => b.id === task.botId) : undefined
  const face = bot ? 'var(--color-board-dark)' : state === 'next' ? 'var(--color-surface2)' : 'var(--color-accent)'
  const edge = bot ? '#4f5554' : state === 'next' ? '#0e1011' : 'var(--color-accent-pressed)'
  const glyphColor = state === 'next' ? 'rgb(236 238 238 / 0.5)' : 'var(--color-on-accent)'
  const label = state === 'done' ? t('%@, done', task.title) : state === 'current' ? t('%@, next up', task.title) : t('%@, later', task.title)
  return (
    <div className={s.step}>
      <div className={s.tokenRow}>
        <div className={s.track}>
          <span style={{ background: leadingLit ? 'var(--color-accent)' : undefined, opacity: hasLeading ? 1 : 0 }} />
          <span style={{ background: trailingLit ? 'var(--color-accent)' : undefined, opacity: hasTrailing ? 1 : 0 }} />
        </div>
        {state === 'current' && <span className={s.pulse} />}
        <button type="button" className={s.token} onClick={onClick} disabled={!onClick} aria-label={label} style={{ ['--face' as string]: face, ['--edge' as string]: edge }} data-testid={`plan-step-${state}`}>
          <span className={s.face}>{bot ? <img src={botAvatar(bot)} alt="" width={50} height={50} /> : <Icon name={glyphFor(task.kind)} size={28} style={{ color: glyphColor }} />}</span>
          {state === 'done' && (
            <span className={s.check}>
              <Icon name="check" size={11} />
            </span>
          )}
        </button>
      </div>
      <span className={s.title} style={{ color: state === 'next' ? 'var(--color-text-secondary)' : undefined }}>
        {task.title}
      </span>
    </div>
  )
}
