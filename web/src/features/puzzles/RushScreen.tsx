// Puzzle Rush (/puzzles/rush): three minutes, puzzles getting harder, three strikes. The start
// page with the best score (free players: one run a day), the run, then the result with Share and
// Challenge a friend.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { solvingFen, solverColor } from '../../core/puzzles/Puzzle'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { bestAfter, newRushSeed, rushQueue, RushAllowance, RUSH_SECONDS, RUSH_STRIKES } from '../../core/puzzles/PuzzleRush'
import { useIsPro } from '../../data/player'
import { readPref, usePref, writePref } from '../../data/prefsStore'
import { t } from '../../i18n'
import { useLanguage, useSubscription } from '../../ui/observable'
import { UpgradeButton } from '../../ui/ProGate'
import { ChunkyButton } from '../../ui/training/Chunky'
import { ShareText } from '../share/shareText'
import { Fact, PreviewHero, RushPage, RushResultView, RushRunView } from './RushParts'
import { RushModel } from './RushModel'
import s from './Rush.module.css'

export function rushModel(seed: number): RushModel {
  return new RushModel({ queue: rushQueue(seed, PuzzleBank.all), timeLimitMs: RUSH_SECONDS * 1000, maxStrikes: RUSH_STRIKES })
}

export function RushScreen() {
  useLanguage()
  const navigate = useNavigate()
  const isPro = useIsPro()
  const best = usePref('rush.best')
  const freeDay = usePref('rush.freeDay')
  const [loaded, setLoaded] = useState(PuzzleBank.isLoaded)
  const [seed, setSeed] = useState(newRushSeed)
  const [model, setModel] = useState<RushModel>()
  // Re-render here too when the run ends, to swap the board for the result.
  useSubscription(model)
  const [newBest, setNewBest] = useState(false)
  useEffect(() => {
    if (!loaded) void PuzzleBank.load().then(() => setLoaded(true))
  }, [loaded])
  const preview = useMemo(() => (loaded ? rushQueue(seed, PuzzleBank.all, 1)[0] : undefined), [loaded, seed])
  useEffect(() => () => model?.dispose(), [model])

  const leave = () => (window.history.length > 1 ? navigate(-1) : navigate('/puzzles', { replace: true }))
  const today = PuzzleBank.dayKey(new Date())
  const canStart = RushAllowance.canStart(isPro, freeDay, today)

  const start = () => {
    if (!canStart || !loaded) return
    if (!isPro) void writePref('rush.freeDay', today)
    const m = rushModel(seed)
    const unsubscribe = m.subscribe(() => {
      if (m.phase !== 'over') return
      unsubscribe()
      const next = bestAfter(readPref('rush.best'), m.score)
      setNewBest(next.isNew)
      if (next.isNew) void writePref('rush.best', next.best)
    })
    setModel(m)
    m.start()
  }

  if (model && model.phase !== 'over') return <RushRunView model={model} title={t('Puzzle Rush')} onClose={() => model.end()} />
  if (model) return <RushResult model={model} seed={seed} best={best} newBest={newBest} canAgain={RushAllowance.canStart(isPro, freeDay, today)} onAgain={() => {
    setModel(undefined)
    setSeed(newRushSeed())
  }} onBack={leave} />

  return (
    <RushPage onBack={leave} testId="rush-start">
      <PreviewHero puzzle={preview}>
        <span className={s.label}>{t('Puzzle Rush')}</span>
        <h1 className={s.title}>{t('Three minutes. Three strikes.')}</h1>
        <p className={s.lead}>{t('Each puzzle a little harder.')}</p>
        <div className={s.facts}>
          <Fact value={best !== undefined ? String(best) : '–'} label={t('Your best')} />
          <Fact value="3:00" label={t('On the clock')} />
        </div>
        <div className={s.actions} style={{ marginTop: 8 }}>
          {canStart ? (
            <ChunkyButton onClick={start} disabled={!loaded} testId="rush-start-button">
              {t('Start')}
            </ChunkyButton>
          ) : (
            <>
              <p className={s.note}>{t("Today's free run is done. Another one tomorrow.")}</p>
              <UpgradeButton feature="unlimitedPuzzles" title={t('Unlimited runs with Pro')} />
            </>
          )}
          {canStart && !isPro && <p className={s.note}>{t('Free: one run a day')}</p>}
        </div>
      </PreviewHero>
    </RushPage>
  )
}

function RushResult({ model, seed, best, newBest, canAgain, onAgain, onBack }: { model: RushModel; seed: number; best: number | undefined; newBest: boolean; canAgain: boolean; onAgain: () => void; onBack: () => void }) {
  const score = model.score
  const last = [...model.results].reverse().find((r) => r.solved) ?? model.results.at(-1)
  const lastPuzzle = last ? (model.queue.find((p) => p.id === last.id) ?? model.puzzle) : model.puzzle
  const top = model.results.filter((r) => r.solved).reduce((m, r) => Math.max(m, r.rating), 0)
  return (
    <RushResultView
      label={t('Puzzle Rush')}
      score={score}
      scoreLine={score === 1 ? t('puzzle solved') : t('puzzles solved')}
      facts={
        <>
          <Fact value={String(Math.max(best ?? 0, score))} label={newBest ? t('New best') : t('Your best')} />
          {top > 0 && <Fact value={String(top)} label={t('Hardest solved')} />}
        </>
      }
      results={model.results}
      share={() => ({ ...ShareText.rush(score), fen: solvingFen(lastPuzzle) ?? lastPuzzle.fen, orientation: solverColor(lastPuzzle) })}
      challenge={{ mode: 'rush', seed, score }}
      primary={
        canAgain ? (
          <ChunkyButton onClick={onAgain} testId="rush-again">
            {t('Play again')}
          </ChunkyButton>
        ) : (
          <UpgradeButton feature="unlimitedPuzzles" title={t('Unlimited runs with Pro')} />
        )
      }
      onBack={onBack}
    />
  )
}
