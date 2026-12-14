// Port of App/Features/Guess/GuessView.swift: "Guess the move" on the shared board scaffold. A card
// in place of the action bar picks the side, then reveals each guess; the bar while guessing:
// End · Skip · Flip. When every move is guessed, the score.
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { GAME_ANALYSIS_CURRENT_VERSION, isFullAnalysis } from '../../core/analysis/GameAnalysis'
import { GuessScoring, type GuessResult } from '../../core/analysis/GuessScoring'
import type { MoveClass } from '../../core/analysis/MoveClass'
import { moveClassLabel } from '../../core/analysis/MoveClass'
import { Bot } from '../../core/play/Bots'
import type { Color } from '../../core/rules/Rules'
import { getGame } from '../../data/db'
import { loadPlayerContext } from '../../data/player'
import { getEngine } from '../../engine/StockfishEngine'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { AvatarImage, MoveBadge, PrimaryButton, SecondaryButton, tierAvatar } from '../../ui/components'
import { NavHeader } from '../../ui/NavHeader'
import { useObserved } from '../../ui/observable'
import { GameAction } from '../shared/GameParts'
import { GameBoardScaffold } from '../shared/GameBoardScaffold'
import { InfoCard } from '../shared/InfoCard'
import { GuessModel } from './GuessModel'
import s from './Guess.module.css'

export function GuessScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [model, setModel] = useState<GuessModel>()

  useEffect(() => {
    let live = true
    let m: GuessModel | undefined
    void (async () => {
      const [snapshot, player] = await Promise.all([id ? getGame(id) : undefined, loadPlayerContext()])
      if (!live) return
      const analysis = snapshot?.analysis
      if (!snapshot || !analysis || analysis.version !== GAME_ANALYSIS_CURRENT_VERSION || !isFullAnalysis(analysis)) {
        navigate(`/review/${id}`, { replace: true })
        return
      }
      const bot = Bot.all.find((b) => b.id === snapshot.botId)
      m = new GuessModel({
        snapshot,
        analysis,
        opponentName: bot?.name ?? snapshot.opponentName ?? t('Opponent'),
        userAvatar: tierAvatar(player.tier),
        opponentAvatar: bot ? `/assets/bots/${bot.id}.webp` : undefined,
        engine: getEngine(),
      })
      setModel(m)
    })()
    return () => {
      live = false
      m?.cancel()
    }
  }, [id, navigate])

  if (!model) return <div className={s.blank} />
  return <GuessView model={model} onDone={() => navigate(-1)} />
}

function GuessView({ model, onDone }: { model: GuessModel; onDone: () => void }) {
  useObserved(model)
  const phase = model.phase
  const { done, total } = model.progress
  const isUser = model.side === model.snapshot.userColor
  let subtitle: string
  if (phase.kind === 'choosing' || phase.kind === 'finished') subtitle = t('vs %@', model.opponentName)
  else if (isUser) subtitle = model.side === 'w' ? t('You as White · %lld / %lld', done, total) : t('You as Black · %lld / %lld', done, total)
  else
    subtitle =
      model.side === 'w' ? t('%@ as White · %lld / %lld', model.opponentName, done, total) : t('%@ as Black · %lld / %lld', model.opponentName, done, total)
  const header = <NavHeader title={t('Guess the move')} subtitle={subtitle} onBack={onDone} />

  if (phase.kind === 'finished') {
    return (
      <div className={s.scorePage}>
        {header}
        <GuessScore model={model} onAgain={() => model.restart()} onDone={onDone} />
      </div>
    )
  }

  const revealed = model.revealed
  const other: Color = model.orientation === 'w' ? 'b' : 'w'
  return (
    <GameBoardScaffold
      header={header}
      moves={[]}
      startFen={model.snapshot.startFen}
      currentPly={undefined}
      onSelectPly={() => {}}
      top={model.bar(other)}
      bottom={model.bar(model.orientation)}
      info={
        <InfoCard
          art={{ src: model.opponentAvatar ?? tierAvatar('pawn') }}
          label={t('Guess the move')}
          title={model.opponentName}
          meta={model.snapshot.openingName}
          progress={{ done, total }}
          rows={[{ label: t('Your score'), value: `${model.total.points} / ${model.total.max}` }]}
          testId="guess-info"
        />
      }
      status={model.statusText}
      statusAccessory={phase.kind === 'failed' ? { kind: 'action', title: t('Retry'), run: () => model.retry() } : undefined}
      board={(side) => (
        <Board
          tracker={model.displayedTracker}
          fen={model.displayedFen}
          orientation={model.orientation}
          interactive={model.interactive}
          size={side}
          lastMove={model.lastMove}
          badges={model.badges}
          arrows={model.arrows}
          onMove={(uci) => model.guess(uci)}
        />
      )}
      actions={
        <>
          <GameAction title={t('End')} icon="close" onClick={() => model.finish()} disabled={model.results.length === 0} testId="guess-end" />
          <GameAction title={t('Skip')} icon="forward" onClick={() => model.skip()} disabled={phase.kind !== 'guessing' && phase.kind !== 'failed'} testId="guess-skip" />
          <GameAction title={t('Flip')} icon="flip" onClick={() => model.flip()} />
        </>
      }
      card={
        phase.kind === 'choosing' ? (
          <GuessIntroCard model={model} />
        ) : revealed ? (
          <GuessRevealCard
            key={revealed.ply}
            result={revealed}
            playedLabel={isUser ? t('You played') : t('%@ played', model.opponentName)}
            isLast={model.guessPlies[model.guessPlies.length - 1] === revealed.ply}
            onNext={() => model.next()}
          />
        ) : undefined
      }
    />
  )
}

function GuessIntroCard({ model }: { model: GuessModel }) {
  const option = (color: Color) => {
    const selected = model.side === color
    const isUser = color === model.snapshot.userColor
    const count = model.plies(color).length
    return (
      <button type="button" className={`${s.side} ${selected ? s.sideOn : ''}`} aria-pressed={selected} onClick={() => model.choose(color)} data-testid={`guess-side-${color}`}>
        <AvatarImage src={(isUser ? model.userAvatar : model.opponentAvatar) ?? tierAvatar('pawn')} size={36} />
        <span className={s.sideText}>
          <span className={s.sideName}>{model.name(color)}</span>
          <span className={s.sideDetail}>{color === 'w' ? t('White · %lld moves', count) : t('Black · %lld moves', count)}</span>
        </span>
      </button>
    )
  }
  return (
    <div className={s.card} data-testid="guess-intro">
      <div>
        <div className={s.cardTitle}>{t('Whose moves will you guess?')}</div>
        <div className={s.cardText}>{t('At each move, play what you would. Best move 3 points, close 2, near 1.')}</div>
      </div>
      <div className={s.sides}>
        {option('w')}
        {option('b')}
      </div>
      <PrimaryButton title={t('Start')} onClick={() => model.start()} testId="guess-start" />
    </div>
  )
}

function GuessRevealCard({ result, playedLabel, isLast, onNext }: { result: GuessResult; playedLabel: string; isLast: boolean; onNext: () => void }) {
  const row = (label: string, san: string, c: MoveClass) => (
    <div className={s.revealRow}>
      <MoveBadge moveClass={c} />
      <span className={s.revealSan}>{san}</span>
      <span className={s.revealLabel}>{label}</span>
    </div>
  )
  const max = result.points === GuessScoring.maxPoints
  return (
    <div className={s.card} data-testid="guess-reveal">
      <div className={s.revealTop}>
        <div className={s.revealRows}>
          {row(t('Your move'), result.guessSan, result.guessClass)}
          {row(playedLabel, result.playedSan, result.playedClass)}
          {row(t('Best'), result.bestSan, 'best')}
        </div>
        <div className={s.points}>
          <span style={{ color: max ? 'var(--color-accent)' : undefined }}>+{result.points}</span>
          <small>{result.points === 1 ? t('point') : t('points')}</small>
        </div>
      </div>
      <PrimaryButton title={isLast ? t('See your score') : t('Next move')} onClick={onNext} testId="guess-next" />
    </div>
  )
}

function GuessScore({ model, onAgain, onDone }: { model: GuessModel; onAgain: () => void; onDone: () => void }) {
  const total = model.total
  let summary: string
  if (model.results.length === 0) summary = t('No moves guessed.')
  else {
    const best = model.bestCount
    const found = best === 0 ? t("You didn't find the best move this time.") : best === 1 ? t('You found the best move once.') : t('You found the best move %lld times.', best)
    const scored =
      model.side === model.snapshot.userColor
        ? t('Your moves in the game would have scored %lld.', model.gameTotal)
        : t("%@'s moves would have scored %lld.", model.opponentName, model.gameTotal)
    summary = `${found} ${scored}`
  }
  return (
    <>
      <div className={s.score} data-testid="guess-score">
        <div className={s.scoreLabel}>{t('Your score')}</div>
        <div className={s.scoreLine}>
          <span className={s.scoreBig}>{total.points}</span>
          <span className={s.scoreOf}>{t('of %lld', total.max)}</span>
        </div>
        <p className={s.scoreSummary}>{summary}</p>
        {model.results.length > 0 && (
          <>
            <h2 className={s.scoreTitle}>{t('Move by move')}</h2>
            <div className={s.chips}>
              {model.results.map((r) => (
                <span key={r.ply} className={s.chip} aria-label={`${Math.floor((r.ply + 1) / 2)}, ${r.guessSan}, ${moveClassLabel(r.guessClass)}, ${r.points}`}>
                  <MoveBadge moveClass={r.guessClass} scale={0.85} />
                  <span className={s.chipSan}>{r.guessSan}</span>
                  <span className={s.chipPoints} style={{ color: r.points === GuessScoring.maxPoints ? 'var(--color-accent)' : undefined }}>
                    {r.points}
                  </span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      <div className={s.scoreButtons}>
        <PrimaryButton title={t('Back to review')} onClick={onDone} />
        <SecondaryButton title={t('Try again')} onClick={onAgain} />
      </div>
    </>
  )
}
