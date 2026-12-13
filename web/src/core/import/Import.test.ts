// Port of Tests/ChessCoreTests/ImportTests.swift.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { decodeSnapshot, encodeSnapshot, isImported, makeSnapshot } from '../persistence/GameSnapshot'
import { Rules, START_FEN } from '../rules/Rules'
import { FixtureHTTP } from '../testing/FixtureHTTP'
import { ChessComClient } from './ChessComClient'
import { currentRating, currentRatingKey, ImportError, isImportError } from './ImportTypes'
import { LichessClient } from './LichessClient'
import { PGNGame, PGNImporter, PGNImportFailure } from './PGNImport'

const fixture =(name: string): string => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')

const cc = 'https://api.chess.com/pub/player/hikaru'

function chessComRoutes(): FixtureHTTP {
  const http = new FixtureHTTP(fixture)
  http.route(cc, 'chesscom-player.json')
  http.route(cc + '/stats', 'chesscom-stats.json')
  http.route(cc + '/games/archives', 'chesscom-archives.json')
  http.route(cc + '/games/2026/11', 'chesscom-games-2026-11.json')
  http.route(cc + '/games/2026/10', 'chesscom-games-2026-10.json')
  http.status(cc + '/games/2026/09', 500)
  return http
}

async function expectImportError(p: Promise<unknown>, reason: ImportError['reason']) {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  )
  expect(isImportError(e, reason), `expected ImportError.${reason}, got ${String(e)}`).toBe(true)
}

const monthGames = (file: string): { pgn: string }[] => (JSON.parse(fixture(file)) as { games: { pgn: string }[] }).games

describe('ImportClientTests', () => {
  test('chessComProfileHasAvatarAndRapidFirst', async () => {
    const p = await new ChessComClient(chessComRoutes()).profile('Hikaru')
    expect(p.username).toBe('hikaru')
    expect(p.title).toBe('GM')
    expect(new URL(p.avatarURL!).host).toBe('images.chesscomfiles.com')
    expect(p.ratings.rapid).toBe(2838)
    expect(p.ratings.blitz).toBe(3442)
    expect(currentRating(p)).toBe(2838)
    expect(currentRatingKey(p)).toBe('rapid')
    // Games across every time control's record; the account's opening date.
    expect(p.gameCount).toBe(73 + 11 + 4 + 205 + 69 + 220 + 17389 + 2576 + 1202 + 36294 + 5577 + 4400)
    expect(p.joined?.getTime()).toBe(1389043258 * 1000)
  })

  test('chessComUnknownUserIsNotFound', async () => {
    await expectImportError(new ChessComClient(chessComRoutes()).profile('nobody_here'), 'userNotFound')
    await expectImportError(new ChessComClient(chessComRoutes()).profile('bad name/../x'), 'userNotFound')
  })

  test('chessComRateLimitSurfaces', async () => {
    const http = new FixtureHTTP(fixture)
    http.status(cc, 429)
    await expectImportError(new ChessComClient(http).profile('hikaru'), 'rateLimited')
  })

  test('chessComGamesNewestFirstAcrossMonthsUpToLimit', async () => {
    const http = chessComRoutes()
    let counter = 0
    const pgns = await new ChessComClient(http).recentGames('hikaru', 5, (n) => (counter = n))
    expect(pgns.length).toBe(5)
    expect(counter).toBe(5)
    // November's last game (newest) comes first.
    const first = PGNGame.parse(pgns[0].pgn)
    expect(first).toBeDefined()
    const november = monthGames('chesscom-games-2026-11.json')
    expect(first).toEqual(PGNGame.parse(november[november.length - 1].pgn))
    // The broken September archive was never needed.
    expect(http.requests.some(([u]) => u.endsWith('2026/09'))).toBe(false)
  })

  test('chessComSkipsABrokenMonth', async () => {
    const pgns = await new ChessComClient(chessComRoutes()).recentGames('hikaru', 20)
    expect(pgns.length).toBe(6)
  })

  test('lichessProfileAndNDJSONGames', async () => {
    const http = new FixtureHTTP(fixture)
    http.route('https://lichess.org/api/user/DrNykterstein', 'lichess-user.json')
    http.route(
      'https://lichess.org/api/games/user/DrNykterstein?max=12&moves=true&pgnInJson=true&clocks=false&evals=true&accuracy=true',
      'lichess-games.ndjson',
    )
    const client = new LichessClient(http)
    const p = await client.profile('DrNykterstein')
    expect(p.platform).toBe('lichess')
    expect(p.title).toBe('GM')
    // Rapid has no games on this account (Lichess still reports a provisional 2500): skipped.
    expect(p.ratings.rapid).toBeUndefined()
    expect(p.ratings.blitz).toBe(3194)
    expect(currentRating(p)).toBe(3194)
    expect(currentRatingKey(p)).toBe('blitz')
    expect(p.gameCount).toBe(10455)
    const pgns = await client.recentGames('DrNykterstein', 2)
    expect(pgns.length).toBe(2)
    expect(http.requests[http.requests.length - 1][1]).toBe('application/x-ndjson')
  })

  test('lichessUnknownUser', async () => {
    await expectImportError(new LichessClient(new FixtureHTTP(fixture)).profile('ghost'), 'userNotFound')
  })
})

function expectFailure(fn: () => unknown, failure: PGNImportFailure['failure']) {
  let caught: unknown
  try {
    fn()
  } catch (e) {
    caught = e
  }
  expect(caught).toBeInstanceOf(PGNImportFailure)
  expect((caught as PGNImportFailure).failure).toEqual(failure)
}

describe('PGNImportTests', () => {
  test('zeroDigitCastlingConverts', () => {
    const longFen = 'r3kbnr/pppqpppp/2n5/3p1b2/3P1B2/2N5/PPPQPPPP/R3KBNR w KQkq - 6 5'
    expect(PGNImporter.uci('0-0-0', longFen)).toBe('e1c1')
    const shortFen = 'rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
    expect(PGNImporter.uci('0-0', shortFen)).toBe('e1g1')
    expect(PGNImporter.uci('0-0+', shortFen)).toBe('e1g1')
  })

  test('tokensDropCommentsVariationsNAGsAndNumbers', () => {
    const text = '1. e4 {[%clk 0:03:00]} 1... e5 2.Nf3 (2. f4 exf4) Nc6 $1 3. Bb5 a6?! ; note\n'
    expect(PGNGame.tokens(text)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6?!'])
    expect(PGNGame.tokens('1. d4 d5 1/2-1/2')).toEqual(['d4', 'd5'])
  })

  test('chessComGameBecomesASnapshotFromTheUsersSide', () => {
    for (const g of monthGames('chesscom-games-2026-11.json')) {
      const s = PGNImporter.snapshot(g.pgn, 'HIKARU', 'chesscom')
      const pgn = PGNGame.parse(g.pgn)!
      expect(s.source === 'chesscom' && isImported(s)).toBe(true)
      expect(s.moves.length).toBe(pgn.sans.length)
      expect(Rules.fen(s.startFen, s.moves)).toBeDefined()
      const white = pgn.tags.White.toLowerCase() === 'hikaru'
      expect(s.userColor).toBe(white ? 'w' : 'b')
      expect(s.opponentName).toBe(pgn.tags[white ? 'Black' : 'White'])
      expect(s.opponentRating).toBe(Number(pgn.tags[white ? 'BlackElo' : 'WhiteElo']))
      expect(s.playerRatingUsed).toBe(Number(pgn.tags[white ? 'WhiteElo' : 'BlackElo']))
      expect(s.result).toBe(pgn.tags.Result)
      expect(s.externalURL?.startsWith('https://www.chess.com/game/')).toBe(true)
    }
  })

  test('lichessGameDateAndStableId', () => {
    const line = fixture('lichess-games.ndjson').split('\n')[0]
    const pgn = (JSON.parse(line) as { pgn: string }).pgn
    const a = PGNImporter.snapshot(pgn, 'drnykterstein', 'lichess')
    const b = PGNImporter.snapshot(pgn, 'drnykterstein', 'lichess')
    expect(a.id).toBe(b.id)
    expect(a.id).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/)
    expect(a.userColor).toBe('w')
    expect(a.result).toBe('1-0')
    expect(a.opponentName).toBe('Night-King96')
    expect([a.date.getUTCFullYear(), a.date.getUTCMonth() + 1, a.date.getUTCDate(), a.date.getUTCHours()]).toEqual([2026, 10, 14, 18])
  })

  test('someoneElsesGameIsRejected', () => {
    const pgn = '[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 e5 1-0'
    expectFailure(() => PGNImporter.snapshot(pgn, 'c', 'lichess'), { kind: 'notUsersGame' })
  })

  test('illegalMoveIsReportedWithPly', () => {
    const pgn = '[White "me"]\n[Black "b"]\n\n1. e4 e5 2. Ke3 1-0'
    expectFailure(() => PGNImporter.snapshot(pgn, 'me', 'lichess'), { kind: 'illegalMove', ply: 3, san: 'Ke3' })
  })

  test('castlingPromotionAndCustomStart', () => {
    const castle = '[White "me"]\n[Black "b"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 *'
    const c = PGNImporter.snapshot(castle, 'me', 'lichess')
    expect(c.moves[c.moves.length - 1]).toBe('g8f6')
    expect(c.moves[6]).toBe('e1g1')
    const promo = '[White "me"]\n[Black "b"]\n[SetUp "1"]\n[FEN "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. a8=Q+ *'
    const s = PGNImporter.snapshot(promo, 'me', 'lichess')
    expect(s.moves).toEqual(['a7a8q'])
    expect(s.startFen).toBe('4k3/P7/8/8/8/8/8/4K3 w - - 0 1')
  })

  test('importedFieldsSurviveEncodingAndOldDataDecodes', () => {
    const s = makeSnapshot({
      id: crypto.randomUUID(), date: new Date(0), botId: 'chesscom', userColor: 'b', mode: 'silent', startFen: START_FEN,
      moves: ['e2e4'], sans: ['e4'], result: '*', verdicts: [], analysisVersion: 1, playerRatingUsed: 900,
    })
    s.source = 'chesscom'
    s.opponentName = 'x'
    s.opponentRating = 1000
    s.externalURL = 'https://e'
    expect(decodeSnapshot(encodeSnapshot(s))).toEqual(s)
    s.source = undefined
    s.opponentName = undefined
    s.opponentRating = undefined
    s.externalURL = undefined
    expect(decodeSnapshot(encodeSnapshot(s)).source).toBeUndefined()
  })
})
