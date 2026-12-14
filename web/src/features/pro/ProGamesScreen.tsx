// Pro games: top-level chess from Lichess broadcasts, turned into training. The 2026 World
// Championship match up top (its score, both players, the way into head-to-head), then the events
// on now, Uzbekistan's players in them, and the events just played. Desktop: the daily GM guess
// and live streams in the rail. Phones: a pushed page from Home.
import { Link } from 'react-router'
import { t } from '../../i18n'
import { paths, parsers, ProApi, proKept } from '../../pro/api'
import { displayName, shortName, sortEntries, type BroadcastEntry } from '../../pro/broadcast'
import { filterHeadToHead, headToHeadScore, points, PRESET_GUKESH_SINDAROV } from '../../pro/headToHead'
import { keptUzbek, loadUzbek } from '../../pro/uzbek'
import { AvatarImage, ScreenSectionTitle, tierAvatar } from '../../ui/components'
import { DeskPage, DeskSectionTitle } from '../../ui/desk/Desk'
import { NavHeader } from '../../ui/NavHeader'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { DailyGmCard, EventRow, GameRowButton, LiveStreams, ProNotice, useOpenProGame } from './ProParts'
import { useProLoad } from './useProLoad'
import p from '../../ui/page.module.css'
import s from './Pro.module.css'
import h from './ProGames.module.css'

/** The 2026 World Championship broadcast (Gukesh – Sindarov, Geneva). */
export const WORLD_CHAMPIONSHIP_TOUR = 'qfkdt8mn'

export function ProGamesScreen() {
  useLanguage()
  const desktop = useIsDesktop()
  const top = useProLoad(() => ProApi.top(), [], { kept: () => proKept(paths.top, parsers.top), refreshMs: 60_000 })
  const uzbek = useProLoad(loadUzbek, [], { kept: keptUzbek, refreshMs: 120_000 })
  const opener = useOpenProGame()

  const now = sortEntries(top.data?.active ?? []).slice(0, desktop ? 8 : 6)
  const recent = sortEntries((top.data?.past ?? []).filter((e) => e.round.finished)).slice(0, 6)
  const Title = desktop ? DeskSectionTitle : PhoneSectionTitle

  const sections = (
    <>
      <MatchCard />
      <ProNotice load={top} />
      {now.length > 0 && (
        <>
          <Title text={t('On now')} />
          <EventList entries={now} />
        </>
      )}
      {(uzbek.data?.length ?? 0) > 0 && (
        <>
          <Title text={t('Uzbekistan')} />
          <div className={s.list} data-testid="pro-uzbek">
            {uzbek.data!.slice(0, 8).map((u) => (
              <GameRowButton
                key={u.game.id}
                white={u.game.white}
                black={u.game.black}
                result={u.game.result}
                live={u.live}
                meta={`${u.tour.name} · ${u.roundName}`}
                busy={opener.busy === u.game.id}
                onOpen={() => opener.open(u.game, { tourId: u.tour.id, roundName: u.roundName, live: u.live, side: u.game.black.fed === 'UZB' && u.game.white.fed !== 'UZB' ? 'b' : 'w' })}
              />
            ))}
          </div>
        </>
      )}
      {opener.failed && <p className={s.empty}>{t("This game can't be opened offline.")}</p>}
      {recent.length > 0 && (
        <>
          <Title text={t('Recent')} />
          <EventList entries={recent} />
        </>
      )}
    </>
  )

  if (desktop)
    return (
      <DeskPage
        title={t('Pro games')}
        testId="pro-games"
        rail={
          <>
            <DailyGmCard variant="rail" />
            <LiveStreams variant="rail" />
          </>
        }
      >
        {sections}
      </DeskPage>
    )
  return (
    <div className={h.phone} data-testid="pro-games">
      <NavHeader title={t('Pro games')} />
      <div className={`${p.page} ${h.phoneBody}`}>
        {sections}
        <LiveStreams variant="feed" />
      </div>
    </div>
  )
}

function PhoneSectionTitle({ text }: { text: string }) {
  return (
    <div className={h.phoneSection}>
      <ScreenSectionTitle text={text} />
    </div>
  )
}

function EventList({ entries }: { entries: BroadcastEntry[] }) {
  return (
    <div className={s.list}>
      {entries.map((e) => (
        <EventRow key={e.round.id} entry={e} />
      ))}
    </div>
  )
}

/**
 * The World Championship match: both players' photos, the score between them, the event, and the
 * way into their head-to-head. Hidden until the broadcast has been read once.
 */
function MatchCard() {
  const tour = useProLoad(() => ProApi.tour(WORLD_CHAMPIONSHIP_TOUR), [], { kept: () => proKept(paths.tour(WORLD_CHAMPIONSHIP_TOUR), parsers.tour) })
  const games = useProLoad(() => ProApi.tourPgn(WORLD_CHAMPIONSHIP_TOUR), [], { kept: () => proKept(paths.tourPgn(WORLD_CHAMPIONSHIP_TOUR), parsers.pgn) })
  const [a, b] = PRESET_GUKESH_SINDAROV
  const played = filterHeadToHead(games.data ?? [], a, b)
  if (played.length === 0) return null
  const score = headToHeadScore(played, a)
  const photo = (id: number | undefined) => (id !== undefined ? tour.data?.photos[String(id)] : undefined)
  const rating = (id: number | undefined) => {
    const g = played[0]
    return g.white.fideId === id ? g.white.rating : g.black.rating
  }
  const live = score.ongoing > 0
  const side = (who: typeof a, wins: number, pts: number, align: 'left' | 'right') => (
    <div className={`${h.matchSide} ${align === 'right' ? h.matchRight : ''}`}>
      <AvatarImage src={photo(who.fideId) ?? tierAvatar('king')} size={72} className={h.matchPhoto} />
      <span className={h.matchName}>{displayName(who.name)}</span>
      <span className={`${h.matchMeta} ${h.matchRating}`}>
        {who.fed} · {rating(who.fideId)}
      </span>
      <span className={`${h.matchPoints} ${pts > (align === 'left' ? score.bPoints : score.aPoints) ? h.matchLead : ''}`}>{points(pts)}</span>
      <span className={`${h.matchMeta} ${h.matchWins}`}>{wins === 1 ? t('1 win') : t('%lld wins', wins)}</span>
    </div>
  )
  return (
    <Link to="/pro/h2h" className={h.match} data-testid="pro-match">
      <div className={h.matchHead}>
        <span className={h.matchEvent}>{tour.data?.tour.name ?? played[0].event}</span>
        {live ? <span className={h.matchLive}>{t('Live')}</span> : <span className={h.matchMeta}>{tour.data?.tour.location}</span>}
      </div>
      <div className={h.matchBody}>
        {side(a, score.aWins, score.aPoints, 'left')}
        <div className={h.matchMiddle}>
          <span className={h.matchDraws}>{score.draws === 1 ? t('1 draw') : t('%lld draws', score.draws)}</span>
          <span className={h.matchMeta}>{t('%lld games', played.length)}</span>
        </div>
        {side(b, score.bWins, score.bPoints, 'right')}
      </div>
      <span className={h.matchLink}>{t('%@ vs %@: every game', shortName(a.name), shortName(b.name))}</span>
    </Link>
  )
}
