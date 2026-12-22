// Onboarding on desktop (≥ 900 px): a split screen. The left half is the stage: the coach large,
// standing on a big perspective stone board and saying the step's line; the import shows the
// key moment of the game being read instead, and the reveal the position of the habit that
// costs the most. The right half holds the step itself (OnboardingScreen).
import { motifHabit } from '../../core/onboarding/OnboardingAnalysis'
import { RatingTier } from '../../core/profile/ProfileStats'
import { CoachAvatar, CoachText, type CoachPose } from '../../ui/Coach'
import { MiniBoard } from '../../ui/components'
import { useObserved } from '../../ui/observable'
import { chatState, FIND_POSE } from './FindStep'
import { GOAL_LINE, goalPose } from './GoalStep'
import { KeyMomentBoard } from './ImportStep'
import type { OnboardingModel } from './OnboardingModel'
import { BoardEdge, MoveMarkExtras, useMeasured } from './OnboardingParts'
import { planCoachText } from './PlanStep'
import { revealCoachText } from './RevealStep'
import { WELCOME_LINE } from './WelcomeStep'
import s from './Onboarding.module.css'

export function OnboardingStage({ model }: { model: OnboardingModel }) {
  useObserved(model)
  const [ref, width] = useMeasured<HTMLDivElement>(600)
  const step = model.step
  let content
  switch (step) {
    case 'welcome':
      content = <CoachStage pose="pleased" text={WELCOME_LINE()} width={width} />
      break
    case 'find':
      content = <CoachStage pose={FIND_POSE[chatState(model)]} width={width} />
      break
    case 'importing':
      content = (
        <div className={s.stageBoard}>
          <KeyMomentBoard model={model} size={Math.min(560, width - 96)} />
        </div>
      )
      break
    case 'question-0':
    case 'question-1':
    case 'question-2':
      content = <CoachStage pose={step === 'question-2' ? 'pleased' : 'neutral'} width={width} />
      break
    case 'reveal': {
      const top = model.report?.weaknesses[0]
      const ex = top?.example
      if (top && ex) {
        const orientation = model.games.find((g) => g.id === top.exampleGameId)?.userColor ?? 'w'
        const size = Math.min(520, width - 96)
        content = (
          <div className={s.stageBoard}>
            <div className={s.boardWrap} style={{ width: size, height: size }}>
              <MiniBoard fen={ex.facts.fenBefore} size={size} orientation={orientation} highlight={ex.uci.slice(2, 4)} badge="blunder" />
              <MoveMarkExtras uci={ex.uci} bestUci={ex.bestMove} orientation={orientation} size={size} />
            </div>
            <div className={s.stageCaption} style={{ maxWidth: size }}>
              <CoachAvatar pose="concerned" size={56} />
              <span>{motifHabit(top.motif)}</span>
            </div>
          </div>
        )
      } else content = <CoachStage pose="pleased" text={revealCoachText(model, RatingTier.of(model.rating))} width={width} />
      break
    }
    case 'goal':
      content = <CoachStage pose={goalPose(model.chance)} text={GOAL_LINE()} width={width} />
      break
    case 'plan':
      content = <CoachStage pose="pleased" text={planCoachText(model)} width={width} />
      break
  }
  return (
    <aside className={s.stagePanel} ref={ref} data-testid="onb-stage">
      {content}
    </aside>
  )
}

/** The coach standing on the near edge of a big board, his line in a bubble above him. */
function CoachStage({ pose, text, width }: { pose: CoachPose; text?: string; width: number }) {
  const coach = Math.round(Math.max(260, Math.min(440, width * 0.58)))
  return (
    <div className={s.coachStage}>
      {text && (
        <div className={s.stageBubble} key={text}>
          <CoachText text={text} />
        </div>
      )}
      <div className={s.stageCoach} style={{ marginBottom: -Math.round(coach * 0.2) }}>
        <CoachAvatar key={pose} pose={pose} size={coach} />
      </div>
      <BoardEdge ranks={3} height={Math.round(coach * 0.75)} />
    </div>
  )
}
