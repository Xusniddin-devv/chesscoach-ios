// Pieces of Pro games shared by its screens and Home: a board row (both players, ratings,
// federations, score), an event row, the connection notice, the live streams card and the daily
// "Guess the GM's move" card.
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import type { GameResult, ProSide } from '../../core/persistence/GameSnapshot'
import type { Color } from '../../core/rules/Rules'
import { useIsPro } from '../../data/player'
import { usePref } from '../../data/prefsStore'
import { getLanguage, t } from '../../i18n'
import { paths, parsers, ProApi, proKept } from '../../pro/api'
import { displayName, shortName, type BroadcastEntry, type ProGameRow } from '../../pro/broadcast'
import { dayKey, loadDaily } from '../../pro/daily'
import { storeProGame, storeProRow, tourPhotos } from '../../pro/openGame'
import { CoachAvatar } from '../../ui/Coach'
import { MiniBoard } from '../../ui/components'
import { DeskCard, useWidth } from '../../ui/desk/Desk'
import { BackButton } from '../../ui/NavHeader'
import { useUpgrade } from '../../ui/ProGate'
import { ChunkyButton } from '../../ui/training/Chunky'
import { useProLoad, type ProLoad } from './useProLoad'
import s from './Pro.module.css'

// MARK: Players and boards

/** A player's score in a finished game: "1", "0", "½". */
function scoreFor(result: GameResult, color: Color): string {
  if (result === '1/2-1/2') return '½'
  if (result === '*') return ''
  return (result === '1-0') === (color === 'w') ? '1' : '0'
}

function PlayerLine({ side, color, result, live }: { side: ProSide; color: Color; result: GameResult; live: boolean }) {
  const score = scoreFor(result, color)
  return (
    <span className={s.player}>
      <span className={`${s.swatch} ${color === 'w' ? s.swatchWhite : s.swatchBlack}`} aria-hidden />
      {side.title && <span className={s.title}>{side.title}</span>}
      <span className={s.name}>{displayName(side.name)}</span>
      {side.rating !== undefined && <span className={s.rating}>{side.rating}</span>}
      {side.fed && <span className={s.fed}>{side.fed}</span>}
      <span className={s.flex} />
      {!live && <span className={`${s.score} ${score === '1' ? s.scoreWin : ''}`}>{score}</span>}
    </span>
  )
}

/** One board: White over Black with their scores; a live board says so instead. */
export function GameRowButton({
  white,
  black,
  result,
  live,
  meta,
  onOpen,
  busy,
  testId,
}: {
  white: ProSide
  black: ProSide
  result: GameResult
  live: boolean
  meta?: ReactNode
  onOpen: () => void
  busy?: boolean
  testId?: string
}) {
  return (
    <button type="button" className={`${s.gameRow} ${busy ? s.busy : ''}`} onClick={onOpen} disabled={busy} data-testid={testId ?? 'pro-game'}>
      {(meta || live) && (
        <span className={s.gameMeta}>
          {live && <LiveMark />}
          {meta && <span className={s.metaText}>{meta}</span>}
        </span>
      )}
      <PlayerLine side={white} color="w" result={result} live={live} />
      <PlayerLine side={black} color="b" result={result} live={live} />
    </button>
  )
}

export function LiveMark() {
  return (
    <span className={s.live}>
      <span className={s.liveDot} aria-hidden />
      {t('Live')}
    </span>
  )
}

/** Opens a board in Review (stored as a pro game first); `busy` names the board being fetched. */
export function useOpenProGame(): { busy: string | undefined; failed: string | undefined; open: (row: ProGameRow, o: { tourId?: string; roundName?: string; live: boolean; side?: Color }) => void } {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string>()
  const [failed, setFailed] = useState<string>()
  return {
    busy,
    failed,
    open: (row, o) => {
      if (busy) return
      setBusy(row.id)
      setFailed(undefined)
      void storeProRow(row, o).then((id) => {
        setBusy(undefined)
        if (id) navigate(`/review/${id}`)
        else setFailed(row.id)
      })
    },
  }
}

// MARK: Events

const shortDate = (ms: number | undefined) => (ms ? new Date(ms).toLocaleDateString(getLanguage(), { day: 'numeric', month: 'short' }) : undefined)

/** One broadcast: its picture, name, the current round and where; "Live" while a round is on. */
export function EventRow({ entry }: { entry: BroadcastEntry }) {
  const when = entry.round.ongoing ? undefined : shortDate(entry.round.finishedAt ?? entry.round.startsAt)
  const line = [entry.round.name, entry.tour.location, when].filter(Boolean).join(' · ')
  return (
    <Link to={`/pro/event/${entry.tour.id}?round=${entry.round.id}`} className={s.eventRow} data-testid="pro-event">
      {entry.tour.image ? <img className={s.eventImage} src={entry.tour.image} alt="" loading="lazy" /> : <span className={s.eventImage} />}
      <span className={s.eventText}>
        <span className={s.eventName}>{entry.tour.name}</span>
        <span className={s.eventLine}>
          {entry.round.ongoing && <LiveMark />}
          <span className={s.metaText}>{line}</span>
        </span>
      </span>
    </Link>
  )
}

// MARK: Connection

/** "Offline · from 14:05" over a kept copy; a retry line when there is nothing to show. */
export function ProNotice({ load, empty }: { load: ProLoad<unknown>; empty?: string }) {
  if (load.failed)
    return (
      <div className={s.notice} data-testid="pro-offline">
        <span>{t('Pro games need a connection.')}</span>
        <button type="button" className={s.noticeAction} onClick={load.reload}>
          {t('Retry')}
        </button>
      </div>
    )
  if (load.stale && !load.loading && load.fetched)
    return (
      <div className={s.notice} data-testid="pro-stale">
        <span>{t('Offline · from %@', new Date(load.fetched).toLocaleTimeString(getLanguage(), { hour: '2-digit', minute: '2-digit' }))}</span>
        <button type="button" className={s.noticeAction} onClick={load.reload}>
          {t('Retry')}
        </button>
      </div>
    )
  if (empty && !load.loading) return <p className={s.empty}>{empty}</p>
  return null
}

// MARK: Live streams

/** "Live now": Lichess streamers on Twitch / YouTube, opening in a new tab. Nothing when none. */
export function LiveStreams({ variant, limit = 4 }: { variant: 'rail' | 'feed'; limit?: number }) {
  const load = useProLoad(() => ProApi.streamers(), [], { kept: () => proKept(paths.streamers, parsers.streamers), refreshMs: 120_000 })
  const list = (load.data ?? []).slice()
  // Titled players first, then Lichess's order.
  list.sort((a, b) => Number(b.title !== undefined) - Number(a.title !== undefined))
  if (list.length === 0 || (load.stale && !load.loading)) return null
  const rows = (
    <ul className={s.streams}>
      {list.slice(0, limit).map((st) => (
        <li key={st.id}>
          <a href={st.url} target="_blank" rel="noopener noreferrer" className={s.stream} data-testid="pro-stream">
            {st.image ? <img src={st.image} alt="" className={s.streamImage} loading="lazy" /> : <span className={s.streamImage} />}
            <span className={s.streamText}>
              <span className={s.streamName}>
                {st.title && <span className={s.title}>{st.title}</span>}
                {st.name}
                <span className={s.streamService}>{st.service === 'twitch' ? 'Twitch' : 'YouTube'}</span>
              </span>
              <span className={s.streamStatus}>{st.status}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
  if (variant === 'rail')
    return (
      <DeskCard title={t('Live now')} testId="pro-streams">
        {rows}
      </DeskCard>
    )
  return (
    <section className={s.feedCard} data-testid="pro-streams">
      <div className={s.feedHead}>
        <h2>{t('Live now')}</h2>
      </div>
      {rows}
    </section>
  )
}

// MARK: Guess the GM's move

/** Today's GM game to guess: a board, "Find Sindarov's move", the event; one a day free. */
export function DailyGmCard({ variant }: { variant: 'rail' | 'feed' }) {
  const navigate = useNavigate()
  const isPro = useIsPro()
  const upgrade = useUpgrade('guessTheMove')
  const guessDay = usePref('pro.guessDay')
  const guessGame = usePref('pro.guessGameId')
  const [opening, setOpening] = useState(false)
  const day = dayKey(new Date())
  const load = useProLoad(() => loadDaily().then((d) => ({ data: d, fetched: Date.now(), stale: false })), [day])
  const daily = load.data
  if (!daily) return null
  const gm = daily.side === 'w' ? daily.game.white : daily.game.black
  const id = `pro-${daily.game.gameId}`
  const doneToday = guessDay === day && guessGame === id
  const locked = !isPro && guessDay === day && guessGame !== id
  const start = () => {
    if (locked) return upgrade()
    setOpening(true)
    void tourPhotos(daily.tourId, daily.game.white, daily.game.black)
      .then((photos) => storeProGame(daily.game, { side: daily.side, tourId: daily.tourId, photos }))
      .then((stored) => {
        setOpening(false)
        if (stored) navigate(`/review/${stored}/guess?side=${daily.side}`)
      })
  }
  const title = t("Find %@'s move", shortName(gm.name))
  const line = `${shortName(daily.game.white.name)} – ${shortName(daily.game.black.name)} · ${[daily.game.event, daily.game.roundName].filter(Boolean).join(', ')}`
  const button = (
    <ChunkyButton onClick={start} height={44} className={s.dailyButton} testId="pro-daily-start" disabled={opening}>
      {doneToday ? t('Play again') : t('Guess')}
    </ChunkyButton>
  )
  const body = (
    <div className={variant === 'feed' ? s.dailyRow : s.dailyCol}>
      <SizedBoard fen={daily.fen} orientation={daily.side} label={title} onOpen={start} />
      <div className={s.dailyFoot}>
        <span className={s.dailyText}>
          <span className={s.dailyTitle}>{title}</span>
          <span className={s.metaText}>{line}</span>
          {!isPro && <span className={s.metaText}>{doneToday ? t('Your free game today') : t('Free once a day')}</span>}
        </span>
        {button}
      </div>
    </div>
  )
  if (variant === 'rail')
    return (
      <DeskCard title={t("Guess the GM's move")} testId="pro-daily">
        {body}
      </DeskCard>
    )
  return (
    <section className={`${s.feedCard} ${s.dailyFeed}`} data-testid="pro-daily">
      <div className={s.feedHead}>
        <h2>{t("Guess the GM's move")}</h2>
      </div>
      {body}
    </section>
  )
}

/** A mini board as wide as its box (measured once the card is on screen). */
function SizedBoard({ fen, orientation, label, onOpen }: { fen: string; orientation: Color; label: string; onOpen: () => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  return (
    <div ref={ref} className={s.dailyBoard}>
      {width > 0 && (
        <button type="button" className={s.boardButton} onClick={onOpen} aria-label={label}>
          <MiniBoard fen={fen} size={width} orientation={orientation} />
        </button>
      )}
    </div>
  )
}

/** The coach's one line on an empty or locked state. */
export function CoachLine({ text }: { text: string }) {
  return (
    <div className={s.coachLine}>
      <CoachAvatar pose="neutral" size={44} />
      <span>{text}</span>
    </div>
  )
}

/** Desktop page header of a pushed Pro page: back, then the large title and a quiet subtitle. */
export function DeskBackTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className={s.deskHead}>
      <BackButton />
      <div className={s.deskTitles}>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </div>
  )
}
