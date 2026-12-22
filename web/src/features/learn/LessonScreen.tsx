// Port of App/Features/Learn/LessonView.swift: the lesson player on the same TrainingFrame as the
// puzzle solver. One progress segment per move to play, the coach narrating each step, the board
// edge to edge, and for scripted lines "Which move?" answer pills under the board (the board
// accepts the move too). The verdict is the same sliding band.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { ALL_LESSON_TRACKS, LessonLibrary, lessonTrackTitle, type Lesson } from '../../core/lessons/Lesson'
import { useIsPro } from '../../data/player'
import { LessonAllowance } from '../../data/training'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { marked, type CoachPose } from '../../ui/Coach'
import { useLanguage, useObserved } from '../../ui/observable'
import { useUpgrade } from '../../ui/ProGate'
import { AnswerPills, TrainingFrame, type ProgressSegment, type TrainingBand } from '../../ui/training/TrainingFrame'
import { InfoCard } from '../shared/InfoCard'
import { lessonGlyph } from './LearnScreen'
import { LessonModel, nextQuestion } from './LessonModel'

type Feedback = { kind: 'correct'; note: string; step: number } | { kind: 'wrong'; answer: string; step: number }

export function LessonScreen() {
  useLanguage()
  const { id } = useParams()
  const lesson = id ? LessonLibrary.lesson(id) : undefined
  if (!lesson) return <Navigate to="/learn" replace />
  return <LessonPlayerView key={lesson.id} lesson={lesson} />
}

function LessonPlayerView({ lesson }: { lesson: Lesson }) {
  const navigate = useNavigate()
  const isPro = useIsPro()
  const upgrade = useUpgrade('allLessons')
  const model = useMemo(() => new LessonModel(lesson), [lesson])
  useObserved(model)
  const [feedback, setFeedback] = useState<Feedback>()
  useEffect(() => {
    model.start()
    return () => model.dispose()
  }, [model])

  const close = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/learn', { replace: true })
  }
  const track = LessonLibrary.lessons(lesson.track)
  const index = track.findIndex((l) => l.id === lesson.id)
  const nextLesson = index >= 0 && index + 1 < track.length ? track[index + 1] : undefined

  const player = model.player
  const status = player.status
  const white = lesson.userColor === 'w'
  const question = feedback === undefined ? nextQuestion(player) : undefined

  const submit = (uci: string): boolean => {
    const q = nextQuestion(player)
    const step = player.userMovesDone
    const accepted = model.move(uci, { hold: player.isScripted && q !== undefined })
    if (!player.isScripted || player.status.kind === 'completed') return accepted
    if (accepted && q) setFeedback({ kind: 'correct', note: q.note, step })
    else if (!accepted && model.wrongMove && q) setFeedback({ kind: 'wrong', answer: q.correct.san, step })
    return accepted
  }

  const segments: ProgressSegment[] =
    lesson.goal !== 'line'
      ? [status.kind === 'completed' ? 'done' : 'current']
      : Array.from({ length: player.userMovesTotal }, (_, i) => (i < player.userMovesDone ? 'done' : i === player.userMovesDone ? 'current' : 'open'))

  const pose: CoachPose =
    status.kind === 'completed' ? 'pleased' : status.kind === 'failed' ? 'concerned' : feedback?.kind === 'wrong' ? 'concerned' : feedback?.kind === 'correct' ? 'pleased' : model.thinking ? 'thinking' : 'neutral'

  const lines = [marked(lesson.summary)]
  if (player.userMovesDone > 0 && player.explanation !== '' && player.explanation !== lesson.summary) lines.push(marked(player.explanation))
  switch (status.kind) {
    case 'completed':
      lines.push(
        lesson.goal === 'line'
          ? t('**You played the whole line.** Use it in your next game.')
          : lesson.goal === 'mate'
            ? marked(lesson.summary)
            : lesson.goal === 'win'
              ? t('**Checkmate.** That technique wins every time.')
              : t("**Draw held.** Knowing when it's a draw saves half points."),
      )
      break
    case 'failed':
      lines.push(t('%@ Try it again.', marked(status.reason)))
      break
    case 'autoTurn':
      if (!model.held) lines.push(white ? t('Black answers…') : t('White answers…'))
      break
    case 'opponentTurn':
      lines.push(t('My move. Let me think.'))
      break
    case 'userTurn':
      if (question) lines.push(question.prompt)
      else if (feedback === undefined) {
        if (lesson.goal === 'mate') lines.push(white ? t('White to move. **Mate in one.**') : t('Black to move. **Mate in one.**'))
        else if (lesson.goal === 'win') lines.push(white ? t("You have White. **Checkmate me.** I'll defend as well as I can.") : t("You have Black. **Checkmate me.** I'll defend as well as I can."))
        else if (lesson.goal === 'draw') lines.push(white ? t('You have White. **Hold the draw.**') : t('You have Black. **Hold the draw.**'))
      }
      break
  }
  if (model.engineFailed) lines.push(t('The engine stopped. Close and open the lesson again.'))

  const nextLocked = nextLesson ? LessonAllowance.isLocked(nextLesson, isPro) : false
  const goNext = () => {
    if (!nextLesson) return close()
    if (nextLocked) return upgrade()
    setFeedback(undefined)
    navigate(`/learn/lesson/${nextLesson.id}`, { replace: true })
  }

  let band: TrainingBand | undefined
  if (status.kind === 'completed') {
    band = {
      id: 'complete',
      kind: 'success',
      title: t('Lesson complete'),
      primary: !nextLesson ? t('Done') : nextLocked ? t('Next with Pro') : t('Next lesson'),
      onPrimary: goNext,
      secondary: t('Again'),
      onSecondary: () => {
        setFeedback(undefined)
        model.restart()
      },
    }
    if (lesson.goal === 'line') band.detail = t('%lld of %lld moves, all yours.', player.userMovesTotal, player.userMovesTotal)
  } else if (status.kind === 'failed') {
    band = { id: 'failed', kind: 'failure', title: t('Not this time'), primary: t('Try again'), onPrimary: () => model.restart() }
  } else if (feedback?.kind === 'correct') {
    band = {
      id: `correct-${feedback.step}`,
      kind: 'success',
      title: t('Correct'),
      primary: t('Continue'),
      onPrimary: () => {
        setFeedback(undefined)
        model.resume()
      },
    }
  } else if (feedback?.kind === 'wrong') {
    band = { id: `wrong-${feedback.step}`, kind: 'failure', title: t('Not this one'), detail: t('[%@] is the move here.', feedback.answer), primary: t('Try again'), onPrimary: () => setFeedback(undefined) }
  }

  return (
    <TrainingFrame
      segments={segments}
      info={
        <InfoCard
          art={{ icon: lessonGlyph(lesson), accent: true }}
          label={t('Unit %lld · %@', ALL_LESSON_TRACKS.indexOf(lesson.track) + 1, lessonTrackTitle(lesson.track))}
          title={lesson.title}
          meta={index >= 0 ? `${t('Lesson')} · ${t('%lld of %lld', index + 1, track.length)}` : undefined}
          progress={lesson.goal === 'line' ? { done: player.userMovesDone, total: player.userMovesTotal } : undefined}
          testId="lesson-info"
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
        lesson.goal === 'line' ? (
          <div style={{ height: 52 }}>
            <AnswerPills answers={question?.answers ?? []} enabled={question !== undefined && model.interactive} onPick={(uci) => void submit(uci)} />
          </div>
        ) : undefined
      }
    />
  )
}
