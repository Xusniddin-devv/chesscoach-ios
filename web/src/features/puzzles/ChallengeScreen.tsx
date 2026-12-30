// A friend's challenge (/challenge#…): "Aziz scored 23. Beat it.", the same puzzles (the same Rush
// seed, or the same set), then both scores and a challenge back. No account needed; the link is
// read as untrusted input (core/puzzles/Challenge.ts) and never counts against the free run.
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { decodeChallenge, type Challenge } from '../../core/puzzles/Challenge'
import { solverColor, solvingFen, type Puzzle } from '../../core/puzzles/Puzzle'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { bestAfter, rushQueue, RUSH_SECONDS, RUSH_STRIKES } from '../../core/puzzles/PuzzleRush'
import { readPref, writePref } from '../../data/prefsStore'
import { t } from '../../i18n'
import { useLanguage, useSubscription } from '../../ui/observable'
import { ChunkyButton, CHUNKY_SURFACE } from '../../ui/training/Chunky'
import { ShareText } from '../share/shareText'
import { makeSessionSetup } from './PuzzleSessionModel'
import { Fact, PreviewHero, RushPage, RushResultView, RushRunView } from './RushParts'
import { RushModel } from './RushModel'
import s from './Rush.module.css'

/** The challenge's puzzles; undefined when an id isn't in this build's bank. */
export function challengeQueue(c: Challenge, bank: typeof PuzzleBank): Puzzle[] | undefined {
  if (c.mode === 'rush') return c.seed !== undefined ? rushQueue(c.seed, bank.all) : undefined
  const puzzles = (c.ids ?? []).map((id) => bank.puzzle(id))
  if (puzzles.some((p) => p === undefined)) return undefined
  const kept = makeSessionSetup('practice', '', puzzles as Puzzle[]).puzzles
  return kept.length === puzzles.length ? kept : undefined
}

export function ChallengeScreen() {
  useLanguage()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const challenge = useMemo(() => decodeChallenge(hash), [hash])
  const [loaded, setLoaded] = useState(PuzzleBank.isLoaded)
  const [model, setModel] = useState<RushModel>()
  // Re-render here too when the run ends, to swap the board for the result.
  useSubscription(model)
  useEffect(() => {
    if (!loaded) void PuzzleBank.load().then(() => setLoaded(true))
  }, [loaded])
  useEffect(() => () => model?.dispose(), [model])
  const queue = useMemo(() => (challenge && loaded ? challengeQueue(challenge, PuzzleBank) : undefined), [challenge, loaded])
  const leave = () => navigate('/puzzles', { replace: true })

  if (!challenge || (loaded && !queue)) {
    return (
      <RushPage onBack={leave} testId="challenge-broken">
        <PreviewHero pose="concerned">
          <h1 className={s.title}>{t("This challenge link doesn't work.")}</h1>
          <p className={s.lead}>{t('Ask for a new one, or start your own.')}</p>
          <div className={s.actions}>
            <ChunkyButton onClick={() => navigate('/puzzles/rush')}>{t('Puzzle Rush')}</ChunkyButton>
          </div>
        </PreviewHero>
      </RushPage>
    )
  }
  if (!queue) return <div className={s.page} />

  const rush = challenge.mode === 'rush'
  const who = challenge.name ?? t('A friend')
  const start = () => {
    const m = new RushModel(rush ? { queue, timeLimitMs: RUSH_SECONDS * 1000, maxStrikes: RUSH_STRIKES } : { queue })
    if (rush) {
      const unsubscribe = m.subscribe(() => {
        if (m.phase !== 'over') return
        unsubscribe()
        const next = bestAfter(readPref('rush.best'), m.score)
        if (next.isNew) void writePref('rush.best', next.best)
      })
    }
    setModel(m)
    m.start()
  }

  if (model && model.phase !== 'over') return <RushRunView model={model} title={rush ? t('Puzzle Rush') : t('Puzzle challenge')} onClose={() => model.end()} />
  if (model) {
    const score = model.score
    const last = [...model.results].reverse().find((r) => r.solved) ?? model.results.at(-1)
    const lastPuzzle = (last && queue.find((p) => p.id === last.id)) ?? queue[0]
    return (
      <RushResultView
        label={rush ? t('Puzzle Rush') : t('Puzzle challenge')}
        score={score}
        scoreLine={rush ? (score === 1 ? t('puzzle solved') : t('puzzles solved')) : t('of %lld solved', queue.length)}
        results={model.results}
        opponent={{ name: challenge.name, score: challenge.score }}
        share={() => ({ ...ShareText.challenge(score, challenge.score, challenge.name, rush), fen: solvingFen(lastPuzzle) ?? lastPuzzle.fen, orientation: solverColor(lastPuzzle) })}
        challenge={rush ? { mode: 'rush', seed: challenge.seed, score } : { mode: 'set', ids: challenge.ids, score }}
        primary={
          <ChunkyButton {...(rush ? {} : CHUNKY_SURFACE)} onClick={() => navigate(rush ? '/puzzles/rush' : '/puzzles')} testId="challenge-next">
            {rush ? t('Your own Puzzle Rush') : t('More puzzles')}
          </ChunkyButton>
        }
        onBack={leave}
      />
    )
  }

  return (
    <RushPage onBack={leave} testId="challenge-landing">
      <PreviewHero puzzle={queue[0]}>
        <span className={s.label}>{rush ? t('Puzzle Rush') : t('Puzzle challenge')}</span>
        <h1 className={s.title} data-testid="challenge-headline">
          {t('%@ scored %lld.', who, challenge.score)} <span style={{ color: 'var(--color-accent)' }}>{t('Beat it.')}</span>
        </h1>
        <p className={s.lead}>{rush ? t('The same puzzles. Three minutes, three strikes.') : t('The same %lld puzzles. One try each.', queue.length)}</p>
        <div className={s.facts}>
          <Fact value={String(challenge.score)} label={t('To beat')} />
          {rush ? <Fact value="3:00" label={t('On the clock')} /> : <Fact value={String(queue.length)} label={t('Puzzles')} />}
        </div>
        <div className={s.actions} style={{ marginTop: 8 }}>
          <ChunkyButton onClick={start} testId="challenge-start">
            {t('Start')}
          </ChunkyButton>
        </div>
      </PreviewHero>
    </RushPage>
  )
}
