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

let calls: { url: string; init?: RequestInit }[]
let reply: (url: string) => Response | Promise<Response>
const fakeFetch = (async (url: string, init?: RequestInit) => {
  calls.push({ url, init })
  return reply(url)
}) as unknown as typeof fetch

const get = (path: string, cache: FakeCache) => handlePro(new Request(`https://chessc.test${path}`), undefined, { fetch: fakeFetch, cache })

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

describe('masters explorer', () => {
  const ITALIAN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3'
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
