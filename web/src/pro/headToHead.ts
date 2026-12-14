// Head-to-head: every recent game between two players that Lichess broadcast. Broadcasts are
// found by each player's surname (Lichess searches names and player lists), the ones found for
// both are read as PGN, and the games with both players kept, newest first. Players are matched
// by FIDE id, by surname when a PGN has no id.
import type { ProSide } from '../core/persistence/GameSnapshot'
import { ProApi, keepResult, keptResult, type ProAnswer } from './api'
import { shortName, type BroadcastEntry } from './broadcast'
import { parseProPgn, type ProPgnGame } from './pgn'

export interface H2HPlayer {
  name: string
  fideId?: number
  fed?: string
  title?: string
  rating?: number
  photo?: string
}

/** The shipped match-up: the 2026 World Championship. */
export const PRESET_GUKESH_SINDAROV: [H2HPlayer, H2HPlayer] = [
  { name: 'Gukesh D', fideId: 46616543, fed: 'IND', title: 'GM' },
  { name: 'Sindarov, Javokhir', fideId: 14205483, fed: 'UZB', title: 'GM' },
]

/** Most broadcasts read per match-up (tour PGNs can be large). */
export const MAX_TOURS = 10

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/** The word Lichess's broadcast search finds a player by. */
export function searchTerm(name: string): string {
  return shortName(name)
}

export function isPlayer(side: ProSide, who: H2HPlayer): boolean {
  if (side.fideId !== undefined && who.fideId !== undefined) return side.fideId === who.fideId
  return fold(shortName(side.name)) === fold(shortName(who.name))
}

/** Games with both players, one copy each, newest first. */
export function filterHeadToHead(games: ProPgnGame[], a: H2HPlayer, b: H2HPlayer): ProPgnGame[] {
  const seen = new Set<string>()
  const out: ProPgnGame[] = []
  for (const g of games) {
    const both = (isPlayer(g.white, a) && isPlayer(g.black, b)) || (isPlayer(g.white, b) && isPlayer(g.black, a))
    if (!both || seen.has(g.gameId)) continue
    seen.add(g.gameId)
    out.push(g)
  }
  return out.sort((x, y) => (y.date?.getTime() ?? 0) - (x.date?.getTime() ?? 0) || Number(y.round ?? 0) - Number(x.round ?? 0))
}

export interface H2HScore {
  aWins: number
  bWins: number
  draws: number
  ongoing: number
  /** Points, draws counting a half. */
  aPoints: number
  bPoints: number
}

export function headToHeadScore(games: ProPgnGame[], a: H2HPlayer): H2HScore {
  const score: H2HScore = { aWins: 0, bWins: 0, draws: 0, ongoing: 0, aPoints: 0, bPoints: 0 }
  for (const g of games) {
    const aWhite = isPlayer(g.white, a)
    if (g.result === '*') score.ongoing += 1
    else if (g.result === '1/2-1/2') {
      score.draws += 1
      score.aPoints += 0.5
      score.bPoints += 0.5
    } else if ((g.result === '1-0') === aWhite) {
      score.aWins += 1
      score.aPoints += 1
    } else {
      score.bWins += 1
      score.bPoints += 1
    }
  }
  return score
}

/** 7.5 → "7½", 0.5 → "½". */
export function points(n: number): string {
  const whole = Math.floor(n)
  const half = n - whole >= 0.5
  return half ? `${whole === 0 ? '' : whole}½` : String(whole)
}

/** Broadcasts found for both players, newest first, at most `MAX_TOURS`. */
export function sharedTours(a: BroadcastEntry[], b: BroadcastEntry[]): string[] {
  const inB = new Set(b.map((e) => e.tour.id))
  const out: string[] = []
  for (const e of a) if (inB.has(e.tour.id) && !out.includes(e.tour.id)) out.push(e.tour.id)
  return out.slice(0, MAX_TOURS)
}

export const h2hKey = (a: H2HPlayer, b: H2HPlayer) => {
  const id = (p: H2HPlayer) => (p.fideId !== undefined ? String(p.fideId) : fold(shortName(p.name)))
  return `h2h:${[id(a), id(b)].sort().join(':')}`
}

/** A result is kept an hour, then rebuilt (most broadcasts it reads are cached at the edge). */
export const H2H_MAX_AGE = 60 * 60 * 1000

/** The kept result, if any (instant paint, offline). */
export async function keptHeadToHead(a: H2HPlayer, b: H2HPlayer): Promise<ProAnswer<ProPgnGame[]> | undefined> {
  const kept = await keptResult<{ pgns: string[] }>(h2hKey(a, b), H2H_MAX_AGE)
  if (!kept) return undefined
  return { ...kept, data: filterHeadToHead(kept.data.pgns.flatMap(parseProPgn), a, b) }
}

/** Searches, reads and filters; keeps the result. Throws ProUnavailable when nothing loads. */
export async function loadHeadToHead(a: H2HPlayer, b: H2HPlayer): Promise<ProAnswer<ProPgnGame[]>> {
  const kept = await keptHeadToHead(a, b)
  if (kept && !kept.stale) return kept
  try {
    const [sa, sb] = await Promise.all([ProApi.search(searchTerm(a.name)), ProApi.search(searchTerm(b.name))])
    const tours = sharedTours(sa.data, sb.data)
    const stale = sa.stale || sb.stale
    let missed = 0
    const games: ProPgnGame[] = []
    // One event at a time: Lichess rate-limits bursts of PGN exports.
    for (let i = 0; i < tours.length; i += 1) {
      const batch = await Promise.all(tours.slice(i, i + 1).map((id) => ProApi.tourPgn(id).catch(() => undefined)))
      for (const answer of batch) {
        if (!answer || answer.stale) missed += 1
        if (answer) games.push(...answer.data)
      }
    }
    const found = filterHeadToHead(games, a, b)
    // An event that didn't load this time is tried again next visit: only a full read is kept.
    if (missed === 0 && !stale) await keepResult(h2hKey(a, b), { pgns: found.map((g) => g.pgn) })
    const offline = stale || (tours.length > 0 && missed === tours.length)
    if (offline && kept && kept.data.length > found.length) return { ...kept, stale: true }
    return { data: found, fetched: Date.now(), stale: offline }
  } catch (e) {
    if (kept) return { ...kept, stale: true }
    throw e
  }
}
