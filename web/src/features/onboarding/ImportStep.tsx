// Port of ImportStep.swift: the live import, about ten seconds once the games are in. A chunky
// bar counts the games read; the coach reacts to each one; one big board replays the real key
// moment of the game he just read (the mistake drawn as an arrow, then played); a row of 20
// result tokens fills in (accuracy only when it is real). Once a few games are read the coach
// asks one quick question with reply chips, and when enough is known he hands over while the
// rest is read in the background. Desktop: the board stands big beside the rest.
import { useEffect, useState } from 'react'
import type { Verdict } from '../../core/analysis/Classifier'
import { moveClassLabel } from '../../core/analysis/MoveClass'
import { importPlatformTitle } from '../../core/import/ImportTypes'
import { ALL_PLAY_FREQUENCIES, playFrequencyTitle } from '../../core/onboarding/TrainingPlan'
import { START_FEN } from '../../core/rules/Rules'
import { roundHalfAway } from '../../core/util'
import { getLanguage, t } from '../../i18n'
import { CoachAvatar, CoachBubble } from '../../ui/Coach'
import { MiniBoard, moveClassColor } from '../../ui/components'
import { useIsDesktop, useObserved } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import { OnboardingModel, type Slot } from './OnboardingModel'
import { BarButton, ChatBubble, MoveArrow, MoveMarkExtras, QuickReply, useMeasured } from './OnboardingParts'
import s from './Onboarding.module.css'

export function ImportStep({ model }: { model: OnboardingModel }) {
  useObserved(model)
  // Desktop: the key-moment board stands big in the left half (OnboardingStage).
  const desktop = useIsDesktop()
  const failed = model.phase === 'failed'
  const progress = model.fetchedCount > 0 ? model.gamesAnalysed / model.fetchedCount : 0

  return (
    <div className={`${s.screen} ${s.wide}`} data-testid="onb-import">
      <div className={s.topBar}>
        <BarButton icon="close" label={t('Cancel import')} onClick={model.cancelImport} testId="onb-cancel-import" />
        <div className={s.progress} role="progressbar" aria-label={t('Games read')} aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          {progress > 0 && <div className={s.progressFill} style={{ width: `${Math.min(1, progress) * 100}%` }} />}
        </div>
      </div>

      <div className={s.scroll}>
        <div className={s.importBody}>
          <div className={s.readingRow}>
            <span>{t('Reading your last %lld', OnboardingModel.gameLimit)}</span>
            <span data-testid="onb-progress-label">{progressLabel(model)}</span>
          </div>
          <div className={s.coachSlot}>{model.coachLine.text && <CoachBubble pose={model.coachLine.mood} text={model.coachLine.text} avatarSize={68} />}</div>
          {!desktop && <KeyMomentBoard model={model} />}
          <ResultTokens model={model} />
        </div>
      </div>

      <div className={s.dock}>
        {model.askingFrequency ? (
          <FrequencyQuestion model={model} />
        ) : (
          model.phase !== 'fetching' &&
          !failed && <div className={s.dockLine}>{t('%@ positions read · Powered by Stockfish', new Intl.NumberFormat(getLanguage()).format(model.positionsRead))}</div>
        )}
      </div>

      {failed && (
        <div className={s.failure} data-testid="onb-import-failed">
          <p>{model.failure}</p>
          <ChunkyButton onClick={model.retryImport}>{t('Try again')}</ChunkyButton>
        </div>
      )}
    </div>
  )
}

function progressLabel(model: OnboardingModel): string {
  const total = model.fetchedCount
  switch (model.phase) {
    case 'fetching':
      return total === 0 ? t('Asking %@', model.platform ? importPlatformTitle(model.platform) : '') : t('Fetching %lld of %lld', total, OnboardingModel.gameLimit)
    case 'reading':
      return t('Game %lld of %lld', Math.min(model.gamesAnalysed + 1, total), total)
    case 'done':
      return model.gamesAnalysed >= total ? t('All %lld read', total) : t('%lld of %lld read', model.gamesAnalysed, total)
    case 'failed':
      return t('Stopped')
  }
}

// MARK: Key moment

/**
 * The game the coach just read, big. Its worst move is drawn as an arrow on the position before
 * it, then played, with its grade on the square. Before any game is read, the sweep's game flips
 * through to its final position.
 */
export function KeyMomentBoard({ model, size: fixed }: { model: OnboardingModel; size?: number }) {
  useObserved(model)
  const desktop = useIsDesktop()
  const [ref, width] = useMeasured<HTMLDivElement>()
  const size = fixed ?? (desktop ? 440 : Math.max(200, Math.min(300, width)))
  const last = model.finishOrder.at(-1)
  const slot = last !== undefined ? model.slots[last] : model.sweepSlot
  const moment = slot && slot.analysed ? model.keyMoment(slot) : undefined
  const orientation = slot?.snapshot?.userColor ?? 'w'
  const momentKey = slot && moment ? `${slot.id}-${moment.ply}` : ''
  const [played, setPlayed] = useState<string>()

  useEffect(() => {
    if (!momentKey) return
    const id = setTimeout(() => setPlayed(momentKey), 900)
    return () => clearTimeout(id)
  }, [momentKey])
  const isPlayed = played === momentKey

  let board
  if (slot && moment) {
    board = (
      <div className={s.boardWrap} style={{ width: size, height: size }}>
        <MiniBoard
          fen={isPlayed ? moment.facts.fenAfter : moment.facts.fenBefore}
          size={size}
          orientation={orientation}
          highlight={isPlayed ? moment.uci.slice(2, 4) : undefined}
          badge={isPlayed ? moment.classification : undefined}
        />
        {isPlayed ? (
          <MoveMarkExtras key="mark" uci={moment.uci} orientation={orientation} size={size} moveClass={moment.classification} />
        ) : (
          <MoveArrow key="arrow" uci={moment.uci} orientation={orientation} color={moveClassColor(moment.classification)} size={size} />
        )}
      </div>
    )
  } else if (slot) {
    const fens = slot.fens
    const fen = fens.length === 0 ? START_FEN : fens[Math.min(slot.analysed ? fens.length - 1 : model.sweepPly, fens.length - 1)]
    board = (
      <div className={s.boardWrap} style={{ width: size, height: size }}>
        <MiniBoard fen={fen} size={size} orientation={orientation} />
      </div>
    )
  } else {
    board = (
      <div className={`${s.boardWrap} ${s.dim}`} style={{ width: size, height: size }}>
        <MiniBoard fen={START_FEN} size={size} />
        <span className={s.boardSpinner} />
      </div>
    )
  }

  return (
    <div className={s.keyMoment} ref={ref} data-testid="onb-key-moment">
      {board}
      <div className={s.momentCaption} style={{ maxWidth: size }}>
        {caption(slot, moment)}
      </div>
    </div>
  )
}

function caption(slot: Slot | undefined, moment: Verdict | undefined): string {
  const snapshot = slot?.snapshot
  if (!slot || !snapshot) return t('Fetching your games')
  const parts = [t('Game %lld', slot.id + 1)]
  if (snapshot.opponentName) parts.push(t('vs %@', snapshot.opponentName))
  if (moment) {
    parts.push(t('move %lld', moment.facts.moveNumber))
    parts.push(moveClassLabel(moment.classification))
  } else if (slot.analysed) {
    parts.push(t('no big mistakes'))
  } else {
    parts.push(slot.won === undefined ? t('draw') : slot.won ? t('won') : t('lost'))
  }
  return parts.join(' · ')
}

// MARK: Result tokens

/** Twenty small tokens, one per game: W / L / D once the sweep has passed it, the accuracy under the letter once it is real; the one being looked at ringed. */
function ResultTokens({ model }: { model: OnboardingModel }) {
  const revealed = (slot: Slot) => {
    if (slot.state !== 'fetched') return false
    if (slot.analysed || model.sweepDone) return true
    return model.sweepIndex !== undefined && slot.id <= model.sweepIndex
  }
  const last = model.finishOrder.at(-1)
  const current = (slot: Slot) => (last !== undefined ? last === slot.id && model.phase === 'reading' : model.sweepIndex === slot.id)
  return (
    <div className={s.tokens} data-testid="onb-tokens">
      {model.slots.map((slot) => (
        <Token key={slot.id} slot={slot} revealed={revealed(slot)} current={current(slot)} />
      ))}
    </div>
  )
}

function Token({ slot, revealed, current }: { slot: Slot; revealed: boolean; current: boolean }) {
  const letter = slot.won === undefined ? t('D') : slot.won ? t('W') : t('L')
  const color = slot.won === undefined ? 'var(--color-board-light)' : slot.won ? 'var(--color-accent)' : 'rgb(236 238 238 / 0.75)'
  const word = slot.won === undefined ? t('Draw') : slot.won ? t('Won') : t('Lost')
  const label = !revealed
    ? slot.state === 'failed'
      ? t('No game')
      : t('Not read yet')
    : slot.accuracy !== undefined
      ? t('%@, accuracy %lld', word, Math.trunc(slot.accuracy))
      : word
  const cls = slot.state === 'failed' ? s.tokenFailed : revealed ? s.tokenShown : s.tokenWaiting
  return (
    <div className={`${s.token} ${cls} ${current ? s.tokenCurrent : ''}`} role="img" aria-label={label}>
      {revealed && (
        <>
          <span className={s.tokenLetter} style={{ color }}>
            {letter}
          </span>
          {slot.accuracy !== undefined && <span className={s.tokenAcc}>{Math.trunc(roundHalfAway(slot.accuracy))}</span>}
        </>
      )}
    </div>
  )
}

// MARK: The coach's question

/** "How often do you play?" with reply chips, asked while the rest is read. The chosen chip stays as the user's reply. */
function FrequencyQuestion({ model }: { model: OnboardingModel }) {
  const answered = model.frequency
  return (
    <div className={s.question} data-testid="onb-frequency">
      <div className={s.questionTurn}>
        <CoachAvatar pose={answered ? 'pleased' : 'neutral'} size={44} />
        <ChatBubble text={answered ? t("Got it. I'll size your week for that.") : t('Quick one while I read: **how often do you play?**')} />
      </div>
      <div className={s.chips}>
        {ALL_PLAY_FREQUENCIES.filter((f) => answered === undefined || answered === f).map((f) => (
          <QuickReply key={f} title={playFrequencyTitle(f)} selected={answered === f} disabled={answered !== undefined} onClick={() => model.answerFrequency(f)} testId={`onb-freq-${f}`} />
        ))}
      </div>
    </div>
  )
}
