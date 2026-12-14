// Port of App/Features/Guess/GuessView.swift: "Guess the move" on the shared board scaffold. A card
// in place of the action bar picks the side, then reveals each guess; the bar while guessing:
// End · Skip · Flip. When every move is guessed, the score.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { PieceTracker } from '../../core/display/PieceTracker'
import { isProGame, type GameSnapshot } from '../../core/persistence/GameSnapshot'
import { shortName } from '../../pro/broadcast'
import { ProGuessAllowance } from '../../pro/daily'
import { withProPhotos } from '../../pro/openGame'
import { usePurchases } from '../../purchases/store'
import { CoachAvatar } from '../../ui/Coach'
import { useUpgrade } from '../../ui/ProGate'
import { ReviewModel } from '../review/ReviewModel'
import { GAME_ANALYSIS_CURRENT_VERSION, isFullAnalysis } from '../../core/analysis/GameAnalysis'
import { GuessScoring, type GuessResult } from '../../core/analysis/GuessScoring'
import type { MoveClass } from '../../core/analysis/MoveClass'
import { moveClassLabel } from '../../core/analysis/MoveClass'
import { Bot } from '../../core/play/Bots'
import type { Color } from '../../core/rules/Rules'
import { getGame } from '../../data/db'
import { loadPlayerContext, wordingFor } from '../../data/player'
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
import { finalFen } from '../../data/profileModel'
import { ShareButton } from '../share/ShareButton'
import { ShareText } from '../share/shareText'
import s from './Guess.module.css'

type Loading =
  | { kind: 'loading' }
  /** A pro game without analysis: the coach reads it first. */
  | { kind: 'reading'; snapshot: GameSnapshot; done: number; total: number }
  | { kind: 'locked' }
  | { kind: 'failed'; snapshot: GameSnapshot; retry: () => void }

export function GuessScreen() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const store = usePurchases()
  const isPro = useRef(store.isPro)
  isPro.current = store.isPro
  const [model, setModel] = useState<GuessModel>()
  const [loading, setLoading] = useState<Loading>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const sideParam = params.get('side')
  const presetSide: Color | undefined = sideParam === 'w' || sideParam === 'b' ? sideParam : undefined

  useEffect(() => {
    let live = true
    let m: GuessModel | undefined
    let reader: ReviewModel | undefined
    void (async () => {
      const [stored, player] = await Promise.all([id ? getGame(id) : undefined, loadPlayerContext()])
      if (!live) return
      let snapshot = stored && isProGame(stored) ? await withProPhotos(stored) : stored
      if (!live) return
      const valid = (a: GameSnapshot['analysis']) => a !== undefined && a.version === GAME_ANALYSIS_CURRENT_VERSION && isFullAnalysis(a)
      let analysis = valid(snapshot?.analysis) ? snapshot?.analysis : undefined
      const pro = snapshot && isProGame(snapshot) ? snapshot.pro : undefined
      if (!snapshot || (!analysis && !pro) || (pro && snapshot.moves.length === 0)) {
        navigate(`/review/${id}`, { replace: true })
        return
      }
      if (pro && !ProGuessAllowance.canGuess(snapshot.id, isPro.current)) {
        setLoading({ kind: 'locked' })
        return
      }
      if (!analysis) {
        // The coach reads the GM's game first (stored with it, as Review does).
        const r = new ReviewModel(snapshot, getEngine(), wordingFor(player.trainingRating), tierAvatar(player.tier))
        reader = r
        const first = snapshot
        const update = () => live && setLoading({ kind: 'reading', snapshot: first, done: r.analysedPositions, total: Math.max(r.totalPositions, first.moves.length + 1) })
        const unsubscribe = r.subscribe(update)
        update()
        await r.start()
        unsubscribe()
        if (!live) return
        if (!r.analysis) {
          setLoading({ kind: 'failed', snapshot: first, retry: () => setAttempt((n) => n + 1) })
          return
        }
        snapshot = r.snapshot
        analysis = r.analysis
      }
      if (!analysis) return
      const bot = Bot.all.find((b) => b.id === snapshot.botId)
      m = new GuessModel({
        snapshot,
        analysis,
        opponentName: bot?.name ?? snapshot.opponentName ?? t('Opponent'),
        userAvatar: tierAvatar(player.tier),
        opponentAvatar: bot ? `/assets/bots/${bot.id}.webp` : undefined,
        engine: getEngine(),
        names: pro ? { w: shortName(pro.white.name), b: shortName(pro.black.name) } : undefined,
        avatars: pro ? { w: pro.white.photo, b: pro.black.photo } : undefined,
        side: presetSide,
      })
      if (pro) void ProGuessAllowance.record(snapshot.id)
      setModel(m)
    })()
    return () => {
      live = false
      m?.cancel()
      reader?.cancel()
    }
  }, [id, navigate, presetSide, attempt])

  if (model) return <GuessView model={model} preset={presetSide !== undefined} onDone={() => navigate(-1)} />
  if (loading.kind === 'locked') return <GuessLocked />
  if (loading.kind === 'reading' || loading.kind === 'failed') return <GuessReading loading={loading} />
  return <div className={s.blank} />
}

/** Free players' second pro game of the day: one line and the upgrade. */
function GuessLocked() {
  const upgrade = useUpgrade('guessTheMove')
  return (
    <div className={s.scorePage} data-testid="guess-locked">
      <NavHeader title={t('Guess the move')} />
      <div className={s.score}>
        <div className={s.lockedCard}>
          <CoachAvatar pose="pleased" size={72} />
          <div className={s.lockedWords}>
            <p className={s.lockedText}>{t("You guessed today's pro game. Every game, any day, comes with Coach Pro.")}</p>
            <PrimaryButton title={t('Get Coach Pro')} onClick={upgrade} testId="guess-upgrade" />
          </div>
        </div>
      </div>
    </div>
  )
}

/** The coach reads the game before the guessing starts: the start position and a progress line. */
function GuessReading({ loading }: { loading: Extract<Loading, { kind: 'reading' } | { kind: 'failed' }> }) {
  const snapshot = loading.snapshot
  const pro = snapshot.pro
  const bar = (c: Color) => ({ name: pro ? shortName(c === 'w' ? pro.white.name : pro.black.name) : '', avatar: pro ? (c === 'w' ? pro.white.photo : pro.black.photo) : undefined, captured: [], materialLead: 0 })
  const side = snapshot.userColor
  const other: Color = side === 'w' ? 'b' : 'w'
  return (
    <GameBoardScaffold
      header={<NavHeader title={t('Guess the move')} subtitle={pro?.event} />}
      moves={[]}
      startFen={snapshot.startFen}
      currentPly={undefined}
      onSelectPly={() => {}}
      top={bar(other)}
      bottom={bar(side)}
      status={loading.kind === 'reading' ? t('Reading the game · %lld / %lld', loading.done, loading.total) : t('Analysis stopped')}
      statusAccessory={loading.kind === 'reading' ? { kind: 'progress', fraction: loading.done / Math.max(1, loading.total) } : { kind: 'action', title: t('Retry'), run: loading.retry }}
      board={(px) => <Board tracker={PieceTracker.fromFen(snapshot.startFen)} fen={snapshot.startFen} orientation={side} interactive={false} size={px} onMove={() => false} />}
      actions={<GameAction title={t('Flip')} icon="flip" onClick={() => {}} disabled />}
      card={
        <div className={s.card} data-testid="guess-reading">
          <div className={s.readingRow}>
            <CoachAvatar pose="neutral" size={44} />
            <span className={s.cardText}>{t('I read every move first. Then you guess.')}</span>
          </div>
        </div>
      }
    />
  )
}

function GuessView({ model, preset, onDone }: { model: GuessModel; preset: boolean; onDone: () => void }) {
  useObserved(model)
  const phase = model.phase
  const { done, total } = model.progress
  const isUser = model.guessingSelf
  const who = model.name(model.side)
  let subtitle: string
  if ((phase.kind === 'choosing' || phase.kind === 'finished') && model.isPro) subtitle = `${model.name('w')} – ${model.name('b')}`
  else if (phase.kind === 'choosing' || phase.kind === 'finished') subtitle = t('vs %@', model.opponentName)
  else if (isUser) subtitle = model.side === 'w' ? t('You as White · %lld / %lld', done, total) : t('You as Black · %lld / %lld', done, total)
  else
    subtitle =
      model.side === 'w' ? t('%@ as White · %lld / %lld', who, done, total) : t('%@ as Black · %lld / %lld', who, done, total)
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
  const played = model.playedMoves
  const other: Color = model.orientation === 'w' ? 'b' : 'w'
  return (
    <GameBoardScaffold
      header={header}
      moves={played}
      startFen={model.snapshot.startFen}
      currentPly={played.length > 0 ? played.length : undefined}
      onSelectPly={() => {}}
      top={model.bar(other)}
      bottom={model.bar(model.orientation)}
      info={
        <InfoCard
          art={{ src: (model.isPro ? model.avatars?.[model.side] : model.opponentAvatar) ?? tierAvatar(model.isPro ? 'king' : 'pawn') }}
          label={model.isPro ? model.snapshot.pro?.event : t('Guess the move')}
          title={model.isPro ? who : model.opponentName}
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
          <GuessIntroCard model={model} preset={preset} />
        ) : revealed ? (
          <GuessRevealCard
            key={revealed.ply}
            result={revealed}
            playedLabel={isUser ? t('You played') : t('%@ played', who)}
            isLast={model.guessPlies[model.guessPlies.length - 1] === revealed.ply}
            onNext={() => model.next()}
          />
        ) : undefined
      }
    />
  )
}

function GuessIntroCard({ model, preset }: { model: GuessModel; preset: boolean }) {
  const option = (color: Color) => {
    const selected = model.side === color
    const isUser = color === model.snapshot.userColor
    const count = model.plies(color).length
    const avatar = model.isPro ? model.avatars?.[color] : isUser ? model.userAvatar : model.opponentAvatar
    return (
      <button type="button" className={`${s.side} ${selected ? s.sideOn : ''}`} aria-pressed={selected} onClick={() => model.choose(color)} data-testid={`guess-side-${color}`}>
        <AvatarImage src={avatar ?? tierAvatar('pawn')} size={36} />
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
        <div className={s.cardTitle}>{model.isPro && preset ? t("Find %@'s move", model.name(model.side)) : t('Whose moves will you guess?')}</div>
        <div className={s.cardText}>{t('At each move, play what you would. Best move 3 points, close 2, near 1.')}</div>
      </div>
      {model.isPro && preset ? (
        <div className={s.sides}>{option(model.side)}</div>
      ) : (
        <div className={s.sides}>
          {option('w')}
          {option('b')}
        </div>
      )}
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
    const scored = model.guessingSelf
      ? t('Your moves in the game would have scored %lld.', model.gameTotal)
      : t("%@'s moves would have scored %lld.", model.name(model.side), model.gameTotal)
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
        <PrimaryButton title={model.isPro ? t('Done') : t('Back to review')} onClick={onDone} />
        {model.isPro && model.results.length > 0 && (
          <ShareButton
            filename="chessc-guess.png"
            testId="guess-share"
            spec={() => ({
              ...ShareText.guess(model.results.filter((r) => r.guessUci === r.playedUci).length, model.results.length, model.name(model.side)),
              fen: finalFen(model.snapshot),
              orientation: model.side,
            })}
          />
        )}
        <SecondaryButton title={t('Try again')} onClick={onAgain} />
      </div>
    </>
  )
}
