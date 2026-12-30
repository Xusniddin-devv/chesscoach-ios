// The Pro games proxy against saved Lichess responses: routing, TTLs, the shared cache and the
// stale copy when Lichess fails. No network.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test } from 'vitest'
import { cacheKey, explorerFen, handlePro, proRoute, USER_AGENT } from './pro.js'

const fixture = (name: string) => readFileSync(join(__dirname, '../src/pro/__fixtures__', name), 'utf8')

class FakeCache {
  store = new Map<string, Response>()
  async match(key: string) {
    return this.store.get(key)?.clone()
  }
  async put(key: string, res: Response) {
    this.store.set(key, res.clone())
  }
}

/**
 * Cloudflare's cache as it answers on chessc.uz: a kept copy comes back with its age and with the
 * zone's Browser Cache TTL (4 hours) in place of the max-age it was stored with.
 */
class EdgeCache extends FakeCache {
  age = 0
  async match(key: string) {
    const kept = await super.match(key)
    if (!kept) return undefined
    const out = new Response(kept.body, kept)
    out.headers.set('cache-control', 'public, max-age=14400')
    out.headers.set('age', String(this.age))
    return out
  }
}

let calls: { url: string; init?: RequestInit }[]
let reply: (url: string, init?: RequestInit) => Response | Promise<Response>
const fakeFetch = (async (url: string, init?: RequestInit) => {
  calls.push({ url, init })
  return reply(url, init)
}) as unknown as typeof fetch

const get = (path: string, cache: FakeCache, more: { token?: string; now?: () => number } = {}) =>
  handlePro(new Request(`https://chessc.test${path}`), undefined, { fetch: fakeFetch, cache, ...more })

const sent = (call: { init?: RequestInit }) => new Headers(call.init?.headers)

beforeEach(() => {
  calls = []
  reply = () => new Response('{}', { status: 200 })
})

describe('proRoute', () => {
  const route = (path: string) => proRoute(new URL(`https://chessc.test${path}`))

  test('maps each route to its Lichess endpoint', () => {
    expect(route('/api/pro/top')?.upstream).toBe('/api/broadcast/top?page=1')
    expect(route('/api/pro/top?page=2')?.upstream).toBe('/api/broadcast/top?page=2')
    expect(route('/api/pro/search?q=Gukesh')?.upstream).toBe('/api/broadcast/search?page=1&q=Gukesh')
    expect(route('/api/pro/tour/qfkdt8mn')?.upstream).toBe('/api/broadcast/qfkdt8mn')
    expect(route('/api/pro/tour/qfkdt8mn.pgn')?.upstream).toBe('/api/broadcast/qfkdt8mn.pgn')
    expect(route('/api/pro/round/S4C6oJ1k')?.upstream).toBe('/api/broadcast/-/-/S4C6oJ1k')
    expect(route('/api/pro/round/S4C6oJ1k.pgn')?.upstream).toBe('/api/broadcast/round/S4C6oJ1k.pgn')
    expect(route('/api/pro/streamers')?.upstream).toBe('/api/streamer/live')
    expect(route('/api/pro/fide?q=sindarov')?.upstream).toBe('/api/fide/player?q=sindarov')
  })

  test('refuses anything else', () => {
    expect(route('/api/pro/top?page=9')).toBeUndefined()
    expect(route('/api/pro/search?q=a')).toBeUndefined()
    expect(route('/api/pro/search?q=' + 'x'.repeat(61))).toBeUndefined()
    expect(route('/api/pro/tour/../../x')).toBeUndefined()
    expect(route('/api/pro/round/short')).toBeUndefined()
    expect(route('/api/pro/users')).toBeUndefined()
  })

  test('keeps live data briefly and finished data for hours', () => {
    const ttl = (path: string, body: string) => route(path)!.ttl(body)
    expect(ttl('/api/pro/round/S4C6oJ1k', fixture('broadcast-round-wc13.json'))).toBe(6 * 3600)
    expect(ttl('/api/pro/round/S4C6oJ1k', JSON.stringify({ round: { ongoing: true } }))).toBe(30)
    expect(ttl('/api/pro/round/S4C6oJ1k.pgn', '[Result "*"]')).toBe(30)
    expect(ttl('/api/pro/round/S4C6oJ1k.pgn', fixture('broadcast-tour-wc.pgn'))).toBe(3600)
    expect(ttl('/api/pro/tour/qfkdt8mn.pgn', fixture('broadcast-tour-wc.pgn'))).toBe(6 * 3600)
    expect(ttl('/api/pro/tour/qfkdt8mn', fixture('broadcast-tour-wc.json'))).toBe(3600)
    expect(ttl('/api/pro/top', '{}')).toBe(60)
  })

  test('the cache key ignores query order', () => {
    expect(cacheKey(new URL('https://a/api/pro/top?b=1&a=2'))).toBe(cacheKey(new URL('https://b/api/pro/top?a=2&b=1')))
    expect(cacheKey(new URL('https://a/api/pro/top'), true)).toContain('__stale=1')
  })
})

describe('handlePro', () => {
  test('fetches once with our user agent, then answers from the cache', async () => {
    const cache = new FakeCache()
    reply = () => new Response(fixture('broadcast-round-wc13.json'), { status: 200 })
    const first = await get('/api/pro/round/S4C6oJ1k', cache)
    expect(first.status).toBe(200)
    expect(first.headers.get('x-pro-cache')).toBe('miss')
    expect(first.headers.get('cache-control')).toBe('public, max-age=21600')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://lichess.org/api/broadcast/-/-/S4C6oJ1k')
    expect(new Headers(calls[0].init?.headers).get('user-agent')).toBe(USER_AGENT)
    const second = await get('/api/pro/round/S4C6oJ1k', cache)
    expect(second.headers.get('x-pro-cache')).toBe('hit')
    expect((await second.json()).games[0].players[0].fed).toBe('UZB')
    expect(calls).toHaveLength(1)
  })

  test('a cached answer keeps the lifetime it was stored with, not the four hours the cache layer writes', async () => {
    const cache = new EdgeCache()
    reply = () => new Response(fixture('streamer-live.json'), { status: 200 })
    const first = await get('/api/pro/streamers', cache)
    expect(first.headers.get('cache-control')).toBe('public, max-age=60')
    cache.age = 17
    const second = await get('/api/pro/streamers', cache)
    expect(second.headers.get('x-pro-cache')).toBe('hit')
    // With `age: 17` a browser or URLSession keeps it 43 s more.
    expect(second.headers.get('cache-control')).toBe('public, max-age=60')
    expect(second.headers.get('age')).toBe('17')
    expect(second.headers.has('x-pro-ttl')).toBe(false)
  })

  test('a copy cached before answers carried their lifetime is not kept by the app at all', async () => {
    const cache = new EdgeCache()
    cache.store.set(
      cacheKey(new URL('https://chessc.test/api/pro/streamers')),
      new Response('[]', { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } }),
    )
    const res = await get('/api/pro/streamers', cache)
    expect(res.headers.get('x-pro-cache')).toBe('hit')
    expect(res.headers.get('cache-control')).toBe('public, max-age=0')
    expect(calls).toHaveLength(0)
  })

  test('serves the last good copy when Lichess rate-limits', async () => {
    const cache = new FakeCache()
    reply = () => new Response(fixture('streamer-live.json'), { status: 200 })
    await get('/api/pro/streamers', cache)
    // The fresh copy expired; only the stale one is left.
    cache.store.delete(cacheKey(new URL('https://chessc.test/api/pro/streamers')))
    reply = () => new Response('slow down', { status: 429 })
    const res = await get('/api/pro/streamers', cache)
    expect(res.status).toBe(200)
    expect(res.headers.get('x-pro-cache')).toBe('stale')
    expect(((await res.json()) as unknown[]).length).toBe(5)
  })

  test('no copy and Lichess down: an error the app can show as offline', async () => {
    reply = () => {
      throw new TypeError('network')
    }
    const res = await get('/api/pro/top', new FakeCache())
    expect(res.status).toBe(502)
    reply = () => new Response('', { status: 429 })
    expect((await get('/api/pro/top', new FakeCache())).status).toBe(503)
  })

  test('unknown routes and methods never reach Lichess', async () => {
    const cache = new FakeCache()
    expect((await get('/api/pro/account', cache)).status).toBe(404)
    const post = await handlePro(new Request('https://chessc.test/api/pro/top', { method: 'POST' }), undefined, { fetch: fakeFetch, cache })
    expect(post.status).toBe(405)
    expect(calls).toHaveLength(0)
  })
})

const ITALIAN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3'

// Lichess sees every Cloudflare worker as one address and gives anonymous requests from it few
// round and event answers a minute (429 "Use an oauth token to get more requests per minute.").
describe('the Lichess token', () => {
  const ROUND = fixture('broadcast-round-wc13.json')

  test('lichess.org is asked as the token account; the explorer never sees the token', async () => {
    reply = () => new Response(ROUND, { status: 200 })
    const res = await get('/api/pro/round/S4C6oJ1k', new FakeCache(), { token: 'lip_test' })
    expect(calls[0].url).toBe('https://lichess.org/api/broadcast/-/-/S4C6oJ1k')
    expect(sent(calls[0]).get('authorization')).toBe('Bearer lip_test')
    expect(res.headers.get('x-pro-lichess')).toBe('token')
    reply = () => new Response(fixture('masters-italian.json'), { status: 200 })
    const masters = await get(`/api/pro/masters?fen=${encodeURIComponent(ITALIAN)}`, new FakeCache(), { token: 'lip_test' })
    expect(calls[1].url.startsWith('https://explorer.lichess.org/')).toBe(true)
    expect(sent(calls[1]).has('authorization')).toBe(false)
    expect(masters.headers.get('x-pro-lichess')).toBe('anonymous')
  })

  // The token's scope reads its account's private studies, and a round's PGN address answers for
  // any study id: sent there, the token would hand those studies to whoever has an id.
  test('only round and event lookups carry the token', async () => {
    const withToken = (path: string) => get(path, new FakeCache(), { token: 'lip_test' })
    const tour = await withToken('/api/pro/tour/qfkdt8mn')
    expect(sent(calls[0]).get('authorization')).toBe('Bearer lip_test')
    expect(tour.headers.get('x-pro-lichess')).toBe('token')
    const without = [
      '/api/pro/round/S4C6oJ1k.pgn',
      '/api/pro/tour/qfkdt8mn.pgn',
      '/api/pro/top',
      '/api/pro/search?q=carlsen',
      '/api/pro/streamers',
      '/api/pro/fide?q=carlsen',
    ]
    for (const path of without) {
      calls = []
      const res = await withToken(path)
      expect(calls, path).toHaveLength(1)
      expect(calls[0].url.startsWith('https://lichess.org/'), path).toBe(true)
      expect(sent(calls[0]).has('authorization'), path).toBe(false)
      expect(res.headers.get('x-pro-lichess'), path).toBe('anonymous')
    }
  })

  test('without a token the request is anonymous', async () => {
    reply = () => new Response(ROUND, { status: 200 })
    const res = await get('/api/pro/round/S4C6oJ1k', new FakeCache())
    expect(sent(calls[0]).has('authorization')).toBe(false)
    expect(res.headers.get('x-pro-lichess')).toBe('anonymous')
    await get('/api/pro/round/S4C6oJ1k', new FakeCache(), { token: '  ' })
    expect(sent(calls[1]).has('authorization')).toBe(false)
  })

  test('a token Lichess no longer knows (401) is left out and the request made again', async () => {
    reply = (_url, init) =>
      new Headers(init?.headers).has('authorization')
        ? new Response('{"error":"No such token"}', { status: 401 })
        : new Response(ROUND, { status: 200 })
    const res = await get('/api/pro/round/S4C6oJ1k', new FakeCache(), { token: 'lip_gone' })
    expect(res.status).toBe(200)
    expect((await res.json()).games[0].players[0].fed).toBe('UZB')
    expect(calls).toHaveLength(2)
    expect(sent(calls[0]).get('authorization')).toBe('Bearer lip_gone')
    expect(sent(calls[1]).has('authorization')).toBe(false)
    expect(res.headers.get('x-pro-lichess')).toBe('token-refused')
  })

  // Round and event requests made with a token need its study:read scope, or Lichess answers 403.
  test('a token without the scope Lichess wants (403) is left out and the request made again', async () => {
    reply = (_url, init) =>
      new Headers(init?.headers).has('authorization')
        ? new Response('{"error":"Missing scope: study:read"}', { status: 403 })
        : new Response(ROUND, { status: 200 })
    const res = await get('/api/pro/round/S4C6oJ1k', new FakeCache(), { token: 'lip_noscope' })
    expect(res.status).toBe(200)
    expect((await res.json()).games[0].players[0].fed).toBe('UZB')
    expect(calls).toHaveLength(2)
    expect(sent(calls[0]).get('authorization')).toBe('Bearer lip_noscope')
    expect(sent(calls[1]).has('authorization')).toBe(false)
    expect(res.headers.get('x-pro-lichess')).toBe('token-refused')
  })
})

describe('a dead token shows from outside', () => {
  test('refused with the token, then refused without: the error still says the token was turned down', async () => {
    reply = (_url, init) =>
      new Headers(init?.headers).has('authorization')
        ? new Response('{"error":"No such token"}', { status: 401 })
        : new Response('{"error":"Use an oauth token to get more requests per minute."}', { status: 429 })
    const cache = new FakeCache()
    const res = await get('/api/pro/tour/qfkdt8mn', cache, { token: 'lip_gone', now: () => 1_700_000_000_000 })
    expect(res.status).toBe(503)
    expect(res.headers.get('x-pro-lichess')).toBe('token-refused')
    // Inside the quiet minute Lichess isn't asked, so there is nothing to say about the token.
    const waiting = await get('/api/pro/tour/AAAAbbbb', cache, { token: 'lip_gone', now: () => 1_700_000_005_000 })
    expect(waiting.status).toBe(503)
    expect(waiting.headers.has('x-pro-lichess')).toBe(false)
    expect(calls).toHaveLength(2)
  })

  test('the last good copy served after a refusal says how Lichess was asked', async () => {
    const cache = new FakeCache()
    reply = () => new Response(fixture('broadcast-round-wc13.json'), { status: 200 })
    await get('/api/pro/round/S4C6oJ1k', cache, { token: 'lip_test' })
    cache.store.delete(cacheKey(new URL('https://chessc.test/api/pro/round/S4C6oJ1k')))
    reply = () => new Response('', { status: 429 })
    const res = await get('/api/pro/round/S4C6oJ1k', cache, { token: 'lip_test' })
    expect(res.headers.get('x-pro-cache')).toBe('stale')
    expect(res.headers.get('x-pro-lichess')).toBe('token')
  })
})

describe('the quiet minute after a refusal', () => {
  const ROUND = fixture('broadcast-round-wc13.json')
  const REFUSAL = '{"error":"Use an oauth token to get more requests per minute."}'

  test('a refused kind of request is not sent again for a minute; other kinds are', async () => {
    const cache = new FakeCache()
    let clock = 1_700_000_000_000
    const now = () => clock
    reply = () => new Response(REFUSAL, { status: 429 })
    expect((await get('/api/pro/round/S4C6oJ1k', cache, { now })).status).toBe(503)
    expect(calls).toHaveLength(1)

    clock += 30_000
    const waiting = await get('/api/pro/round/AAAAbbbb', cache, { now })
    expect(waiting.status).toBe(503)
    expect(waiting.headers.get('retry-after')).toBe('30')
    expect(calls).toHaveLength(1)

    reply = () => new Response(fixture('streamer-live.json'), { status: 200 })
    expect((await get('/api/pro/streamers', cache, { now })).status).toBe(200)
    expect(calls).toHaveLength(2)

    clock += 30_000
    reply = () => new Response(ROUND, { status: 200 })
    const again = await get('/api/pro/round/AAAAbbbb', cache, { now })
    expect(again.status).toBe(200)
    expect(again.headers.get('x-pro-cache')).toBe('miss')
    expect(calls).toHaveLength(3)
  })

  test('the last good copy still answers during the minute, without asking Lichess', async () => {
    const cache = new FakeCache()
    let clock = 1_700_000_000_000
    const now = () => clock
    reply = () => new Response(ROUND, { status: 200 })
    await get('/api/pro/round/S4C6oJ1k', cache, { now })
    // The fresh copy expired; only the stale one is left.
    cache.store.delete(cacheKey(new URL('https://chessc.test/api/pro/round/S4C6oJ1k')))
    reply = () => new Response(REFUSAL, { status: 429 })
    expect((await get('/api/pro/round/AAAAbbbb', cache, { now })).status).toBe(503)
    const asked = calls.length

    clock += 10_000
    const res = await get('/api/pro/round/S4C6oJ1k', cache, { now })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-pro-cache')).toBe('stale')
    expect((await res.json()).games[0].players[0].fed).toBe('UZB')
    expect(calls).toHaveLength(asked)
  })

  test('the refusal itself tells the app when to try again', async () => {
    reply = () => new Response(REFUSAL, { status: 429 })
    const res = await get('/api/pro/top', new FakeCache(), { now: () => 1_700_000_000_000 })
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('60')
  })
})

describe('masters explorer', () => {
  const route = (path: string) => proRoute(new URL(`https://chessc.test${path}`))

  test('a position of the opening goes to explorer.lichess.org, kept a week', () => {
    const r = route(`/api/pro/masters?fen=${encodeURIComponent(ITALIAN)}`)!
    expect(r.origin).toBe('https://explorer.lichess.org')
    expect(r.upstream).toBe(`/masters?fen=${encodeURIComponent(ITALIAN)}&moves=10&topGames=4`)
    expect(r.ttl('{}')).toBe(7 * 24 * 3600)
    expect(r.timeout).toBe(4000)
    const game = route('/api/pro/masters/pgn/9fWPVa8k')!
    expect(game.upstream).toBe('/masters/pgn/9fWPVa8k')
    expect(game.accept).toBe('application/x-chess-pgn')
  })

  test('only well-formed FENs within the first 30 moves', () => {
    expect(explorerFen(`  ${ITALIAN.replace(/ /g, '   ')} `)).toBe(ITALIAN)
    expect(explorerFen(null)).toBeUndefined()
    expect(explorerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 31')).toBeUndefined()
    expect(explorerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1')).toBeUndefined()
    expect(explorerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNX w KQkq - 0 1')).toBeUndefined()
    expect(explorerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1')).toBeUndefined()
    expect(explorerFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e4 0 1')).toBeUndefined()
    expect(route('/api/pro/masters?fen=x')).toBeUndefined()
    expect(route('/api/pro/masters/pgn/../../x')).toBeUndefined()
    expect(route('/api/pro/masters/pgn/short')).toBeUndefined()
  })

  test('fetches the explorer once, then answers from the cache', async () => {
    const cache = new FakeCache()
    reply = () => new Response(fixture('masters-italian.json'), { status: 200 })
    const path = `/api/pro/masters?fen=${encodeURIComponent(ITALIAN)}`
    const first = await get(path, cache)
    expect(first.status).toBe(200)
    expect(calls[0].url.startsWith('https://explorer.lichess.org/masters?fen=')).toBe(true)
    expect(first.headers.get('cache-control')).toBe('public, max-age=604800')
    expect((await first.json()).moves[0].san).toBe('Bc5')
    const second = await get(path, cache)
    expect(second.headers.get('x-pro-cache')).toBe('hit')
    expect(calls).toHaveLength(1)
  })

  test('a slow or rate-limited explorer is an error the card hides on', async () => {
    reply = () => {
      throw new DOMException('timeout', 'TimeoutError')
    }
    const path = `/api/pro/masters?fen=${encodeURIComponent(ITALIAN)}`
    expect((await get(path, new FakeCache())).status).toBe(502)
    reply = () => new Response('', { status: 429 })
    expect((await get(path, new FakeCache())).status).toBe(503)
    expect(calls.every((c) => c.init?.signal instanceof AbortSignal)).toBe(true)
  })
})
