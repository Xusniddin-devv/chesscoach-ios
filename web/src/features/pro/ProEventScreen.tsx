// One broadcast: its rounds, and the chosen round's boards as small boards with both players
// (Lichess's multiboard). A live round refreshes every 30 s. Tapping a board opens it in Review.
import { useEffect, useRef } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { getLanguage, t } from '../../i18n'
import { paths, parsers, ProApi, proKept } from '../../pro/api'
import { displayName, type ProGameRow, type ProRound } from '../../pro/broadcast'
import { Chip, MiniBoard } from '../../ui/components'
import { DeskCard, DeskPage, tileGrid, useWidth } from '../../ui/desk/Desk'
import { NavHeader } from '../../ui/NavHeader'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { DeskBackTitle, LiveMark, LiveStreams, ProNotice, useOpenProGame } from './ProParts'
import { useProLoad } from './useProLoad'
import type { ProSide } from '../../core/persistence/GameSnapshot'
import p from '../../ui/page.module.css'
import h from './ProGames.module.css'
import e from './ProEvent.module.css'

/** Boards shown before "Show all" (team events have hundreds). */
const FIRST_BOARDS = 40

export function ProEventScreen() {
  useLanguage()
  const { tourId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const desktop = useIsDesktop()
  const tour = useProLoad(() => ProApi.tour(tourId), [tourId], { kept: () => proKept(paths.tour(tourId), parsers.tour) })
  const rounds = tour.data?.rounds ?? []
  const fallback = rounds.find((r) => r.ongoing) ?? [...rounds].reverse().find((r) => r.finished) ?? rounds.find((r) => r.id === tour.data?.defaultRoundId)
  const roundId = params.get('round') ?? fallback?.id
  const selected = rounds.find((r) => r.id === roundId)
  const isLive = selected ? !selected.finished : true
  const round = useProLoad(roundId ? () => ProApi.round(roundId, isLive) : undefined, [roundId], {
    kept: roundId ? () => proKept(paths.round(roundId), parsers.round) : undefined,
    refreshMs: isLive ? 30_000 : undefined,
  })
  const all = params.get('all') === '1'
  const opener = useOpenProGame()
  const games = round.data?.games ?? []
  const shown = all ? games : games.slice(0, FIRST_BOARDS)
  const name = tour.data?.tour.name ?? round.data?.tour.name ?? ''
  const roundName = selected?.name ?? round.data?.round.name

  // The chosen round's chip in view (the last game of a long match sits far right).
  const roundsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = roundsRef.current
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (row && chip) row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2
  }, [roundId, rounds.length])
  const pick = (r: ProRound) => setParams({ round: r.id }, { replace: true })
  const body = (
    <>
      {rounds.length > 1 && (
        <div className={e.rounds} ref={roundsRef} role="group" aria-label={t('Rounds')}>
          {rounds.map((r) => (
            <Chip key={r.id} title={r.ongoing ? `${r.name} · ${t('Live')}` : r.name} selected={r.id === roundId} onClick={() => pick(r)} />
          ))}
        </div>
      )}
      <ProNotice load={round.data ? round : tour} empty={round.data && games.length === 0 ? t('No boards yet.') : undefined} />
      {opener.failed && <p className={e.note}>{t("This game can't be opened offline.")}</p>}
      <Boards
        games={shown}
        busy={opener.busy}
        live={(g) => g.result === '*' && (round.data?.round.ongoing ?? false)}
        onOpen={(g) => opener.open(g, { tourId, roundName, live: g.result === '*' })}
      />
      {!all && games.length > FIRST_BOARDS && (
        <button type="button" className={e.more} onClick={() => setParams({ ...(roundId ? { round: roundId } : {}), all: '1' }, { replace: true })}>
          {t('Show all %lld boards', games.length)}
        </button>
      )}
    </>
  )

  if (desktop) {
    const info = tour.data?.tour
    const dates = info?.dates.map((d) => new Date(d).toLocaleDateString(getLanguage(), { day: 'numeric', month: 'short', year: 'numeric' })).join(' – ')
    return (
      <DeskPage
        header={<DeskBackTitle title={name} subtitle={roundName} />}
        testId="pro-event"
        rail={
          <>
            {info && (
              <DeskCard title={t('Event')} testId="pro-event-info">
                <dl className={e.facts}>
                  {info.location && <Fact label={t('Where')} value={info.location} />}
                  {dates && <Fact label={t('When')} value={dates} />}
                  {info.timeControl && <Fact label={t('Time control')} value={info.timeControl} />}
                  {info.players && <Fact label={t('Players')} value={info.players} />}
                </dl>
              </DeskCard>
            )}
            <LiveStreams variant="rail" />
          </>
        }
      >
        {body}
      </DeskPage>
    )
  }
  return (
    <div className={h.phone} data-testid="pro-event">
      <NavHeader title={name} subtitle={roundName} />
      <div className={`${p.page} ${h.phoneBody}`}>{body}</div>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={e.fact}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

/** Small boards, Black's player above and White's below, as Lichess lays out a round. */
function Boards({ games, busy, live, onOpen }: { games: ProGameRow[]; busy?: string; live: (g: ProGameRow) => boolean; onOpen: (g: ProGameRow) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { columns, size } = tileGrid(width, 16, width < 560 ? 150 : 190)
  return (
    <div ref={ref} className={e.boards} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} data-testid="pro-boards">
      {width > 0 &&
        games.map((g) => (
          <button key={g.id} type="button" className={`${e.board} ${busy === g.id ? e.busy : ''}`} onClick={() => onOpen(g)} disabled={busy !== undefined} data-testid="pro-board">
            <Side side={g.black} score={score(g, 'b')} />
            <MiniBoard fen={g.fen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'} size={size} />
            <Side side={g.white} score={live(g) ? undefined : score(g, 'w')} live={live(g)} />
          </button>
        ))}
    </div>
  )
}

function score(g: ProGameRow, color: 'w' | 'b'): string | undefined {
  if (g.result === '*') return undefined
  if (g.result === '1/2-1/2') return '½'
  return (g.result === '1-0') === (color === 'w') ? '1' : '0'
}

function Side({ side, score, live }: { side: ProSide; score?: string; live?: boolean }) {
  return (
    <span className={e.side}>
      {side.title && <span className={e.title}>{side.title}</span>}
      <span className={e.name}>{displayName(side.name)}</span>
      {side.rating !== undefined && <span className={e.rating}>{side.rating}</span>}
      <span className={e.flex} />
      {live ? <LiveMark /> : score !== undefined && <span className={`${e.score} ${score === '1' ? e.win : ''}`}>{score}</span>}
    </span>
  )
}
