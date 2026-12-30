// Port of App/Features/Puzzles/PuzzleSessionView.swift: the puzzle solver on the shared
// TrainingFrame. X + one progress segment per puzzle + the puzzle rating in mono; the coach says
// what to find; the verdict slides up as a full-width band.
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { PuzzleExplainer } from '../../core/puzzles/PuzzleExplainer'
import { Rules } from '../../core/rules/Rules'
import { currentStreak } from '../../data/training'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import type { CoachPose } from '../../ui/Coach'
import { useIsBoardWide, useLanguage, useObserved } from '../../ui/observable'
import { TrainingFrame, type ProgressSegment, type TrainingBand } from '../../ui/training/TrainingFrame'
import { InfoCard } from '../shared/InfoCard'
import { CHALLENGE_LIMITS } from '../../core/puzzles/Challenge'
import { solverColor, solvingFen } from '../../core/puzzles/Puzzle'
import type { RushResult } from '../../core/puzzles/PuzzleRush'
import { ChunkyButton } from '../../ui/training/Chunky'
import { ShareText } from '../share/shareText'
import { RushResultView } from './RushParts'
import { glyphForTheme } from './PuzzlesScreen'
import { isPuzzleSessionSetup, PuzzleSessionModel, type PuzzleSessionSetup } from './PuzzleSessionModel'

export function PuzzleSessionScreen() {
  const location = useLocation()
  const setup = location.state as unknown
  if (!isPuzzleSessionSetup(setup) || setup.puzzles.length === 0) return <Navigate to="/puzzles" replace />
  return <PuzzleSession setup={setup} />
}

/** "+8", "−6" (a real minus sign). */
export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`
}

export function goalForTheme(theme: string): string {
  switch (theme) {
    case 'mateIn1': return t('Mate in one.')
    case 'mateIn2': return t('Mate in two.')
    case 'mateIn3': return t('Mate in three.')
    case 'fork': return t('Find the fork.')
    case 'pin': return t('Find the pin.')
    case 'skewer': return t('Find the skewer.')
    case 'hangingPiece': return t('Win the loose piece.')
    case 'capturingDefender': return t('Remove the defender.')
    case 'discoveredAttack': return t('Find the discovery.')
    case 'backRankMate': return t('Mate on the back rank.')
    case 'endgame': return t('Find the winning move.')
    default: return t('Find the best move.')
  }
}

/** "[Nf5+] was the fork.": a whole sentence per answer the theme names (no theme: the move). */
function answerLine(san: string, theme: string | undefined): string {
  switch (theme) {
    case 'mateIn1':
    case 'mateIn2':
    case 'mateIn3':
    case 'backRankMate':
      return t('[%@] was the mate.', san)
    case 'fork': return t('[%@] was the fork.', san)
    case 'pin': return t('[%@] was the pin.', san)
    case 'skewer': return t('[%@] was the skewer.', san)
    case 'discoveredAttack': return t('[%@] was the discovery.', san)
    default: return t('[%@] was the move.', san)
  }
}

function PuzzleSession({ setup }: { setup: PuzzleSessionSetup }) {
  useLanguage()
  const navigate = useNavigate()
  const model = useMemo(() => new PuzzleSessionModel(setup), [setup])
  useObserved(model)
  // Wide desktop: the streak for the left column's card, again after each solve.
  const wide = useIsBoardWide()
  const [streak, setStreak] = useState<number>()
  useEffect(() => {
    if (!wide) return
    let live = true
    void currentStreak().then((s) => live && setStreak(s.count))
    return () => {
      live = false
    }
  }, [wide, model.solvedCount])
  useEffect(() => {
    model.start()
    return () => model.dispose()
  }, [model])
  const close = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate('/puzzles', { replace: true })
  }
  // A practice set ends on its result (with Challenge a friend); everything else just closes.
  const setResult = setup.kind === 'practice' && setup.puzzles.length > 1
  useEffect(() => {
    if (model.finished && !setResult) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.finished])
  if (model.finished && setResult) return <SetResult model={model} onDone={close} />

  const solver = model.solver
  const segments: ProgressSegment[] = model.outcomes.map((o, i) => (o === true ? 'done' : o === false ? 'missed' : i === model.index ? 'current' : 'open'))

  const pose: CoachPose = (() => {
    switch (solver.status) {
      case 'solved':
      case 'replying':
        return 'pleased'
      case 'failed':
        return model.showingSolution ? 'thinking' : 'concerned'
      default:
        return solver.hintShown ? 'thinking' : 'neutral'
    }
  })()

  const task = (): string => {
    const white = model.orientation === 'w'
    if (model.isOwnMistake) {
      return white ? t('White to move. **Find the move you missed** in your game.') : t('Black to move. **Find the move you missed** in your game.')
    }
    const goal = model.theme ? goalForTheme(model.theme) : t('Find the best move.')
    const side = white ? t('White to move.') : t('Black to move.')
    return `${side} **${goal}**`
  }

  const lines: string[] = []
  const puzzle = model.puzzle
  if (puzzle.hasSetupMove && puzzle.moves[0]) {
    const san = Rules.apply(puzzle.moves[0], puzzle.fen)?.san
    if (san) lines.push(model.orientation === 'w' ? t('Black played [%@].', san) : t('White played [%@].', san))
  }
  lines.push(task())
  switch (solver.status) {
    case 'solving':
      if (solver.hintShown && solver.hintSquare) lines.push(t('Start with the piece on [%@].', solver.hintSquare))
      break
    case 'replying':
      lines.push(t('Good. Now finish it.'))
      break
    case 'solved':
      lines.push(PuzzleExplainer.line(puzzle) ?? t("**That's it.**"))
      break
    case 'failed': {
      const explained = solver.failedOnKeyMove ? PuzzleExplainer.line(puzzle) : undefined
      lines.push(model.showingSolution ? (explained ?? t('The arrow shows the move.')) : t('That lets the chance go. Look at what the last move left open.'))
      break
    }
    default:
      break
  }

  let band: TrainingBand | undefined
  const nextTitle = model.isLast ? t('Done') : t('Continue')
  if (solver.status === 'solved') {
    let title: string
    if (solver.solvedClean) title = model.ratingDelta !== undefined ? t('Solved first try · %@', signed(model.ratingDelta)) : t('Solved first try')
    else title = solver.hintUsed ? t('Solved with a hint') : t('Solved on a retry')
    band = { id: `solved-${puzzle.id}`, kind: 'success', title, primary: nextTitle, onPrimary: () => model.next() }
    if (!solver.solvedClean) band.detail = t('It comes back for review.')
  } else if (solver.status === 'failed') {
    const title = model.ratingDelta !== undefined ? t('Not quite · %@', signed(model.ratingDelta)) : t('Not quite')
    const san = solver.expectedSan
    const answer = san ? answerLine(san, solver.failedOnKeyMove ? model.theme : undefined) : ''
    band = {
      id: `failed-${puzzle.id}-${model.showingSolution}`,
      kind: 'failure',
      title,
      detail: model.showingSolution ? t('The arrow shows it. Play it on the board.') : answer,
      primary: t('Retry'),
      onPrimary: () => model.retry(),
      secondary: model.showingSolution ? (model.isLast ? t('Done') : t('Skip')) : t('Show solution'),
      onSecondary: () => (model.showingSolution ? model.next() : model.showSolution()),
    }
  }

  return (
    <TrainingFrame
      segments={segments}
      figure={model.isOwnMistake ? undefined : String(puzzle.rating)}
      figureLabel={t('Puzzle rating %lld', puzzle.rating)}
      info={
        wide && (
          <InfoCard
            art={{ icon: model.theme ? glyphForTheme(model.theme) : 'tab-puzzle', accent: true }}
            label={setup.title}
            title={model.isOwnMistake ? t('From your games') : model.theme ? PuzzleBank.title(model.theme) : t('Mixed')}
            rating={model.isOwnMistake ? undefined : t('Rated %@', String(puzzle.rating))}
            meta={streak === undefined ? undefined : streak > 0 ? t('%@ day streak', String(streak)) : t('No streak yet')}
            progress={setup.puzzles.length > 1 ? { done: model.index, total: setup.puzzles.length } : undefined}
            testId="puzzle-info"
          />
        )
      }
      pose={pose}
      lines={lines}
      band={band}
      onClose={close}
      hintEnabled={model.interactive && !solver.hintShown}
      onHint={() => model.hint()}
      bottomTitle={model.isOver ? t('Continue') : t('Check')}
      bottomEnabled={false}
      onBottom={() => {}}
      board={(side) => (
        <Board
          key={puzzle.id}
          tracker={model.tracker}
          fen={solver.fen}
          orientation={model.orientation}
          interactive={model.interactive}
          size={side}
          lastMove={model.lastMove}
          squareTint={model.squareTint}
          badges={model.badges}
          arrows={model.arrows}
          onMove={model.move}
        />
      )}
    />
  )
}

/** A finished practice set: solved first try out of the set, Share, and the same set for a friend. */
function SetResult({ model, onDone }: { model: PuzzleSessionModel; onDone: () => void }) {
  const puzzles = model.setup.puzzles
  const results: RushResult[] = puzzles.map((p, i) => ({ id: p.id, rating: p.rating, solved: model.outcomes[i] === true }))
  const score = results.filter((r) => r.solved).length
  const ids = puzzles.slice(0, CHALLENGE_LIMITS.ids).map((p) => p.id)
  const last = puzzles[puzzles.length - 1]
  return (
    <RushResultView
      label={model.setup.title}
      score={score}
      scoreLine={t('of %lld solved first try', puzzles.length)}
      results={results}
      share={() => ({ ...ShareText.set(score, puzzles.length, model.setup.title), fen: solvingFen(last) ?? last.fen, orientation: solverColor(last) })}
      challenge={{ mode: 'set', ids, score: results.slice(0, ids.length).filter((r) => r.solved).length }}
      primary={
        <ChunkyButton onClick={onDone} testId="set-done">
          {t('Done')}
        </ChunkyButton>
      }
      onBack={onDone}
    />
  )
}
