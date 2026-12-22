// Pro games on saved Lichess responses (src/pro/__fixtures__, fetched 2026-12-14): parsers, the
// broadcast PGN → snapshot path, head-to-head, Uzbek players, the daily GM guess, and pro games
// staying out of the user's record. No network.
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { decodeSnapshot, encodeSnapshot, isProGame } from '../core/persistence/GameSnapshot'
import { ChessDB, getGame, listGames, saveGame } from '../data/db'
import { displayName, parseFide, parseRound, parseSearch, parseStreamers, parseTop, parseTour, resultOf, shortName, sortEntries } from './broadcast'
import { _setProFetcherForTests, ProApi, ProUnavailable } from './api'
import { dayKey, pickDaily, ProGuessAllowance } from './daily'
import { filterHeadToHead, h2hKey, headToHeadScore, isPlayer, points, PRESET_GUKESH_SINDAROV, searchTerm, sharedTours } from './headToHead'
import { parseProPgn, proGameId, proSnapshot, splitPgn } from './pgn'
import { hasUzbekPlayer, uzbekCandidates, uzbekGames } from './uzbek'

const text = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8')
const json = (name: string) => JSON.parse(text(name)) as unknown

afterEach(() => _setProFetcherForTests(undefined))

describe('broadcast parsers', () => {
  test('top: live, then past', () => {
    const top = parseTop(json('broadcast-top.json'))
    expect(top.active).toHaveLength(6)
    expect(top.active[0].tour.name).toContain('U7-U17')
    expect(top.active[0].round).toMatchObject({ id: 'fbxRwKGt', name: 'Round 8', ongoing: true })
    expect(top.past[0].tour).toMatchObject({ id: '4TpVhDCO', location: 'Nukus, Uzbekistan', tier: 3 })
    expect(top.past[0].round.finished).toBe(true)
    expect(sortEntries(top.active)[0].round.ongoing).toBe(true)
  })

  test('search and tour', () => {
    const found = parseSearch(json('broadcast-search-gukesh.json'))
    expect(found[0].tour).toMatchObject({ id: 'qfkdt8mn', tier: 5, players: 'Gukesh Dommaraju vs Javokhir Sindarov' })
    const tour = parseTour(json('broadcast-tour-wc.json'))!
    expect(tour.rounds).toHaveLength(13)
    expect(tour.rounds[12]).toMatchObject({ id: 'S4C6oJ1k', name: 'Game 13', finished: true })
    expect(Object.keys(tour.photos).sort()).toEqual(['14205483', '46616543'])
    expect(parseTour({})).toBeUndefined()
  })

  test('round: players with federations, ratings and photos', () => {
    const round = parseRound(json('broadcast-round-wc13.json'))!
    expect(round.games).toHaveLength(1)
    const g = round.games[0]
    expect(g.white).toMatchObject({ name: 'Sindarov, Javokhir', fed: 'UZB', rating: 2782, title: 'GM', fideId: 14205483 })
    expect(g.white.photo).toMatch(/^https:\/\/image\.lichess\.org\//)
    expect(g.black.fed).toBe('IND')
    expect(g.result).toBe('1/2-1/2')
    const live = parseRound(json('broadcast-round-live.json'))!
    expect(live.games.filter((x) => x.result === '*')).toHaveLength(1)
  })

  test('results, names', () => {
    expect(resultOf('½-½')).toBe('1/2-1/2')
    expect(resultOf('*')).toBe('*')
    expect(resultOf(undefined)).toBe('*')
    expect(shortName('Sindarov, Javokhir')).toBe('Sindarov')
    expect(shortName('Gukesh D')).toBe('Gukesh')
    expect(displayName('Sindarov, Javokhir')).toBe('Javokhir Sindarov')
    expect(displayName('Gukesh D')).toBe('Gukesh D')
  })

  test('streamers: only Twitch and YouTube with a link', () => {
    const live = parseStreamers(json('streamer-live.json'))
    expect(live).toHaveLength(5)
    expect(live[0]).toMatchObject({ name: 'Arturblunder', title: 'CM', service: 'twitch', url: 'https://www.twitch.tv/arturblunder' })
    expect(live[3]).toMatchObject({ service: 'youtube' })
    expect(parseStreamers([{ id: 'x', stream: { service: 'kick' }, streamer: {} }])).toEqual([])
  })

  test('FIDE search', () => {
    const players = parseFide(json('fide-sindarov.json'))
    expect(players[0]).toMatchObject({ id: 14205483, name: 'Sindarov, Javokhir', fed: 'UZB', title: 'GM', standard: 2782 })
    expect(players[0].photo).toBeDefined()
    expect(players.length).toBe(7)
  })
})

describe('broadcast PGN', () => {
  const wc = parseProPgn(text('broadcast-tour-wc.pgn'))

  test('splits a tour into its games', () => {
    expect(splitPgn(text('broadcast-tour-wc.pgn'))).toHaveLength(13)
    expect(wc).toHaveLength(13)
    expect(wc[0]).toMatchObject({ gameId: 'j7pdr7s2', roundId: 'xLgOJ6cb', result: '1/2-1/2', event: 'FIDE World Chess Championship 2026', round: '1', roundName: 'Game 1' })
    expect(wc[0].white).toMatchObject({ name: 'Sindarov, Javokhir', fideId: 14205483, rating: 2782, title: 'GM' })
    expect(wc[0].plies).toBe(76)
    const live = parseProPgn(text('broadcast-round-live.pgn'))
    expect(live).toHaveLength(9)
    expect(live[0].roundId).toBe('fbxRwKGt')
  })

  test('a pro game becomes a snapshot named for both players', () => {
    const s = proSnapshot(wc[5], { side: 'b', tourId: 'qfkdt8mn', roundName: 'Game 6' })!
    expect(s.id).toBe(proGameId(wc[5].gameId))
    expect(isProGame(s)).toBe(true)
    expect(s.userColor).toBe('b')
    expect(s.result).toBe('0-1')
    expect(s.moves.length).toBe(wc[5].plies)
    expect(s.pro).toMatchObject({ event: 'FIDE World Chess Championship 2026', round: 'Game 6', tourId: 'qfkdt8mn', roundId: 'b0ACq4LF' })
    expect(s.pro?.black.name).toBe('Sindarov, Javokhir')
    expect(s.opponentName).toBe('Gukesh D')
    expect(s.externalURL).toMatch(/^https:\/\/lichess\.org\/broadcast\//)
    // Stored and read back: the players survive.
    expect(decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(s)))).pro).toEqual(s.pro)
  })

  test('a corrupt move gives no snapshot', () => {
    const bad = { ...wc[0], pgn: wc[0].pgn.replace('1. e4', '1. e5') }
    expect(proSnapshot(bad)).toBeUndefined()
  })
})

describe('pro games stay out of the record', () => {
  test('listGames leaves them out unless asked', async () => {
    const d = new ChessDB('pro-test')
    const s = proSnapshot(parseProPgn(text('broadcast-tour-wc.pgn'))[0])!
    await saveGame(s, d)
    expect(await listGames({}, d)).toEqual([])
    expect(await listGames({ excludeFreeplay: true }, d)).toEqual([])
    expect((await listGames({ includePro: true }, d)).map((g) => g.id)).toEqual([s.id])
    expect((await getGame(s.id, d))?.pro?.white.name).toBe('Sindarov, Javokhir')
  })
})

describe('head to head', () => {
  const [gukesh, sindarov] = PRESET_GUKESH_SINDAROV
  const wc = parseProPgn(text('broadcast-tour-wc.pgn'))
  const others = parseProPgn(text('broadcast-round-live.pgn'))

  test('keeps the games with both players, newest first, once each', () => {
    const found = filterHeadToHead([...others, ...wc, ...wc], gukesh, sindarov)
    expect(found).toHaveLength(13)
    expect(found[0].round).toBe('13')
    expect(found.at(-1)?.round).toBe('1')
    expect(filterHeadToHead(others, gukesh, sindarov)).toEqual([])
  })

  test('scores the match: Sindarov 7½ – 5½', () => {
    const score = headToHeadScore(filterHeadToHead(wc, gukesh, sindarov), sindarov)
    expect(score).toMatchObject({ aWins: 3, bWins: 1, draws: 9, ongoing: 0, aPoints: 7.5, bPoints: 5.5 })
    expect(points(score.aPoints)).toBe('7½')
    expect(points(0.5)).toBe('½')
    expect(points(4)).toBe('4')
  })

  test('matches by FIDE id, else by surname', () => {
    expect(isPlayer({ name: 'Gukesh D', fideId: 46616543 }, gukesh)).toBe(true)
    expect(isPlayer({ name: 'Gukesh D', fideId: 1 }, gukesh)).toBe(false)
    expect(isPlayer({ name: 'Sindarov,Javokhir' }, { name: 'Sindarov, J.' })).toBe(true)
    expect(searchTerm('Gukesh D')).toBe('Gukesh')
    expect(h2hKey(gukesh, sindarov)).toBe(h2hKey(sindarov, gukesh))
  })

  test('reads the broadcasts found for both', () => {
    const a = parseSearch(json('broadcast-search-gukesh.json'))
    const b = parseSearch(json('broadcast-search-sindarov.json'))
    const tours = sharedTours(a, b)
    expect(tours[0]).toBe('qfkdt8mn')
    expect(tours.every((id) => b.some((e) => e.tour.id === id))).toBe(true)
  })
})

describe('Uzbek players', () => {
  test('candidates: events in Uzbekistan and the stars first, no repeats', () => {
    const top = parseTop(json('broadcast-top.json'))
    const stars = [parseSearch(json('broadcast-search-sindarov.json'))]
    const picked = uzbekCandidates(top, stars)
    expect(picked[0].tour.id).toBe('qfkdt8mn')
    expect(picked.some((e) => e.tour.location === 'Nukus, Uzbekistan')).toBe(true)
    expect(new Set(picked.map((e) => e.round.id)).size).toBe(picked.length)
  })

  test('keeps boards with a UZB player, live first', () => {
    const live = parseRound(json('broadcast-round-live.json'))!
    live.round.ongoing = true
    const games = uzbekGames([parseRound(json('broadcast-round-wc13.json'))!, live])
    expect(games.length).toBeGreaterThan(1)
    expect(games.every((g) => hasUzbekPlayer(g.game))).toBe(true)
    expect(games[0].live).toBe(true)
    expect(games.find((g) => g.tour.id === 'qfkdt8mn')?.game.white.name).toBe('Sindarov, Javokhir')
  })
})

describe('daily GM guess', () => {
  const wc = parseProPgn(text('broadcast-tour-wc.pgn'))

  test('a decisive game, the winner to guess, the same all day', () => {
    const pick = pickDaily(wc, 20_000)!
    expect(['1-0', '0-1']).toContain(pick.game.result)
    expect(pick.side).toBe(pick.game.result === '1-0' ? 'w' : 'b')
    expect(pickDaily(wc, 20_000)!.game.gameId).toBe(pick.game.gameId)
    const days = new Set(Array.from({ length: 8 }, (_, i) => pickDaily(wc, 20_000 + i)!.game.gameId))
    expect(days.size).toBeGreaterThan(1)
    expect(pickDaily(wc.filter((g) => g.result === '1/2-1/2'), 1)).toBeUndefined()
  })

  test('free players: one pro game a day; Pro: any', () => {
    const now = new Date(2026, 11, 14, 10)
    const today = { day: dayKey(now), gameId: 'pro-a' }
    expect(ProGuessAllowance.canGuess('pro-a', false, now, { day: undefined, gameId: undefined })).toBe(true)
    expect(ProGuessAllowance.canGuess('pro-a', false, now, today)).toBe(true)
    expect(ProGuessAllowance.canGuess('pro-b', false, now, today)).toBe(false)
    expect(ProGuessAllowance.canGuess('pro-b', true, now, today)).toBe(true)
    expect(ProGuessAllowance.canGuess('pro-b', false, new Date(2026, 11, 15, 1), today)).toBe(true)
  })
})

describe('offline', () => {
  test('a kept answer shows when the network fails; nothing kept → unavailable', async () => {
    _setProFetcherForTests(async () => new Response(text('streamer-live.json'), { headers: { 'content-type': 'application/json' } }))
    expect((await ProApi.streamers()).data).toHaveLength(5)
    _setProFetcherForTests(async () => {
      throw new TypeError('offline')
    })
    const kept = await ProApi.tourPgn('qfkdt8mn').catch((e: unknown) => e)
    expect(kept).toBeInstanceOf(ProUnavailable)
  })

  test('the SPA page (no worker) is not data', async () => {
    _setProFetcherForTests(async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
    await expect(ProApi.fide('nobody here')).rejects.toBeInstanceOf(ProUnavailable)
  })
})
