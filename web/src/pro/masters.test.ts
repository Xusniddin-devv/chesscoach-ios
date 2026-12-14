// The masters explorer on saved answers (src/pro/__fixtures__/masters-*, fetched 2026-12-14):
// parsing, the card's numbers, the sample game and opening it as a pro game. No network.
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { isProGame } from '../core/persistence/GameSnapshot'
import { Rules, START_FEN } from '../core/rules/Rules'
import { getGame, listGames } from '../data/db'
import { _setProFetcherForTests } from './api'
import { gameTitle, mastersAt, mastersPath, moveNumberOf, parseMasters, plyAfter, sampleGame, shareOf, storeMasterGame } from './masters'

const text = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8')
const json = (name: string) => JSON.parse(text(name)) as unknown
const ITALIAN = Rules.fen(START_FEN, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'])!

afterEach(() => _setProFetcherForTests(undefined))

describe('parseMasters', () => {
  test('moves most played first, with counts and the top games', () => {
    const p = parseMasters(json('masters-italian.json'))
    expect(p.total).toBe(15045 + 24281 + 11931)
    expect(p.moves.map((m) => m.san).slice(0, 3)).toEqual(['Bc5', 'Nf6', 'Be7'])
    expect(p.moves[0]).toMatchObject({ uci: 'f8c5', games: 7272 + 13710 + 5915, averageRating: 2417 })
    expect(p.opening).toEqual({ eco: 'C50', name: 'Italian Game' })
    expect(p.topGames[0]).toMatchObject({ id: '9fWPVa8k', winner: 'b', year: 2020, uci: 'f8c5' })
    expect(p.topGames[0].black).toEqual({ name: 'Carlsen, Magnus', rating: 2863 })
    expect(shareOf(p, 'f8c5')).toBe(52)
    expect(shareOf(p, 'h7h5')).toBe(0)
  })

  test('a rare position: one game, its sample game sits on the move', () => {
    const p = parseMasters(json('masters-rare.json'))
    expect(p.total).toBe(1)
    expect(p.moves[0].game).toMatchObject({ id: 'l2HoHeIT', year: 1996 })
    expect(p.moves[0].game?.winner).toBeUndefined()
    expect(sampleGame(p)?.id).toBe('l2HoHeIT')
    expect(p.opening).toBeUndefined()
  })

  test('untrusted fields are dropped, not thrown on', () => {
    const p = parseMasters({
      white: 'x',
      moves: [
        { uci: 'e2e4', san: 'e4', white: 3, draws: 1, black: 0 },
        { uci: 'javascript:', san: 'x', white: 9 },
        { uci: 'd2d4', san: 'd4', white: 0, draws: 0, black: 0 },
        { uci: 'g1f3', san: 'Nf3', white: -5, draws: 7, black: 1, game: { id: '<script>', white: {}, black: {} } },
      ],
      topGames: [null, { id: 'abcdEFGH', white: { name: 'A' }, black: { name: '' } }],
      opening: { eco: 1 },
    })
    expect(p.moves.map((m) => m.san)).toEqual(['Nf3', 'e4'])
    expect(p.moves[0].game).toBeUndefined()
    expect(p.total).toBe(12)
    expect(p.topGames).toEqual([])
    expect(() => parseMasters([])).toThrow()
  })

  test('sample game prefers the top move, titles use family names', () => {
    const p = parseMasters(json('masters-italian.json'))
    const g = sampleGame(p)!
    expect(gameTitle(g)).toBe('Caruana – Carlsen · 2020')
  })
})

describe('mastersAt', () => {
  test('asks the worker for the normalised FEN and reads the answer', async () => {
    const urls: string[] = []
    _setProFetcherForTests(async (url) => {
      urls.push(url)
      return new Response(text('masters-italian.json'), { headers: { 'content-type': 'application/json' } })
    })
    const p = await mastersAt(ITALIAN.replace(' ', '  '))
    expect(p?.moves[0].san).toBe('Bc5')
    expect(urls[0]).toBe(`/api/pro/${mastersPath(ITALIAN)}`)
    expect(urls[0]).toContain('fen=r1bqkbnr%2Fpppp1ppp')
  })

  test('past move 20, offline or no moves: nothing, never an error', async () => {
    let asked = 0
    _setProFetcherForTests(async () => {
      asked++
      throw new TypeError('offline')
    })
    expect(moveNumberOf('8/8/8/8/8/8/8/K6k w - - 0 21')).toBe(21)
    expect(await mastersAt('8/8/8/8/8/8/8/K6k w - - 0 21')).toBeUndefined()
    expect(asked).toBe(0)
    expect(await mastersAt(Rules.fen(START_FEN, ['g2g4', 'h7h5'])!)).toBeUndefined()
    expect(asked).toBe(1)
    _setProFetcherForTests(async () => new Response('{"white":0,"draws":0,"black":0,"moves":[],"topGames":[]}', { headers: { 'content-type': 'application/json' } }))
    expect(await mastersAt(Rules.fen(START_FEN, ['g2g4', 'h7h6'])!)).toBeUndefined()
  })
})

describe('a master game in Review', () => {
  test('stored once as a pro game, kept out of the record, opened after the position', async () => {
    let asked = 0
    _setProFetcherForTests(async (url) => {
      asked++
      expect(url).toBe('/api/pro/masters/pgn/9fWPVa8k')
      return new Response(text('masters-game.pgn'), { headers: { 'content-type': 'application/x-chess-pgn' } })
    })
    const ref = sampleGame(parseMasters(json('masters-italian.json')))!
    const id = await storeMasterGame(ref, 'b')
    expect(id).toBe('pro-9fWPVa8k')
    const game = (await getGame(id!))!
    expect(isProGame(game)).toBe(true)
    expect(game.userColor).toBe('b')
    expect(game.pro).toMatchObject({ event: 'Chessable Masters Final', gameId: '9fWPVa8k' })
    expect(game.pro?.black.name).toBe('Carlsen, Magnus')
    expect(game.result).toBe('0-1')
    expect(await listGames()).toEqual([])
    expect(plyAfter(game.startFen, game.moves, ITALIAN)).toBe(6)
    expect(plyAfter(game.startFen, game.moves, '8/8/8/8/8/8/8/K6k w - - 0 1')).toBe(0)
    expect(await storeMasterGame(ref, 'b')).toBe(id)
    expect(asked).toBe(1)
  })
})
