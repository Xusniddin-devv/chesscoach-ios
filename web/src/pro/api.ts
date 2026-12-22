// Pro games data through the worker's cached Lichess proxy (/api/pro, worker/pro.js). Every good
// answer is kept on this device (Dexie `proCache`), so a list seen once still shows offline,
// marked stale. Nothing here throws past `ProUnavailable` (offline with nothing kept) and
// `ProNotFound`.
import { getProCache, putProCache } from '../data/db'
import { parseFide, parseRound, parseSearch, parseStreamers, parseTop, parseTour, type BroadcastEntry, type FidePlayer, type LiveStreamer, type ProRoundView, type ProTourView } from './broadcast'
import { parseProPgn, type ProPgnGame } from './pgn'

export class ProUnavailable extends Error {
  constructor() {
    super('pro_unavailable')
    this.name = 'ProUnavailable'
  }
}

export class ProNotFound extends Error {
  constructor() {
    super('pro_not_found')
    this.name = 'ProNotFound'
  }
}

export interface ProAnswer<T> {
  data: T
  /** When this copy came from the network (epoch ms). */
  fetched: number
  /** True when the network failed and this is the last kept copy. */
  stale: boolean
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>
let fetcher: Fetcher = (url, init) => fetch(url, init)

/** Test hook. */
export function _setProFetcherForTests(f: Fetcher | undefined): void {
  fetcher = f ?? ((url, init) => fetch(url, init))
}

const inflight = new Map<string, Promise<ProAnswer<string>>>()

const SEC = 1000
const MIN = 60 * SEC

/**
 * The text at /api/pro/`path`: the kept copy while younger than `maxAge`, else the network, else
 * the kept copy marked stale.
 */
export function proText(path: string, maxAge: number): Promise<ProAnswer<string>> {
  const key = `${path}|${maxAge}`
  const running = inflight.get(key)
  if (running) return running
  const p = load(path, maxAge).finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

async function load(path: string, maxAge: number): Promise<ProAnswer<string>> {
  const row = await getProCache(path).catch(() => undefined)
  const now = Date.now()
  if (row && now - row.fetched < maxAge) return { data: row.body, fetched: row.fetched, stale: false }
  try {
    const res = await fetcher(`/api/pro/${path}`, { signal: AbortSignal.timeout(path.endsWith('.pgn') ? 30 * SEC : 12 * SEC) })
    // Without the worker (vite dev) the SPA fallback answers with the app's HTML.
    const html = (res.headers.get('content-type') ?? '').includes('text/html')
    if (res.ok && !html) {
      const text = await res.text()
      const stale = res.headers.get('x-pro-cache') === 'stale'
      await putProCache(path, text, now).catch(() => undefined)
      return { data: text, fetched: now, stale }
    }
    if (res.status === 404 && !html) throw new ProNotFound()
  } catch (e) {
    if (e instanceof ProNotFound) throw e
  }
  if (row) return { data: row.body, fetched: row.fetched, stale: true }
  throw new ProUnavailable()
}

/** The kept copy only (instant first paint), whatever its age. */
export async function proKept<T>(path: string, parse: (text: string) => T): Promise<ProAnswer<T> | undefined> {
  const row = await getProCache(path).catch(() => undefined)
  if (!row) return undefined
  try {
    return { data: parse(row.body), fetched: row.fetched, stale: true }
  } catch {
    return undefined
  }
}

const json = (text: string): unknown => JSON.parse(text)

async function get<T>(path: string, maxAge: number, parse: (text: string) => T): Promise<ProAnswer<T>> {
  const answer = await proText(path, maxAge)
  try {
    return { ...answer, data: parse(answer.data) }
  } catch {
    throw new ProUnavailable()
  }
}

export const paths = {
  top: 'top',
  search: (q: string) => `search?q=${encodeURIComponent(q.trim())}`,
  tour: (id: string) => `tour/${id}`,
  tourPgn: (id: string) => `tour/${id}.pgn`,
  round: (id: string) => `round/${id}`,
  roundPgn: (id: string) => `round/${id}.pgn`,
  streamers: 'streamers',
  fide: (q: string) => `fide?q=${encodeURIComponent(q.trim())}`,
}

export const parsers = {
  top: (text: string) => parseTop(json(text)),
  search: (text: string) => parseSearch(json(text)),
  tour: (text: string) => {
    const tour = parseTour(json(text))
    if (!tour) throw new ProUnavailable()
    return tour
  },
  round: (text: string) => {
    const round = parseRound(json(text))
    if (!round) throw new ProUnavailable()
    return round
  },
  pgn: (text: string) => parseProPgn(text),
  streamers: (text: string) => parseStreamers(json(text)),
  fide: (text: string) => parseFide(json(text)),
}

export const ProApi = {
  top: (): Promise<ProAnswer<ReturnType<typeof parseTop>>> => get(paths.top, MIN, parsers.top),
  search: (q: string): Promise<ProAnswer<BroadcastEntry[]>> => get(paths.search(q), 30 * MIN, parsers.search),
  tour: (id: string): Promise<ProAnswer<ProTourView>> => get(paths.tour(id), MIN, parsers.tour),
  tourPgn: (id: string, maxAge = 10 * MIN): Promise<ProAnswer<ProPgnGame[]>> => get(paths.tourPgn(id), maxAge, parsers.pgn),
  round: (id: string, live = true): Promise<ProAnswer<ProRoundView>> => get(paths.round(id), live ? 30 * SEC : 6 * 60 * MIN, parsers.round),
  roundPgn: (id: string, live = true): Promise<ProAnswer<ProPgnGame[]>> => get(paths.roundPgn(id), live ? 30 * SEC : 60 * MIN, parsers.pgn),
  streamers: (): Promise<ProAnswer<LiveStreamer[]>> => get(paths.streamers, MIN, parsers.streamers),
  fide: (q: string): Promise<ProAnswer<FidePlayer[]>> => get(paths.fide(q), 24 * 60 * MIN, parsers.fide),
}

/** Results built on device (head-to-head, Uzbek players) kept like the answers they came from. */
export async function keptResult<T>(key: string, maxAge: number): Promise<ProAnswer<T> | undefined> {
  const row = await getProCache(key).catch(() => undefined)
  if (!row) return undefined
  try {
    return { data: JSON.parse(row.body) as T, fetched: row.fetched, stale: Date.now() - row.fetched >= maxAge }
  } catch {
    return undefined
  }
}

export async function keepResult(key: string, value: unknown): Promise<void> {
  await putProCache(key, JSON.stringify(value)).catch(() => undefined)
}
