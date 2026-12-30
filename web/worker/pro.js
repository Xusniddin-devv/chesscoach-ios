// GET /api/pro/*: a read-only, cached window on Lichess's public broadcast, streamer and FIDE
// APIs (free, no key). Every visitor shares one cached copy per edge location, so many players
// opening Pro games make a handful of calls to Lichess, not one each. Live data is kept for
// 30–60 s, finished rounds for hours. When Lichess is down or rate-limits us, the last good copy
// (kept a week) answers instead, marked `x-pro-cache: stale`.
//
// Lichess sits behind Cloudflare, and a worker reaches another Cloudflare site from one address
// shared by every worker there is (2a06:98c0:3600::103). Anonymous requests from it get few round
// and event answers a minute: 429 "Use an oauth token to get more requests per minute." So those
// two are asked as the account of the secret LICHESS_TOKEN (a personal API token with the
// study:read scope, which they need; wrangler.jsonc) and count against that account instead: 360
// in three minutes (lila's Limiters.scala, 2026-12). Every other request goes without it
// (TOKEN_KINDS). An answer Lichess was asked for says which way in `x-pro-lichess`: `token`,
// `anonymous` (no token set, or a request that never carries it), `token-refused` (Lichess
// answered 401 or 403, the request was made again without it). After a 429 the same kind of
// request is not sent for a minute, as Lichess asks; the last good copy answers meanwhile, else
// 503 with `retry-after`. The minute is kept per Cloudflare location, like the cache.
//
// Routes (ids are Lichess's 8-character broadcast ids):
//   /api/pro/top?page=1..3      broadcasts: active, upcoming, past
//   /api/pro/search?q=          broadcasts by name / players
//   /api/pro/tour/{id}          one broadcast and its rounds
//   /api/pro/tour/{id}.pgn      every game of a broadcast
//   /api/pro/round/{id}         one round's games (players, federations, results)
//   /api/pro/round/{id}.pgn     one round's games as PGN
//   /api/pro/streamers          Lichess streamers live now
//   /api/pro/fide?q=            FIDE player search
//   /api/pro/masters?fen=       Lichess masters opening explorer for one position (first 30 moves)
//   /api/pro/masters/pgn/{id}   one master game's PGN
//
// The masters explorer (explorer.lichess.org) is open to anonymous requests again since
// 2026-11-19 (it needed an OAuth token from March to November 2026); Lichess asks for one
// request at a time and about 20 a minute, so its answers are kept for days and a slow answer
// gives up after a few seconds (Review hides the card).

export const UPSTREAM = 'https://lichess.org'
export const EXPLORER = 'https://explorer.lichess.org'
/** Identifies the app to Lichess; no personal data. */
export const USER_AGENT = 'ChessC/1.0 (+https://chessc.uz)'
/** The last good copy of every answer, for when Lichess fails. */
export const STALE_S = 7 * 24 * 3600
/**
 * The kinds of request that carry the token: the two that Lichess counts per account when they
 * come with one. Nothing else does. The token's scope reads its account's private studies, and a
 * round's PGN address answers for any study id, so there it would hand them to whoever has an id.
 */
const TOKEN_KINDS = new Set(['tour', 'round'])
/** After a 429 that kind of request waits this long (https://lichess.org/page/api-tips). */
export const PAUSE_S = 60
/** On the stored fresh copy: the seconds it was stored for. */
const TTL_HEADER = 'x-pro-ttl'
/** JSON answers are small; a whole event's PGN can take a while to stream. */
const TIMEOUT_MS = 8000
const PGN_TIMEOUT_MS = 25000
/** The explorer is asked while Review is open: a short wait, then the card stays hidden. */
const EXPLORER_TIMEOUT_MS = 4000
const CACHE_ORIGIN = 'https://pro-cache.chessc.invalid'

const ID = /^[A-Za-z0-9]{8}$/
const JSON_TYPE = 'application/json'
const PGN_TYPE = 'application/x-chess-pgn'

const MIN = 60
const HOUR = 3600
const DAY = 24 * HOUR

/** Positions within the first 30 moves only (the explorer is about openings). */
const MAX_EXPLORER_MOVE = 30

/**
 * The FEN of a `masters?fen=` request, normalised (single spaces), or undefined when it isn't a
 * well-formed FEN of the opening.
 * @param {string | null} raw
 */
export function explorerFen(raw) {
  if (!raw) return undefined
  const fen = raw.trim().replace(/\s+/g, ' ')
  if (fen.length > 100) return undefined
  const parts = fen.split(' ')
  if (parts.length !== 6) return undefined
  const [placement, side, castling, ep, half, full] = parts
  const rows = placement.split('/')
  if (rows.length !== 8 || !rows.every((r) => /^[pnbrqkPNBRQK1-8]{1,8}$/.test(r))) return undefined
  if (side !== 'w' && side !== 'b') return undefined
  if (!/^(-|K?Q?k?q?)$/.test(castling) || castling === '') return undefined
  if (ep !== '-' && !/^[a-h][36]$/.test(ep)) return undefined
  if (!/^\d{1,3}$/.test(half) || !/^\d{1,3}$/.test(full)) return undefined
  if (Number(full) < 1 || Number(full) > MAX_EXPLORER_MOVE) return undefined
  return fen
}

const livePgn = (/** @type {string} */ body) => body.includes('[Result "*"]')

/** @param {string} body */
function roundTtl(body) {
  try {
    const round = JSON.parse(body).round ?? {}
    if (round.finished) return 6 * HOUR
    if (round.ongoing) return 30
    return 5 * MIN
  } catch {
    return MIN
  }
}

/**
 * @typedef {{ kind: string, upstream: string, accept: string, ttl: (body: string) => number, origin?: string, timeout?: number }} ProRoute
 * @param {URL} url
 * @returns {ProRoute | undefined}
 */
export function proRoute(url) {
  if (!url.pathname.startsWith('/api/pro/')) return undefined
  const path = url.pathname.slice('/api/pro/'.length)
  const q = url.searchParams
  const query = () => {
    const raw = (q.get('q') ?? '').trim().replace(/\s+/g, ' ')
    return raw.length >= 2 && raw.length <= 60 ? raw : undefined
  }
  if (path === 'top') {
    const page = Number(q.get('page') ?? '1')
    if (!Number.isInteger(page) || page < 1 || page > 3) return undefined
    return { kind: 'top', upstream: `/api/broadcast/top?page=${page}`, accept: JSON_TYPE, ttl: () => MIN }
  }
  if (path === 'search') {
    const term = query()
    if (!term) return undefined
    return { kind: 'search', upstream: `/api/broadcast/search?page=1&q=${encodeURIComponent(term)}`, accept: JSON_TYPE, ttl: () => 30 * MIN }
  }
  if (path === 'streamers') return { kind: 'streamers', upstream: '/api/streamer/live', accept: JSON_TYPE, ttl: () => MIN }
  if (path === 'fide') {
    const term = query()
    if (!term) return undefined
    return { kind: 'fide', upstream: `/api/fide/player?q=${encodeURIComponent(term)}`, accept: JSON_TYPE, ttl: () => 24 * HOUR }
  }
  if (path === 'masters') {
    const fen = explorerFen(q.get('fen'))
    if (!fen) return undefined
    return { kind: 'masters', origin: EXPLORER, upstream: `/masters?fen=${encodeURIComponent(fen)}&moves=10&topGames=4`, accept: JSON_TYPE, ttl: () => 7 * DAY, timeout: EXPLORER_TIMEOUT_MS }
  }
  const game = /^masters\/pgn\/([A-Za-z0-9]+)$/.exec(path)
  if (game) {
    if (!ID.test(game[1])) return undefined
    return { kind: 'masters-pgn', origin: EXPLORER, upstream: `/masters/pgn/${game[1]}`, accept: PGN_TYPE, ttl: () => 30 * DAY, timeout: EXPLORER_TIMEOUT_MS }
  }
  const m = /^(tour|round)\/([A-Za-z0-9]+)(\.pgn)?$/.exec(path)
  if (!m || !ID.test(m[2])) return undefined
  const [, kind, id, pgn] = m
  if (kind === 'tour') {
    return pgn
      ? { kind: 'tour-pgn', upstream: `/api/broadcast/${id}.pgn`, accept: PGN_TYPE, ttl: (b) => (livePgn(b) ? MIN : 6 * HOUR) }
      : { kind: 'tour', upstream: `/api/broadcast/${id}`, accept: JSON_TYPE, ttl: (b) => (b.includes('"ongoing":true') ? MIN : HOUR) }
  }
  return pgn
    ? { kind: 'round-pgn', upstream: `/api/broadcast/round/${id}.pgn`, accept: PGN_TYPE, ttl: (b) => (livePgn(b) ? 30 : HOUR) }
    : { kind: 'round', upstream: `/api/broadcast/-/-/${id}`, accept: JSON_TYPE, ttl: roundTtl }
}

/** The cache key: the route and its query, sorted, on a private origin. */
export function cacheKey(/** @type {URL} */ url, stale = false) {
  const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b))
  if (stale) params.push(['__stale', '1'])
  const search = new URLSearchParams(params).toString()
  return `${CACHE_ORIGIN}${url.pathname}${search ? `?${search}` : ''}`
}

/** @param {number} status @param {string} code @param {number} [retryAfter] seconds */
function error(status, code, retryAfter = 0) {
  /** @type {Record<string, string>} */
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  if (retryAfter > 0) headers['retry-after'] = String(retryAfter)
  return new Response(JSON.stringify({ error: code }), { status, headers })
}

/** @param {Response} res @param {string} state */
function marked(res, state) {
  const out = new Response(res.body, res)
  out.headers.set('x-pro-cache', state)
  return out
}

/**
 * A fresh copy from the cache. Cloudflare hands it back with the zone's Browser Cache TTL (four
 * hours) in place of the max-age it was stored with, and browsers and URLSession then keep a live
 * round that long. It leaves with the max-age it was stored with; its `age` header says how much
 * of that is used up. A copy stored before answers carried their lifetime is not to be kept.
 * @param {Response} hit
 */
function fromCache(hit) {
  const out = marked(hit, 'hit')
  const ttl = Number(out.headers.get(TTL_HEADER) ?? NaN)
  out.headers.set('cache-control', `public, max-age=${Number.isFinite(ttl) && ttl > 0 ? ttl : 0}`)
  out.headers.delete(TTL_HEADER)
  return out
}

/** Where the time of a kind's last refusal is kept. @param {string} kind */
const pauseKey = (kind) => `${CACHE_ORIGIN}/__pause/${kind}`

/**
 * One request to Lichess; undefined when it fails or times out. The token goes to lichess.org only.
 * @param {typeof fetch} doFetch @param {ProRoute} route @param {string | undefined} token
 */
async function ask(doFetch, route, token) {
  const origin = route.origin ?? UPSTREAM
  /** @type {Record<string, string>} */
  const headers = { 'user-agent': USER_AGENT, accept: route.accept }
  if (token && origin === UPSTREAM) headers.authorization = `Bearer ${token}`
  try {
    return await doFetch(origin + route.upstream, {
      headers,
      signal: AbortSignal.timeout(route.timeout ?? (route.accept === PGN_TYPE ? PGN_TIMEOUT_MS : TIMEOUT_MS)),
    })
  } catch {
    return undefined
  }
}

/**
 * @typedef {{ match: (key: string) => Promise<Response | undefined>, put: (key: string, res: Response) => Promise<void> }} ProCache
 * @typedef {{ fetch?: typeof fetch, cache?: ProCache, token?: string, now?: () => number }} ProDeps
 * @param {Request} request
 * @param {{ waitUntil?: (p: Promise<unknown>) => void } | undefined} ctx
 * @param {ProDeps} [deps]
 */
export async function handlePro(request, ctx, deps = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return error(405, 'method_not_allowed')
  const url = new URL(request.url)
  const route = proRoute(url)
  if (!route) return error(404, 'not_found')
  const doFetch = deps.fetch ?? fetch
  /** @type {ProCache | undefined} */
  const cache = deps.cache ?? /** @type {any} */ (globalThis).caches?.default
  const now = deps.now ?? Date.now
  const token = TOKEN_KINDS.has(route.kind) ? deps.token?.trim() || undefined : undefined
  const key = cacheKey(url)
  /** @param {Promise<unknown>} work */
  const settle = async (work) => {
    if (ctx?.waitUntil) ctx.waitUntil(work)
    else await work
  }

  const hit = await cache?.match(key).catch(() => undefined)
  if (hit) return fromCache(hit)

  // Seconds this kind of request still has to wait after Lichess refused one.
  const refused = await cache?.match(pauseKey(route.kind)).then((r) => r?.text()).catch(() => undefined)
  let wait = refused ? Math.ceil((Number(refused) + PAUSE_S * 1000 - now()) / 1000) : 0
  if (!(wait > 0 && wait <= PAUSE_S)) wait = 0

  let upstream
  let asked = token ? 'token' : 'anonymous'
  // Whether Lichess was asked for this request at all (not inside a quiet minute).
  const went = !wait
  /** An answer marked with how Lichess was asked for it. @param {Response} res */
  const said = (res) => {
    if (went) res.headers.set('x-pro-lichess', asked)
    return res
  }
  if (went) {
    upstream = await ask(doFetch, route, token)
    if (token && (upstream?.status === 401 || upstream?.status === 403)) {
      // Lichess doesn't know the token (401, revoked) or the token lacks the scope (403 "Missing
      // scope: study:read"): the anonymous allowance is better than nothing.
      await upstream.body?.cancel().catch(() => undefined)
      asked = 'token-refused'
      upstream = await ask(doFetch, route, undefined)
    }
    if (upstream?.status === 429) {
      wait = PAUSE_S
      if (cache) {
        const note = new Response(String(now()), { headers: { 'cache-control': `public, max-age=${PAUSE_S}` } })
        await settle(cache.put(pauseKey(route.kind), note).catch(() => undefined))
      }
    }
  }
  /** @type {string | undefined} */
  let body
  if (upstream?.ok) {
    try {
      body = await upstream.text()
    } catch {
      // Timed out mid-body: treated like a failed request.
    }
  }
  if (upstream?.ok && body !== undefined) {
    const ttl = route.ttl(body)
    const headers = {
      'content-type': `${route.accept}; charset=utf-8`,
      'access-control-allow-origin': '*',
    }
    const fresh = new Response(body, { headers: { ...headers, 'cache-control': `public, max-age=${ttl}` } })
    const keep = new Response(body, { headers: { ...headers, 'cache-control': `public, max-age=${STALE_S}` } })
    if (cache) {
      const timed = new Response(body, { headers: { ...headers, 'cache-control': `public, max-age=${ttl}`, [TTL_HEADER]: String(ttl) } })
      await settle(Promise.all([cache.put(key, timed), cache.put(cacheKey(url, true), keep)]).catch(() => undefined))
    }
    return said(marked(fresh, 'miss'))
  }
  if (upstream?.status === 404) return error(404, 'not_found')
  const stale = await cache?.match(cacheKey(url, true)).catch(() => undefined)
  if (stale) {
    const out = marked(stale, 'stale')
    out.headers.set('cache-control', 'no-store')
    return said(out)
  }
  return said(wait ? error(503, 'upstream', wait) : error(502, 'upstream'))
}
