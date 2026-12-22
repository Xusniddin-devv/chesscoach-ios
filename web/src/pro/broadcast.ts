// Lichess broadcast, streamer and FIDE responses (through /api/pro, worker/pro.js) → the few
// fields Pro games shows. Lenient like the platform importers: an entry missing what it needs
// is dropped, never the whole list.
import { isObj, optInt, optNum, optStr, type Obj } from '../core/import/ImportTypes'
import type { GameResult, ProSide } from '../core/persistence/GameSnapshot'

export interface ProTour {
  id: string
  name: string
  /** 5 = elite, 4 = high, 3 = normal. */
  tier: number
  /** Start (and end) in epoch ms. */
  dates: number[]
  image?: string
  location?: string
  /** Free text, e.g. "Gukesh Dommaraju vs Javokhir Sindarov". */
  players?: string
  timeControl?: string
  url?: string
}

export interface ProRound {
  id: string
  name: string
  ongoing: boolean
  finished: boolean
  startsAt?: number
  finishedAt?: number
}

/** A tour with one of its rounds (the current one in lists). */
export interface BroadcastEntry {
  tour: ProTour
  round: ProRound
  group?: string
}

export interface ProGameRow {
  /** Lichess's game id inside the round. */
  id: string
  roundId: string
  white: ProSide
  black: ProSide
  result: GameResult
  fen?: string
  lastMove?: string
}

export interface ProRoundView {
  tour: ProTour
  round: ProRound
  games: ProGameRow[]
}

export interface ProTourView {
  tour: ProTour
  rounds: ProRound[]
  defaultRoundId?: string
  /** Player photos by FIDE id. */
  photos: Record<string, string>
}

export interface LiveStreamer {
  id: string
  name: string
  title?: string
  /** What the stream is called right now. */
  status: string
  service: 'twitch' | 'youtube'
  url: string
  image?: string
  lang?: string
}

export interface FidePlayer {
  id: number
  name: string
  fed?: string
  title?: string
  standard?: number
  rapid?: number
  blitz?: number
  year?: number
  photo?: string
}

function tour(x: unknown): ProTour | undefined {
  if (!isObj(x)) return undefined
  const id = optStr(x.id)
  const name = optStr(x.name)
  if (!id || !name) return undefined
  const info = isObj(x.info) ? x.info : {}
  const dates = Array.isArray(x.dates) ? x.dates.filter((d): d is number => typeof d === 'number') : []
  return {
    id,
    name,
    tier: optInt(x.tier) ?? 3,
    dates,
    image: optStr(x.image),
    location: optStr(info.location),
    players: optStr(info.players),
    timeControl: optStr(info.tc),
    url: optStr(x.url),
  }
}

function round(x: unknown): ProRound | undefined {
  if (!isObj(x)) return undefined
  const id = optStr(x.id)
  const name = optStr(x.name)
  if (!id || !name) return undefined
  return {
    id,
    name,
    ongoing: x.ongoing === true,
    finished: x.finished === true,
    startsAt: optNum(x.startsAt),
    finishedAt: optNum(x.finishedAt),
  }
}

function entry(x: unknown): BroadcastEntry | undefined {
  if (!isObj(x)) return undefined
  const t = tour(x.tour)
  const r = round(x.round)
  if (!t || !r) return undefined
  return { tour: t, round: r, group: optStr(x.group) }
}

const entries = (list: unknown): BroadcastEntry[] => (Array.isArray(list) ? list.map(entry).filter((e) => e !== undefined) : [])
const pageResults = (x: unknown): unknown => (isObj(x) ? x.currentPageResults : x)

/** GET /api/broadcast/top: what's on now, soon, and lately. */
export function parseTop(json: unknown): { active: BroadcastEntry[]; upcoming: BroadcastEntry[]; past: BroadcastEntry[] } {
  if (!isObj(json)) return { active: [], upcoming: [], past: [] }
  return { active: entries(json.active), upcoming: entries(json.upcoming), past: entries(pageResults(json.past)) }
}

/** GET /api/broadcast/search: newest first. */
export function parseSearch(json: unknown): BroadcastEntry[] {
  return entries(pageResults(json))
}

/** GET /api/broadcast/{id}. */
export function parseTour(json: unknown): ProTourView | undefined {
  if (!isObj(json)) return undefined
  const t = tour(json.tour)
  if (!t) return undefined
  const rounds = Array.isArray(json.rounds) ? json.rounds.map(round).filter((r) => r !== undefined) : []
  return { tour: t, rounds, defaultRoundId: optStr(json.defaultRoundId), photos: photos(json) }
}

/** A broadcast status ("1-0", "½-½", "*") as a PGN result. */
export function resultOf(status: string | undefined): GameResult {
  switch (status) {
    case '1-0':
      return '1-0'
    case '0-1':
      return '0-1'
    case '½-½':
    case '1/2-1/2':
      return '1/2-1/2'
    default:
      return '*'
  }
}

function photos(json: Obj): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isObj(json.photos)) return out
  for (const [id, p] of Object.entries(json.photos)) {
    const url = isObj(p) ? optStr(p.small) : undefined
    if (url) out[id] = url
  }
  return out
}

function side(x: unknown, pics: Record<string, string>): ProSide | undefined {
  if (!isObj(x)) return undefined
  const name = optStr(x.name)
  if (!name) return undefined
  const fideId = optInt(x.fideId)
  return {
    name,
    title: optStr(x.title),
    rating: optInt(x.rating),
    fideId,
    fed: optStr(x.fed),
    photo: fideId !== undefined ? pics[String(fideId)] : undefined,
  }
}

/** GET /api/broadcast/-/-/{roundId}: the round's boards with players and results. */
export function parseRound(json: unknown): ProRoundView | undefined {
  if (!isObj(json)) return undefined
  const t = tour(json.tour)
  const r = round(json.round)
  if (!t || !r) return undefined
  const pics = photos(json)
  const games: ProGameRow[] = []
  for (const g of Array.isArray(json.games) ? json.games : []) {
    if (!isObj(g)) continue
    const id = optStr(g.id)
    const players = Array.isArray(g.players) ? g.players : []
    const white = side(players[0], pics)
    const black = side(players[1], pics)
    if (!id || !white || !black) continue
    games.push({ id, roundId: r.id, white, black, result: resultOf(optStr(g.status)), fen: optStr(g.fen), lastMove: optStr(g.lastMove) })
  }
  return { tour: t, round: r, games }
}

/** GET /api/streamer/live. */
export function parseStreamers(json: unknown): LiveStreamer[] {
  if (!Array.isArray(json)) return []
  const out: LiveStreamer[] = []
  for (const x of json) {
    if (!isObj(x) || !isObj(x.stream)) continue
    const id = optStr(x.id)
    const service = x.stream.service
    if (!id || (service !== 'twitch' && service !== 'youtube')) continue
    const streamer = isObj(x.streamer) ? x.streamer : {}
    const url = optStr(streamer[service])
    if (!url || !/^https:\/\//.test(url)) continue
    out.push({
      id,
      name: optStr(streamer.name) ?? optStr(x.name) ?? id,
      title: optStr(x.title),
      status: (optStr(x.stream.status) ?? '').replace(/\s+/g, ' ').trim(),
      service,
      url,
      image: optStr(streamer.image),
      lang: optStr(x.stream.lang),
    })
  }
  return out
}

/** GET /api/fide/player?q=. */
export function parseFide(json: unknown): FidePlayer[] {
  if (!Array.isArray(json)) return []
  const out: FidePlayer[] = []
  for (const x of json) {
    if (!isObj(x)) continue
    const id = optInt(x.id)
    const name = optStr(x.name)
    if (id === undefined || !name) continue
    out.push({
      id,
      name,
      fed: optStr(x.federation),
      title: optStr(x.title),
      standard: optInt(x.standard),
      rapid: optInt(x.rapid),
      blitz: optInt(x.blitz),
      year: optInt(x.year),
      photo: isObj(x.photo) ? optStr(x.photo.small) : undefined,
    })
  }
  return out
}

/** "Sindarov, Javokhir" → "Sindarov"; "Gukesh D" → "Gukesh". */
export function shortName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.includes(',')) return trimmed.split(',')[0].trim()
  return trimmed.split(/\s+/)[0] ?? trimmed
}

/** "Sindarov, Javokhir" → "Javokhir Sindarov"; names without a comma stay. */
export function displayName(name: string): string {
  const parts = name.split(',').map((p) => p.trim())
  return parts.length === 2 && parts[0] && parts[1] ? `${parts[1]} ${parts[0]}` : name.trim()
}

/** Live first, then the elite tiers, then the newest. */
export function sortEntries(list: BroadcastEntry[]): BroadcastEntry[] {
  return [...list].sort((a, b) => Number(b.round.ongoing) - Number(a.round.ongoing) || b.tour.tier - a.tour.tier || (b.round.startsAt ?? 0) - (a.round.startsAt ?? 0))
}
