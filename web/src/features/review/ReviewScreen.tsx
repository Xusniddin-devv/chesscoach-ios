// Port of App/Features/Review/ReviewView.swift: a saved game on the shared board scaffold: the
// classified move strip, both players' accuracy in the header, the selected move's class on the
// board, the eval bar, and the coach's comment above the action bar. Action bar: move list (back
// to the game inside a branch) · Guess · Best · ‹ › · flip. Moves played on the board try a line.
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ProGuessAllowance } from '../../pro/daily'
import { refreshProGame } from '../../pro/openGame'
import { useUpgrade } from '../../ui/ProGate'
import type { Verdict } from '../../core/analysis/Classifier'
import { isFreeplay } from '../../core/persistence/GameSnapshot'
import { firstBigMistake } from '../../core/repertoire/Repertoire'
import { getGame } from '../../data/db'
import { loadPlayerContext, outcomeOf, useIsPro, wordingFor } from '../../data/player'
import { getEngine } from '../../engine/StockfishEngine'
import { getLanguage, t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { EvalBar, EVAL_BAR_WIDTH } from '../../ui/board/EvalBar'
import { CoachAvatar, CoachText, marked, poseFor } from '../../ui/Coach'
import { ClassPill, tierAvatar } from '../../ui/components'
import { integer, oneDecimal } from '../../ui/format'
import { NavHeader } from '../../ui/NavHeader'
import { useIsBoardWide, useObserved } from '../../ui/observable'
import { playSound, soundForSan } from '../../ui/sound'
import { GameAction, type StatusAccessory } from '../shared/GameParts'
import { GameBoardScaffold } from '../shared/GameBoardScaffold'
import { InfoCard, type InfoRow } from '../shared/InfoCard'
import { ReviewModel } from './ReviewModel'
import { ReviewMoveList } from './ReviewMoveList'
import { MastersLine, MastersSheet, useMastersAt } from './MastersCard'
import { finalFen } from '../../data/profileModel'
import { ShareButton } from '../share/ShareButton'
import { ShareText } from '../share/shareText'
import s from './Review.module.css'

/** How often a live pro game asks the broadcast for new moves. */
const LIVE_REFRESH_MS = 30_000

export function ReviewScreen() {
  const { id } = useParams()
  // `?at=N`: open on ply N (a master game from the masters sheet opens at the position).
  const [params] = useSearchParams()
  const at = Number(params.get('at') ?? '')
  const [model, setModel] = useState<ReviewModel>()
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let live = true
    let m: ReviewModel | undefined
    void (async () => {
      const [snapshot, player] = await Promise.all([id ? getGame(id) : undefined, loadPlayerContext()])
      if (!live) return
      if (!snapshot) {
        setMissing(true)
        return
      }
      const wording = wordingFor(player.trainingRating)
      const avatar = tierAvatar(player.tier)
      m = new ReviewModel(snapshot, getEngine(), wording, avatar)
      if (Number.isInteger(at) && at > 0 && at <= snapshot.moves.length) m.select(at)
      setModel(m)
      // A live pro game is read by the coach once it ends; until then it follows the broadcast.
      if (!m.isLive) void m.start()
      while (live && m.isLive) {
        await new Promise((r) => setTimeout(r, LIVE_REFRESH_MS))
        if (!live) return
        const next = await refreshProGame(m.snapshot)
        if (!live || !next) continue
        const old: ReviewModel = m
        const atEnd = old.selectedPly >= old.snapshot.moves.length && !old.isInBranch
        m = new ReviewModel(next, getEngine(), wording, avatar)
        m.orientation = old.orientation
        m.select(atEnd ? next.moves.length : old.selectedPly)
        old.cancel()
        setModel(m)
        if (!m.isLive) void m.start()
      }
    })()
    return () => {
      live = false
      m?.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` only matters when the game opens
  }, [id])

  if (missing)
    return (
      <div className={s.missing}>
        <NavHeader title={t('Review')} />
        <p>{t("This game can't be read.")}</p>
      </div>
    )
  if (!model) return <div className={s.blank} />
  return <ReviewView model={model} />
}

function ReviewView({ model }: { model: ReviewModel }) {
  useObserved(model)
  const navigate = useNavigate()
  const full = useIsPro()
  const upgradeGuess = useUpgrade('guessTheMove')
  const [showingMoves, setShowingMoves] = useState(false)
  const [showingMasters, setShowingMasters] = useState(false)
  const snapshot = model.snapshot

  // Keyboard: ← → step through the moves, Home / End jump to the start and the last move.
  // Ignored while typing or while a sheet is open, and with a modifier held (browser shortcuts).
  const sheetOpen = showingMoves || showingMasters
  useEffect(() => {
    if (sheetOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      const steps: Record<string, () => void> = {
        ArrowLeft: () => model.step(-1),
        ArrowRight: () => model.step(1),
        Home: () => model.select(0),
        End: () => model.select(model.currentLine.length),
      }
      const run = steps[e.key]
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [model, sheetOpen])
  const user = snapshot.userColor
  const other = user === 'w' ? 'b' : 'w'

  // A move's sound when stepping forward through the game.
  const [lastPly, setLastPly] = useState(model.selectedPly)
  if (lastPly !== model.selectedPly) {
    if (model.selectedPly === lastPly + 1) {
      const san = model.stripItems[model.selectedPly - 1]?.san
      if (san) playSound(soundForSan(san))
    }
    setLastPly(model.selectedPly)
  }

  const mine = model.accuracy(user)
  const theirs = model.accuracy(other)
  const pro = model.isPro ? snapshot.pro : undefined
  const subtitle = pro
    ? model.analysis
      ? `${model.nameOf('w')} ${oneDecimal(model.accuracy('w') ?? 0)} · ${model.nameOf('b')} ${oneDecimal(model.accuracy('b') ?? 0)}`
      : model.isLive
        ? t('Live · %@', pro.round ?? pro.event)
        : pro.event
    : mine !== undefined && theirs !== undefined
      ? t('You %@ · %@ %@', oneDecimal(mine), model.botName, oneDecimal(theirs))
      : (model.openingName ?? snapshot.date.toLocaleDateString(getLanguage(), { dateStyle: 'medium' }))

  // Wide desktop: the left column's card carries the result, accuracy and opening.
  const wide = useIsBoardWide()
  const outcome = outcomeOf(snapshot)
  const date = snapshot.date.toLocaleDateString(getLanguage(), { dateStyle: 'medium' })
  const resultWord = outcome === 'win' ? t('Won') : outcome === 'loss' ? t('Lost') : outcome === 'draw' ? t('Drawn') : t('Unfinished')
  const infoRows: InfoRow[] = model.openingName ? [{ label: t('Opening'), value: model.openingName }] : []
  const accuracyRows: InfoRow[] = []
  if (pro) {
    for (const c of ['w', 'b'] as const) {
      const a = model.accuracy(c)
      if (a !== undefined) accuracyRows.push({ label: model.nameOf(c), value: oneDecimal(a) })
    }
  } else {
    if (mine !== undefined) accuracyRows.push({ label: t('You'), value: oneDecimal(mine) })
    if (theirs !== undefined) accuracyRows.push({ label: model.botName, value: oneDecimal(theirs) })
  }
  const opponent = model.opponentBar
  const proResult = snapshot.result === '1/2-1/2' ? '½-½' : snapshot.result === '*' ? t('Live') : snapshot.result
  const openGuess = () => {
    if (model.isPro && !ProGuessAllowance.canGuess(snapshot.id, full)) return upgradeGuess()
    navigate(`/review/${snapshot.id}/guess`)
  }

  let accessory: StatusAccessory | undefined
  const liveWaiting = model.isLive && !model.analysis && !model.isAnalysing
  if (model.analysisProgress !== undefined) accessory = { kind: 'progress', fraction: model.analysisProgress }
  else if (model.analysisFailed) accessory = { kind: 'action', title: t('Retry'), run: () => void model.start() }
  else if (model.isInBranch && model.grader.hasError) accessory = { kind: 'action', title: t('Retry'), run: () => model.grader.retry() }

  const verdict = model.selectedVerdict
  const text = model.explanation

  // The player's first big mistake in their own game, against what masters played there.
  const mistake = model.analysis && !model.isPro && !isFreeplay(snapshot) ? firstBigMistake({ ...snapshot, analysis: model.analysis }) : undefined
  const masters = useMastersAt(mistake?.facts.fenBefore)
  const atMistake = mistake !== undefined && !model.isInBranch && model.selectedPly === mistake.ply
  const gm = atMistake && masters && mistake ? <MastersLine position={masters} verdict={mistake} onOpen={() => setShowingMasters(true)} /> : undefined
  const marks = full ? model.marks : {}
  const strip = full ? model.stripItems : model.stripItems.map((i) => ({ ...i, moveClass: undefined }))

  return (
    <>
      <GameBoardScaffold
        header={
          <NavHeader
            title={wide ? t('Review') : pro ? `${model.nameOf('w')} – ${model.nameOf('b')}` : t('vs %@', model.botName)}
            subtitle={wide ? undefined : subtitle}
            trailing={
              !pro && mine !== undefined ? (
                <ShareButton
                  variant="round"
                  filename="chessc-review.png"
                  testId="review-share"
                  spec={() => ({ ...ShareText.review(mine, model.botName), fen: finalFen(snapshot), orientation: user })}
                />
              ) : undefined
            }
          />
        }
        info={
          pro ? (
            <InfoCard
              art={{ src: opponent.avatar ?? tierAvatar('king') }}
              label={pro.event}
              title={`${model.nameOf('w')} – ${model.nameOf('b')}`}
              meta={`${proResult} · ${pro.round ? `${pro.round} · ` : ''}${date}`}
              rows={infoRows}
              group={{ title: t('Accuracy'), rows: accuracyRows }}
              testId="game-info"
            />
          ) : (
          <InfoCard
            art={{ src: opponent.avatar ?? tierAvatar('pawn') }}
            title={model.botName}
            rating={opponent.elo !== undefined ? integer(opponent.elo) : undefined}
            blurb={model.bot?.blurb}
            meta={`${resultWord} · ${date}`}
            rows={infoRows}
            group={{ title: t('Accuracy'), rows: accuracyRows }}
            testId="game-info"
          />
          )
        }
        moves={strip}
        startFen={snapshot.startFen}
        currentPly={model.selectedPly > 0 ? model.selectedPly : undefined}
        onSelectPly={(ply) => model.select(ply ?? 0)}
        top={model.opponentBar}
        bottom={model.userBar}
        status={liveWaiting && model.selectedPly === snapshot.moves.length ? t('Live · the coach reads the game when it ends') : model.statusText}
        statusAccessory={accessory}
        cardPlacement="aboveBar"
        board={(side) => (
          <div className={s.boardWrap} style={{ width: side, height: side }}>
            {model.analysis && <EvalBar whiteCp={model.whiteCp} orientation={model.orientation} height={side} style={{ left: -(EVAL_BAR_WIDTH + 1), top: 0 }} />}
            <Board
              tracker={model.displayedTracker}
              fen={model.displayedFen}
              orientation={model.orientation}
              interactive={model.interactive}
              size={side}
              lastMove={model.displayedLastMove}
              squareTint={marks}
              badges={marks}
              arrows={full ? model.arrows : []}
              onMove={(uci) => (full ? model.playBranchMove(uci) : false)}
            />
          </div>
        )}
        actions={
          <>
            {model.isInBranch ? (
              <GameAction title={t('Game')} icon="return" onClick={() => model.exitBranch()} testId="action-game" />
            ) : (
              <GameAction title={t('Moves')} icon="moves" onClick={() => setShowingMoves(true)} disabled={snapshot.moves.length === 0} testId="action-moves" />
            )}
            <GameAction
              title={t('Guess')}
              icon="guess"
              onClick={openGuess}
              disabled={!model.analysis || snapshot.moves.length === 0}
              testId="action-guess"
            />
            <GameAction
              title={t('Best')}
              icon="hint"
              isOn={full && model.showsBest && model.canShowBest}
              onClick={() => model.toggleBest()}
              disabled={!model.canShowBest}
              testId="action-best"
            />
            <GameAction title={t('Back')} icon="back" onClick={() => model.step(-1)} disabled={!model.canStepBack} testId="action-back" />
            <GameAction title={t('Forward')} icon="forward" onClick={() => model.step(1)} disabled={!model.canStepForward} testId="action-forward" />
            <GameAction title={t('Flip')} icon="flip" onClick={() => model.flip()} testId="action-flip" />
          </>
        }
        card={verdict && text ? full ? <ExplanationCard key={verdict.ply} verdict={verdict} text={text} footer={gm} /> : <LockedReviewCard footer={gm} /> : undefined}
      />
      {showingMasters && masters && mistake && (
        <MastersSheet position={masters} verdict={mistake} fen={mistake.facts.fenBefore} side={user} onClose={() => setShowingMasters(false)} />
      )}
      {showingMoves && (
        <ReviewMoveList
          model={model}
          onClose={() => setShowingMoves(false)}
          onSelect={(ply) => {
            model.exitBranch()
            model.select(ply)
            setShowingMoves(false)
          }}
        />
      )}
    </>
  )
}

/** The selected move's class pill and the coach's comment. Opaque `surface` with a hairline. */
function ExplanationCard({ verdict, text, footer }: { verdict: Verdict; text: string; footer?: ReactNode }) {
  return (
    <div className={s.card} data-testid="explanation-card">
      <CoachAvatar pose={poseFor(verdict.classification)} size={44} className={s.cardAvatar} />
      <div className={s.cardWords}>
        <ClassPill moveClass={verdict.classification} />
        <CoachText text={marked(text, verdict.san)} />
      </div>
      {footer}
    </div>
  )
}

/** Free users' card: the grades, comments, best moves and tried lines are Pro. */
function LockedReviewCard({ footer }: { footer?: ReactNode }) {
  const upgrade = useUpgrade('fullReview')
  return (
    <div className={s.card}>
      <CoachAvatar pose="neutral" size={44} className={s.cardAvatar} />
      <div className={s.cardWords}>
        <span className={s.lockedText}>{t('I graded every move of this game. Seeing the grades, the better moves and why is part of Pro.')}</span>
        <button type="button" className={s.upgrade} onClick={upgrade} data-testid="unlock-review">
          {t('Unlock full review')}
        </button>
      </div>
      {footer}
    </div>
  )
}
