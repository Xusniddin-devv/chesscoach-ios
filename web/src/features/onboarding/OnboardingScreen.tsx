// Port of OnboardingFlow.swift: the onboarding container, one step at a time with a plain back
// chevron and no carousel dots. First launch shows it in place of the tabs; Settings › Import
// games opens it again (`?reimport=1`, starting at the find step with a close button).
// The plan's button saves everything first, then goes on to the paywall (first launch) or Home.
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { profileSync } from '../../auth/profileSync'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { backgroundAnalysis } from '../../data/backgroundAnalysis'
import { completedLessonIds, getGame, saveGame, savePlan, saveProfile } from '../../data/db'
import { writePref } from '../../data/prefsStore'
import { notifyDataChanged } from '../../data/training'
import { t } from '../../i18n'
import { onboardingEndsOnPaywall } from '../../purchases/LaunchRoute'
import { purchases } from '../../purchases/store'
import { requestPersistentStorage } from '../../data/persist'
import { useIsDesktop, useLanguage, useObserved } from '../../ui/observable'
import { FindStep } from './FindStep'
import { GoalStep } from './GoalStep'
import { ImportStep } from './ImportStep'
import { mergeImported, OnboardingModel, type OnboardingStore } from './OnboardingModel'
import { PlanStep } from './PlanStep'
import { QuestionStep } from './QuestionStep'
import { RevealStep } from './RevealStep'
import { OnboardingStage } from './OnboardingStage'
import { WelcomeStep } from './WelcomeStep'
import s from './Onboarding.module.css'

/** The app's storage for `OnboardingModel.save` (Swift `ProfileStore` + UserDefaults). */
const appStore: OnboardingStore = {
  saveProfile: (p) => saveProfile(p),
  async saveGames(games) {
    for (const game of games) await saveGame(mergeImported(game, await getGame(game.id)))
  },
  savePlan: (plan) => savePlan(plan),
  async savePrefs({ puzzleRating, frequency }) {
    await writePref('puzzles.rating', puzzleRating)
    if (frequency) await writePref('onboarding.frequency', frequency)
    await writePref('hasOnboarded', true)
  },
}

export function OnboardingScreen() {
  useLanguage()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const reimport = params.get('reimport') === '1'
  const [model] = useState(() => {
    const m = new OnboardingModel(reimport)
    m.background = backgroundAnalysis
    return m
  })
  useObserved(model)
  const [busy, setBusy] = useState(false)
  const desktop = useIsDesktop()

  useEffect(() => {
    // The plan needs the puzzle bank: load it while the user is still on the first steps.
    void PuzzleBank.load().catch(() => {})
    return () => model.dispose()
  }, [model])

  const setGoal = async () => {
    await PuzzleBank.load().catch(() => {})
    model.buildPlan(await completedLessonIds().catch(() => new Set<string>()))
    model.go('plan')
  }

  /** Saves everything first, then the paywall (first launch, iOS `onboardingEndsOnPaywall`) or Home. */
  const finishPlan = async () => {
    if (busy) return
    setBusy(true)
    try {
      await model.save(appStore)
    } finally {
      notifyDataChanged()
      setBusy(false)
    }
    // Signed in already: the account keeps the setup. Then ask the browser to keep this site's data.
    void profileSync.push()
    void requestPersistentStorage()
    const paywall = onboardingEndsOnPaywall({ configured: purchases.hardPaywall, isPro: purchases.isPro, reimport })
    navigate(paywall ? '/paywall?from=onboarding' : '/', { replace: true })
  }

  const content = <StepView model={model} reimport={reimport} onClose={() => navigate('/you/settings', { replace: true })} onSetGoal={() => void setGoal()} onStart={() => void finishPlan()} />
  if (!desktop) return content
  // Desktop: the stage on the left, the step in a 480 px column on the right.
  return (
    <div className={s.split}>
      <OnboardingStage model={model} />
      <div className={s.pane}>{content}</div>
    </div>
  )
}

function StepView({ model, reimport, onClose, onSetGoal, onStart }: { model: OnboardingModel; reimport: boolean; onClose: () => void; onSetGoal: () => void; onStart: () => void }) {
  const step = model.step
  switch (step) {
    case 'welcome':
      return <WelcomeStep key={step} model={model} />
    case 'find':
      return <FindStep key={step} model={model} onClose={reimport ? onClose : undefined} />
    case 'importing':
      return <ImportStep key={step} model={model} />
    case 'question-0':
    case 'question-1':
    case 'question-2':
      return <QuestionStep key={step} model={model} index={Number(step.slice(-1))} />
    case 'reveal':
      return <RevealStep key={step} model={model} />
    case 'goal':
      return <GoalStep key={step} model={model} onSet={onSetGoal} />
    case 'plan':
      return <PlanStep key={step} model={model} startTitle={reimport ? t('Start day 1') : t('Continue')} onStart={onStart} />
  }
}
