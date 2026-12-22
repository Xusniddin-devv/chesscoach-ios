// Port of App/Features/Play/PlayView.swift: a game against a bot on the shared board scaffold:
// move strip, opponent bar, board with eval bar (Training), user bar and a status line, and the
// flat action bar (resign · hint · back · forward · flip). A Training interrupt slides the coach
// card up in place of the action bar. ‹ › and the strip show earlier positions read-only.
import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Bot } from '../../core/play/Bots'
import { botAvatar, tierAvatar } from '../../ui/components'
import { integer } from '../../ui/format'
import { getEngine } from '../../engine/StockfishEngine'
import { loadPlayerContext, wordingFor, type PlayerContext } from '../../data/player'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { EvalBar, EVAL_BAR_WIDTH } from '../../ui/board/EvalBar'
import { vibrate } from '../../ui/haptics'
import { useObserved } from '../../ui/observable'
import { DangerButton } from './DangerButton'
import { SecondaryButton } from '../../ui/components'
import { Sheet } from '../../ui/Sheet'
import { playSound, soundForSan } from '../../ui/sound'
import { GameAction } from '../shared/GameParts'
import { GameBoardScaffold } from '../shared/GameBoardScaffold'
import { InfoCard } from '../shared/InfoCard'
import { CoachCard } from './CoachCard'
import { GameOverSheet } from './GameOverSheet'
import { PlayModel } from './PlayModel'
import { isPlaySetup, resolveColor, type PlaySetup } from './PlaySetup'
import s from './PlayScreen.module.css'

export function PlayScreen() {
  const { state } = useLocation()
  if (!isPlaySetup(state)) return <Navigate to="/play" replace />
  return <PlayLoader setup={state} />
}

function PlayLoader({ setup }: { setup: PlaySetup }) {
  const [player, setPlayer] = useState<PlayerContext>()
  const [game, setGame] = useState(0)
  const [current, setCurrent] = useState<{ model: PlayModel; game: number }>()

  useEffect(() => {
    void loadPlayerContext().then(setPlayer)
  }, [])

  useEffect(() => {
    if (!player) return
    const bot = Bot.all.find((b) => b.id === setup.botId)!
    const m = new PlayModel({
      bot,
      userColor: resolveColor(setup.color),
      mode: setup.mode,
      engine: getEngine(),
      playerRating: player.trainingRating,
      userAvatar: tierAvatar(player.tier),
    })
    setCurrent({ model: m, game })
    // Deferred, so StrictMode's mount / unmount / mount never starts a throwaway game's bot.
    const timer = setTimeout(() => m.start(), 0)
    return () => {
      clearTimeout(timer)
      m.dispose()
    }
  }, [player, setup, game])

  if (!player || !current || current.game !== game) return <div className={s.blank} />
  return <PlayView key={game} model={current.model} player={player} onRematch={() => setGame((g) => g + 1)} />
}

function PlayView({ model, player, onRematch }: { model: PlayModel; player: PlayerContext; onRematch: () => void }) {
  useObserved(model)
  const navigate = useNavigate()
  const session = model.session
  const wording = wordingFor(player.trainingRating)
  const [confirmingResign, setConfirmingResign] = useState(false)
  const [showingResult, setShowingResult] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [openingReview, setOpeningReview] = useState(false)

  // Sounds and haptics: a move's sound, a warning on an interrupt, the result.
  const playedCount = useRef(session.sans.length)
  useEffect(() => {
    const count = session.sans.length
    if (count > playedCount.current) playSound(soundForSan(session.sans[count - 1]))
    playedCount.current = count
  })
  const interruption = model.interruption
  useEffect(() => {
    if (interruption) vibrate('warning')
  }, [interruption])

  const isOver = model.isOver
  useEffect(() => {
    if (!isOver) return
    model.returnToLive()
    const outcome = model.outcome
    if (outcome === 'won') {
      playSound('win')
      vibrate('success')
    } else if (outcome === 'lost') {
      playSound('lose')
      vibrate('error')
    }
    const timer = setTimeout(() => {
      setShowingResult(true)
      void model.analyzeFinishedGame(getEngine())
    }, 600) // let the last move land first
    return () => clearTimeout(timer)
  }, [isOver, model])

  const leave = () => {
    void model.discardIfEmpty()
    navigate(-1)
  }

  const saveThen = async (next: () => void) => {
    try {
      await model.save()
      setSaveFailed(false)
      next()
    } catch {
      setSaveFailed(true)
    }
  }

  const done = () => {
    model.cancelSummaryAnalysis()
    void saveThen(() => {
      setShowingResult(false)
      navigate(-1)
    })
  }
  const rematch = () => {
    model.cancelSummaryAnalysis()
    void saveThen(() => {
      setShowingResult(false)
      onRematch()
    })
  }
  const newBot = () => {
    model.cancelSummaryAnalysis()
    void saveThen(() => {
      setShowingResult(false)
      navigate('/play', { replace: true })
    })
  }
  const openReview = async () => {
    setOpeningReview(true)
    await model.waitForSummary()
    await saveThen(() => {
      setShowingResult(false)
      if (model.savedGameId) navigate(`/review/${model.savedGameId}`, { replace: true })
    })
    setOpeningReview(false)
  }

  const shown = model.displayedPly
  const engineStopped = session.hasEngineError && !isOver
  const accessory =
    model.viewedPly !== undefined
      ? ({ kind: 'backToLive', hasNewMoves: model.hasNewMovesWhileViewing } as const)
      : engineStopped
        ? ({ kind: 'action', title: t('Retry'), run: () => session.retry() } as const)
        : undefined
  const marks = model.marks

  return (
    <>
      <GameBoardScaffold
        moves={model.stripItems}
        startFen={session.startFen}
        currentPly={shown > 0 ? shown : undefined}
        onSelectPly={(ply) => model.select(ply)}
        top={model.opponentBar}
        bottom={model.userBar}
        info={
          <InfoCard
            art={{ src: botAvatar(session.bot) }}
            title={session.bot.name}
            rating={integer(session.bot.elo)}
            blurb={session.bot.blurb}
            meta={`${session.mode === 'training' ? t('Training') : t('Silent')} · ${session.userColor === 'w' ? t('White') : t('Black')}`}
            testId="bot-info"
          />
        }
        status={engineStopped ? t('The engine stopped.') : model.statusText}
        statusAccessory={accessory}
        board={(side) => (
          <div className={s.boardWrap} style={{ width: side, height: side }}>
            {session.mode === 'training' && (
              <EvalBar whiteCp={model.whiteCp} orientation={model.orientation} height={side} style={{ left: -(EVAL_BAR_WIDTH + 1), top: 0 }} />
            )}
            <Board
              tracker={model.displayedTracker}
              fen={model.displayedFen}
              orientation={model.orientation}
              interactive={model.interactive}
              size={side}
              lastMove={model.displayedLastMove}
              squareTint={marks}
              badges={marks}
              arrows={model.arrows}
              onMove={(uci) => model.move(uci)}
            />
          </div>
        )}
        actions={
          <>
            {model.hasUserMoves && !isOver ? (
              <GameAction title={t('Resign')} icon="resign" onClick={() => setConfirmingResign(true)} testId="action-resign" />
            ) : (
              <GameAction title={t('Close')} icon="close" onClick={leave} testId="action-close" />
            )}
            {session.mode === 'training' && (
              <GameAction title={t('Hint')} icon="hint" onClick={() => void model.hint()} disabled={!model.interactive || model.isHinting} testId="action-hint" />
            )}
            <GameAction title={t('Back')} icon="back" onClick={() => model.step(-1)} disabled={!model.canStepBack} testId="action-back" />
            <GameAction title={t('Forward')} icon="forward" onClick={() => model.step(1)} disabled={!model.canStepForward} testId="action-forward" />
            <GameAction title={t('Flip')} icon="flip" onClick={() => model.flip()} testId="action-flip" />
          </>
        }
        card={
          interruption ? (
            <CoachCard
              verdict={interruption}
              wording={wording}
              onTakeBack={() => session.takeBack()}
              onShowBest={() => session.showBest()}
              onContinue={() => session.continueAfterInterrupt()}
            />
          ) : undefined
        }
      />
      {confirmingResign && (
        <Sheet onClose={() => setConfirmingResign(false)} label={t('Resign this game?')} testId="resign-confirm">
          <div className={s.confirm}>
            <p>{t('Resign this game?')}</p>
            <DangerButton
              title={t('Resign')}
              testId="confirm-resign"
              onClick={() => {
                setConfirmingResign(false)
                session.resign()
              }}
            />
            <SecondaryButton title={t('Cancel')} onClick={() => setConfirmingResign(false)} />
          </div>
        </Sheet>
      )}
      {showingResult && (
        <GameOverSheet
          model={model}
          tier={player.tier}
          wording={wording}
          saveFailed={saveFailed}
          isOpeningReview={openingReview}
          onReview={() => void openReview()}
          onRematch={rematch}
          onNewBot={newBot}
          onClose={done}
          onCloseWithoutSaving={() => {
            setShowingResult(false)
            navigate(-1)
          }}
        />
      )}
    </>
  )
}
