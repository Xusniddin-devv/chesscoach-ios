// Head-to-head: two players (FIDE search), the score between them and every game Lichess
// broadcast, newest first. Opens on Gukesh – Sindarov. Players live in the URL (?a=, ?an=, ?b=,
// ?bn=) so a match-up can be shared.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { getLanguage, t } from '../../i18n'
import { ProApi } from '../../pro/api'
import { displayName, shortName, type FidePlayer } from '../../pro/broadcast'
import { filterHeadToHead, headToHeadScore, isPlayer, keptHeadToHead, loadHeadToHead, points, PRESET_GUKESH_SINDAROV, searchTerm, type H2HPlayer } from '../../pro/headToHead'
import { storeProGame } from '../../pro/openGame'
import type { ProPgnGame } from '../../pro/pgn'
import { AvatarImage, tierAvatar } from '../../ui/components'
import { DeskPage, DeskSectionTitle } from '../../ui/desk/Desk'
import { NavHeader } from '../../ui/NavHeader'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { DeskBackTitle, DailyGmCard, GameRowButton, LiveStreams, ProNotice } from './ProParts'
import { useProLoad } from './useProLoad'
import p from '../../ui/page.module.css'
import h from './ProGames.module.css'
import s from './Pro.module.css'
import v from './HeadToHead.module.css'

function playerFrom(params: URLSearchParams, key: 'a' | 'b'): H2HPlayer | undefined {
  const name = params.get(`${key}n`)
  if (!name) return undefined
  const id = Number(params.get(key))
  return { name, fideId: Number.isInteger(id) && id > 0 ? id : undefined, fed: params.get(`${key}f`) ?? undefined }
}

export function HeadToHeadScreen() {
  useLanguage()
  const desktop = useIsDesktop()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const a = playerFrom(params, 'a') ?? PRESET_GUKESH_SINDAROV[0]
  const b = playerFrom(params, 'b') ?? PRESET_GUKESH_SINDAROV[1]
  const preset = isPlayer({ name: a.name, fideId: a.fideId }, PRESET_GUKESH_SINDAROV[0]) && isPlayer({ name: b.name, fideId: b.fideId }, PRESET_GUKESH_SINDAROV[1])
  const key = `${a.fideId ?? a.name}|${b.fideId ?? b.name}`
  const load = useProLoad(() => loadHeadToHead(a, b), [key], { kept: () => keptHeadToHead(a, b) })
  const [editing, setEditing] = useState<'a' | 'b'>()
  const [opening, setOpening] = useState<string>()
  const games = useMemo(() => filterHeadToHead(load.data ?? [], a, b), [load.data, key])
  const score = headToHeadScore(games, a)

  const choose = (which: 'a' | 'b', f: FidePlayer) => {
    const next = new URLSearchParams(params)
    const keep = which === 'a' ? b : a
    const other = which === 'a' ? 'b' : 'a'
    next.set(which, String(f.id))
    next.set(`${which}n`, f.name)
    if (f.fed) next.set(`${which}f`, f.fed)
    else next.delete(`${which}f`)
    next.set(other, String(keep.fideId ?? ''))
    next.set(`${other}n`, keep.name)
    if (keep.fed) next.set(`${other}f`, keep.fed)
    setParams(next, { replace: true })
    setEditing(undefined)
  }

  const open = (g: ProPgnGame) => {
    if (opening) return
    setOpening(g.gameId)
    void storeProGame(g, { side: isPlayer(g.white, a) ? 'w' : 'b' }).then((id) => {
      setOpening(undefined)
      if (id) navigate(`/review/${id}`)
    })
  }

  const date = (g: ProPgnGame) => g.date?.toLocaleDateString(getLanguage(), { day: 'numeric', month: 'short', year: 'numeric' })
  const body = (
    <>
      <section className={v.card} data-testid="h2h-summary">
        <div className={v.players}>
          <PlayerBlock player={a} points={points(score.aPoints)} lead={score.aPoints > score.bPoints} wins={score.aWins} onChange={() => setEditing(editing === 'a' ? undefined : 'a')} />
          <div className={v.middle}>
            <span className={v.draws}>{score.draws === 1 ? t('1 draw') : t('%lld draws', score.draws)}</span>
            {load.loading && games.length === 0 ? <span className={v.meta}>{t('Searching broadcasts…')}</span> : <span className={v.meta}>{t('%lld games', games.length)}</span>}
          </div>
          <PlayerBlock player={b} points={points(score.bPoints)} lead={score.bPoints > score.aPoints} wins={score.bWins} onChange={() => setEditing(editing === 'b' ? undefined : 'b')} right />
        </div>
        {editing && <PlayerSearch onPick={(f) => choose(editing, f)} onClose={() => setEditing(undefined)} />}
        {!preset && (
          <button type="button" className={v.preset} onClick={() => setParams({}, { replace: true })}>
            {t('Gukesh vs Sindarov')}
          </button>
        )}
      </section>
      <ProNotice load={load} empty={!load.loading && games.length === 0 ? t('No broadcast games between them yet.') : undefined} />
      {games.length > 0 && (
        <>
          {desktop ? <DeskSectionTitle text={t('Games')} /> : <h2 className={v.title}>{t('Games')}</h2>}
          <div className={s.list} data-testid="h2h-games">
            {games.map((g) => (
              <GameRowButton
                key={g.gameId}
                white={g.white}
                black={g.black}
                result={g.result}
                live={g.result === '*'}
                busy={opening === g.gameId}
                meta={[g.event, g.roundName, date(g)].filter(Boolean).join(' · ')}
                onOpen={() => open(g)}
              />
            ))}
          </div>
        </>
      )}
    </>
  )
  const title = t('%@ vs %@', shortName(a.name), shortName(b.name))
  if (desktop)
    return (
      <DeskPage
        header={<DeskBackTitle title={title} subtitle={t('Head to head')} />}
        testId="h2h"
        rail={
          <>
            <DailyGmCard variant="rail" />
            <LiveStreams variant="rail" />
          </>
        }
      >
        {body}
      </DeskPage>
    )
  return (
    <div className={h.phone} data-testid="h2h">
      <NavHeader title={title} subtitle={t('Head to head')} />
      <div className={`${p.page} ${h.phoneBody}`}>{body}</div>
    </div>
  )
}

/** A player's photo (FIDE / Lichess), name, federation and rating, points, wins and "Change". */
function PlayerBlock({ player, points: pts, lead, wins, onChange, right }: { player: H2HPlayer; points: string; lead: boolean; wins: number; onChange: () => void; right?: boolean }) {
  const info = useFideInfo(player)
  return (
    <div className={`${v.player} ${right ? v.right : ''}`}>
      <AvatarImage src={info?.photo ?? tierAvatar('king')} size={64} className={v.photo} />
      <span className={v.name}>
        {info?.title && <span className={s.title}>{info.title} </span>}
        {displayName(player.name)}
      </span>
      <span className={v.meta}>{[info?.fed ?? player.fed, info?.standard].filter(Boolean).join(' · ')}</span>
      <span className={`${v.points} ${lead ? v.lead : ''}`}>{pts}</span>
      <span className={v.meta}>{wins === 1 ? t('1 win') : t('%lld wins', wins)}</span>
      <button type="button" className={v.change} onClick={onChange} data-testid="h2h-change">
        {t('Change')}
      </button>
    </div>
  )
}

/** The FIDE record of a player (photo, title, rating), found by surname and matched by id. */
function useFideInfo(player: H2HPlayer): FidePlayer | undefined {
  const [info, setInfo] = useState<FidePlayer>()
  useEffect(() => {
    let live = true
    setInfo(undefined)
    ProApi.fide(searchTerm(player.name))
      .then((answer) => {
        if (!live) return
        const found = answer.data.find((f) => (player.fideId !== undefined ? f.id === player.fideId : isPlayer({ name: f.name }, player)))
        setInfo(found)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [player.fideId, player.name])
  return info
}

/** FIDE search: type a name, pick the player. */
function PlayerSearch({ onPick, onClose }: { onPick: (f: FidePlayer) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FidePlayer[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 3) {
      setResults(undefined)
      return
    }
    let live = true
    const id = setTimeout(() => {
      ProApi.fide(q)
        .then((a) => live && (setResults(a.data.slice(0, 8)), setFailed(false)))
        .catch(() => live && setFailed(true))
    }, 300)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [query])
  return (
    <div className={v.search} data-testid="h2h-search">
      <div className={v.searchRow}>
        <input
          className={v.input}
          type="search"
          autoFocus
          placeholder={t('Search FIDE players')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          aria-label={t('Search FIDE players')}
        />
        <button type="button" className={v.cancel} onClick={onClose}>
          {t('Cancel')}
        </button>
      </div>
      {failed && <p className={v.meta}>{t('Pro games need a connection.')}</p>}
      {results && results.length === 0 && <p className={v.meta}>{t('No players found.')}</p>}
      {results && results.length > 0 && (
        <ul className={v.results}>
          {results.map((f) => (
            <li key={f.id}>
              <button type="button" className={v.result} onClick={() => onPick(f)}>
                <AvatarImage src={f.photo ?? tierAvatar('pawn')} size={32} />
                <span className={v.resultName}>
                  {f.title && <span className={s.title}>{f.title} </span>}
                  {displayName(f.name)}
                </span>
                <span className={v.meta}>{[f.fed, f.standard].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
