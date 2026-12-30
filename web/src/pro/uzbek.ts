// Uzbek players: games of players from Uzbekistan (FIDE federation UZB) in the current and recent
// broadcasts. Candidate rounds: what's on now, recent broadcasts held in Uzbekistan, and the
// latest broadcast of each of the country's best-known players; their boards are read and the
// ones with a UZB player kept.
import { ProApi, keepResult, keptResult, type ProAnswer } from './api'
import { sortEntries, type BroadcastEntry, type ProGameRow, type ProRoundView, type ProTour } from './broadcast'

export const UZB = 'UZB'
/** Searched by name so their latest event shows even when it isn't in the top list. */
export const UZ_STARS = ['Sindarov', 'Abdusattorov', 'Yakubboev', 'Vokhidov'] as const
/** Most rounds read for one refresh. */
export const MAX_ROUNDS = 16

/** Rounds worth reading for Uzbek players, most promising first, no repeats. */
export function uzbekCandidates(top: { active: BroadcastEntry[]; past: BroadcastEntry[] }, stars: BroadcastEntry[][]): BroadcastEntry[] {
  const picked: BroadcastEntry[] = []
  const add = (e: BroadcastEntry | undefined) => {
    if (e && !picked.some((p) => p.round.id === e.round.id)) picked.push(e)
  }
  const inUzbekistan = (e: BroadcastEntry) => /uzbekistan|o[‘'ʻ]?zbekiston|tashkent|samarkand|nukus|bukhara/i.test(`${e.tour.location ?? ''} ${e.tour.name}`)
  for (const e of sortEntries(top.active).filter(inUzbekistan)) add(e)
  for (const list of stars) add(list[0])
  for (const e of top.past.filter(inUzbekistan).slice(0, 3)) add(e)
  for (const e of sortEntries(top.active).slice(0, 10)) add(e)
  return picked.slice(0, MAX_ROUNDS)
}

export interface UzbekGame {
  game: ProGameRow
  tour: ProTour
  roundName: string
  live: boolean
  startsAt?: number
}

export const hasUzbekPlayer = (g: ProGameRow) => g.white.fed === UZB || g.black.fed === UZB

/** Boards with a UZB player: live first, then elite events, then the strongest pairing. */
export function uzbekGames(rounds: ProRoundView[]): UzbekGame[] {
  const out: UzbekGame[] = []
  for (const r of rounds) {
    for (const game of r.games) {
      if (!hasUzbekPlayer(game)) continue
      out.push({ game, tour: r.tour, roundName: r.round.name, live: game.result === '*' && r.round.ongoing, startsAt: r.round.startsAt })
    }
  }
  const strength = (g: ProGameRow) => Math.max(g.white.rating ?? 0, g.black.rating ?? 0)
  return out.sort((a, b) => Number(b.live) - Number(a.live) || b.tour.tier - a.tour.tier || strength(b.game) - strength(a.game))
}

const KEY = 'uzbek'
export const UZBEK_MAX_AGE = 5 * 60 * 1000

export async function keptUzbek(): Promise<ProAnswer<UzbekGame[]> | undefined> {
  return keptResult<UzbekGame[]>(KEY, UZBEK_MAX_AGE)
}

/** Reads the candidate rounds (edge-cached) and keeps the result for five minutes. */
export async function loadUzbek(): Promise<ProAnswer<UzbekGame[]>> {
  const kept = await keptUzbek()
  if (kept && !kept.stale) return kept
  try {
    const [top, ...stars] = await Promise.all([ProApi.top(), ...UZ_STARS.map((n) => ProApi.search(n).catch(() => undefined))])
    let stale = top.stale || stars.some((s) => !s || s.stale)
    const candidates = uzbekCandidates(top.data, stars.map((s) => s?.data ?? []))
    const rounds: ProRoundView[] = []
    for (let i = 0; i < candidates.length; i += 4) {
      const batch = await Promise.all(candidates.slice(i, i + 4).map((e) => ProApi.round(e.round.id, !e.round.finished).catch(() => undefined)))
      for (const r of batch) {
        if (!r) stale = true
        else {
          stale ||= r.stale
          rounds.push(r.data)
        }
      }
    }
    const games = uzbekGames(rounds)
    await keepResult(KEY, games)
    return { data: games, fetched: Date.now(), stale }
  } catch (e) {
    if (kept) return { ...kept, stale: true }
    throw e
  }
}
