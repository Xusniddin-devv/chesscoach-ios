// A repertoire drill (/you/openings/drill?c=&line=&fix=&played=): the lesson player on a weak
// line. You play your side from the first move (the other side answers as in your games), then
// the fix at the spot where you went wrong, then a little of the engine's line; every move must be
// the right one to go on. A spot without a stored review gets its fix from the engine first.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { OpeningBook } from '../../core/analysis/OpeningBook'
import { drillHref, drillLesson, fixStepIndex, parseDrillQuery, type DrillSpec } from '../../core/repertoire/Drill'
import { familyOf } from '../../core/repertoire/Repertoire'
import type { Lesson } from '../../core/lessons/Lesson'
import { Rules, START_FEN } from '../../core/rules/Rules'
import { useIsPro } from '../../data/player'
import { useRepertoire } from '../../data/repertoire'
import { recordActivity } from '../../data/training'
import { getEngine } from '../../engine/StockfishEngine'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { marked, type CoachPose } from '../../ui/Coach'
import { NavHeader } from '../../ui/NavHeader'
import { useLanguage, useObserved } from '../../ui/observable'
import { UpgradeButton } from '../../ui/ProGate'
import { AnswerPills, TrainingFrame, type Answer, type ProgressSegment, type TrainingBand } from '../../ui/training/TrainingFrame'
import { LessonModel, nextQuestion } from '../learn/LessonModel'
import { InfoCard } from '../shared/InfoCard'
import { moveLabel } from './RepertoireParts'
import p from '../../ui/page.module.css'

type Spec = Omit<DrillSpec, 'title'>
type Load = { kind: 'loading' } | { kind: 'ready'; lesson: Lesson } | { kind: 'failed' }

export function DrillScreen() {
  useLanguage()
  const { search } = useLocation()
  const isPro = useIsPro()
  const spec = useMemo(() => parseDrillQuery(search), [search])
  const [load, setLoad] = useState<Load>({ kind: 'loading' })

  useEffect(() => {
    if (!spec || !isPro) return
    let live = true
    setLoad({ kind: 'loading' })
    void (async () => {
      try {
        await OpeningBook.load()
        let fix = spec.fix
        if (fix.length === 0) {
          const result = await getEngine().analyze({ startFen: START_FEN, moves: spec.path, depth: 16, multiPV: 1 })
          fix = result.lines[0]?.pv.length ? result.lines[0].pv : result.bestMove ? [result.bestMove] : []
        }
        const opening = OpeningBook.deepest(START_FEN, spec.path)
        const lesson = drillLesson({ ...spec, fix, title: opening ? familyOf(opening.name) : undefined })
        if (live) setLoad(lesson ? { kind: 'ready', lesson } : { kind: 'failed' })
      } catch {
        if (live) setLoad({ kind: 'failed' })
      }
    })()
    return () => {
      live = false
    }
  }, [spec, isPro])

  if (!spec) return <Navigate to="/you/openings" replace />
  if (!isPro)
    return (
      <div className={p.page} data-testid="drill-locked">
        <NavHeader title={t('Drill')} />
        <p className={p.secondary}>{t('Drills on your own lines are part of Pro.')}</p>
        <UpgradeButton feature="repertoire" title={t('Unlock drills')} />
      </div>
    )
  if (load.kind === 'failed')
    return (
      <div className={p.page} data-testid="drill-failed">
        <NavHeader title={t('Drill')} />
        <p className={p.secondary}>{t("This line can't be drilled. Try another.")}</p>
      </div>
    )
  if (load.kind === 'loading') return <div className={p.loading} data-testid="drill-loading" />
  return <DrillPlayer key={load.lesson.id + load.lesson.steps.length} lesson={load.lesson} spec={spec} />
}

function DrillPlayer({ lesson, spec }: { lesson: Lesson; spec: Spec }) {
  const navigate = useNavigate()
  const data = useRepertoire()
  const model = useMemo(() => new LessonModel(lesson, { onComplete: () => void recordActivity() }), [lesson])
  useObserved(model)
  const [feedback, setFeedback] = useState<{ kind: 'correct' | 'wrong'; step: number; answer?: string }>()
  useEffect(() => {
    model.start()
    return () => model.dispose()
  }, [model])

  const close = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/you/openings', { replace: true })
  }
  const player = model.player
  const status = player.status
  const fixAt = fixStepIndex(spec)
  const atFix = player.stepIndex === fixAt && status.kind === 'userTurn'
  const fixDone = player.stepIndex > fixAt

  // The answers at the fix include the move you played there before.
  const question = feedback === undefined ? nextQuestion(player) : undefined
  let answers: Answer[] = question?.answers ?? []
  if (question && atFix && spec.played && !answers.some((a) => a.uci === spec.played)) {
    const applied = Rules.apply(spec.played, player.fen)
    const piece = Rules.piece(spec.played.slice(0, 2), player.fen)
    if (applied && piece) {
      const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' } as const
      answers = [...answers.slice(0, -1), { uci: spec.played, san: applied.san, piece: names[piece.kind] }].sort((a, b) => a.san.localeCompare(b.san))
    }
  }

  const submit = (uci: string): boolean => {
    const step = player.userMovesDone
    const correct = player.expectedMove
    const wasFix = player.stepIndex === fixAt
    const accepted = model.move(uci)
    if (player.status.kind === 'completed') return accepted
    if (accepted && wasFix) setFeedback({ kind: 'correct', step })
    else if (!accepted && model.wrongMove && correct) setFeedback({ kind: 'wrong', step, answer: Rules.apply(correct, player.fen)?.san })
    return accepted
  }

  const segments: ProgressSegment[] = Array.from({ length: player.userMovesTotal }, (_, i) => (i < player.userMovesDone ? 'done' : i === player.userMovesDone ? 'current' : 'open'))
  const pose: CoachPose = status.kind === 'completed' || feedback?.kind === 'correct' ? 'pleased' : feedback?.kind === 'wrong' ? 'concerned' : atFix ? 'thinking' : 'neutral'

  const playedSan = spec.played ? Rules.apply(spec.played, Rules.fen(START_FEN, spec.path) ?? START_FEN)?.san : undefined
  const moveNumber = Math.floor(spec.path.length / 2) + 1
  const lines = [marked(lesson.summary)]
  if (status.kind === 'completed') lines.push(t('**Line fixed.** Play it in your next game.'))
  else if (status.kind === 'autoTurn') lines.push(lesson.userColor === 'w' ? t('Black answers…') : t('White answers…'))
  else if (status.kind === 'userTurn' && feedback === undefined) {
    if (atFix) lines.push(marked(playedSan ? t('**The spot.** You played %@ here. Find better.', playedSan) : t('**The spot.** Here you left the book. Find the best move.')))
    else if (fixDone) lines.push(t('**Keep going.** The next move of the line.'))
    else lines.push(t('**Your move.** As you play it.'))
  }

  const spots = data ? [...data.white.weakSpots, ...data.black.weakSpots] : []
  const index = spots.findIndex((w) => w.color === spec.color && w.path.join(' ') === spec.path.join(' '))
  const next = index >= 0 ? spots[index + 1] : undefined

  let band: TrainingBand | undefined
  if (status.kind === 'completed') {
    band = {
      id: 'complete',
      kind: 'success',
      title: t('Line fixed'),
      detail: t('%lld of %lld moves, all yours.', player.userMovesTotal, player.userMovesTotal),
      primary: next ? t('Next line') : t('Done'),
      onPrimary: () => (next ? navigate(drillHref({ color: next.color, path: next.path, fix: next.fix?.line ?? [], played: next.played.uci }), { replace: true }) : close()),
      secondary: t('Again'),
      onSecondary: () => {
        setFeedback(undefined)
        model.restart()
      },
    }
  } else if (feedback?.kind === 'correct') {
    band = { id: `correct-${feedback.step}`, kind: 'success', title: t('That’s the fix'), primary: t('Continue'), onPrimary: () => setFeedback(undefined) }
  } else if (feedback?.kind === 'wrong') {
    band = {
      id: `wrong-${feedback.step}`,
      kind: 'failure',
      title: t('Not this one'),
      detail: feedback.answer ? t('[%@] is the move here.', feedback.answer) : undefined,
      primary: t('Try again'),
      onPrimary: () => setFeedback(undefined),
    }
  }

  return (
    <TrainingFrame
      segments={segments}
      info={
        <InfoCard
          art={{ icon: 'lesson', accent: true }}
          label={t('Drill')}
          title={lesson.title}
          meta={playedSan ? t('Fix %@', moveLabel(moveNumber, spec.color, playedSan)) : undefined}
          progress={{ done: player.userMovesDone, total: player.userMovesTotal }}
          testId="drill-info"
        />
      }
      pose={pose}
      lines={lines}
      band={band}
      onClose={close}
      hintEnabled={model.interactive && feedback === undefined}
      onHint={() => model.hint()}
      bottomTitle={t('Continue')}
      bottomEnabled={false}
      onBottom={() => {}}
      board={(side) => (
        <Board
          tracker={model.tracker}
          fen={player.fen}
          orientation={lesson.userColor}
          interactive={model.interactive && feedback === undefined}
          size={side}
          lastMove={model.lastMove}
          squareTint={model.squareTint}
          arrows={model.arrows}
          onMove={submit}
        />
      )}
      answers={
        <div style={{ height: 52 }}>
          <AnswerPills answers={answers} enabled={question !== undefined && model.interactive} onPick={(uci) => void submit(uci)} />
        </div>
      }
    />
  )
}
