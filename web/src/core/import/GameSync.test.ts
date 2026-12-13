// Port of Tests/ChessCoreTests/GameSyncTests.swift.
// Auto-sync of the linked account: only games newer than the newest stored one, newest first,
// stopping at the first game already stored. Fixtures: hikaru's chess.com archives
// (2026/09 broken, 2026/10, 2026/11) and DrNykterstein's Lichess NDJSON.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { GameSnapshot } from '../persistence/GameSnapshot'
import { FixtureHTTP } from '../testing/FixtureHTTP'
import { ChessComClient } from './ChessComClient'
import { GameSync, SyncSchedule } from './GameSync'
import { ImportError, isImportError } from './ImportTypes'
import { LichessClient } from './LichessClient'
import { PGNImporter } from './PGNImport'

const fixture = (name: string): string => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')

const cc = 'https://api.chess.com/pub/player/hikaru'

function chessCom(): FixtureHTTP {
  const http = new FixtureHTTP(fixture)
  http.route(cc + '/games/archives', 'chesscom-archives.json')
  http.route(cc + '/games/2026/11', 'chesscom-games-2026-11.json')
  http.route(cc + '/games/2026/10', 'chesscom-games-2026-10.json')
  http.status(cc + '/games/2026/09', 500)
  return http
}

/** The stored snapshots of a month file's games (oldest first, as the file lists them). */
function stored(file: string): GameSnapshot[] {
  return (JSON.parse(fixture(file)) as { games: { pgn: string }[] }).games.map((g) => PGNImporter.snapshot(g.pgn, 'hikaru', 'chesscom'))
}

function lichessStored(): GameSnapshot[] {
  return fixture('lichess-games.ndjson')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => PGNImporter.snapshot((JSON.parse(l) as { pgn: string }).pgn, 'drnykterstein', 'lichess'))
}

const requested = (http: FixtureHTTP) => http.requests.map(([u]) => u)

describe('GameSyncTests', () => {
  // MARK: chess.com

  test('chessComFirstSyncIsTheRecentGames', async () => {
    const result = await GameSync.newGames(new ChessComClient(chessCom()), 'hikaru', [])
    expect(result.length).toBe(6) // the broken September archive is skipped
    const dates = result.map((s) => s.date.getTime())
    expect(dates).toEqual([...dates].sort((a, b) => b - a))
  })

  test('chessComFetchesOnlyFromTheLastSyncedMonthAndStopsAtAKnownGame', async () => {
    const http = chessCom()
    const november = stored('chesscom-games-2026-11.json')
    // The oldest November game is the newest stored one.
    const result = await GameSync.newGames(new ChessComClient(http), 'hikaru', [november[0]])
    expect(result.map((s) => s.id)).toEqual([november[2].id, november[1].id])
    expect(result.every((s) => s.source === 'chesscom' && s.opponentName === 'WiktorGolis')).toBe(true)
    expect(requested(http)).not.toContain(cc + '/games/2026/10')
    expect(requested(http)).not.toContain(cc + '/games/2026/09')
  })

  test('chessComNothingNewMeansOneMonthAndNoGames', async () => {
    const http = chessCom()
    const november = stored('chesscom-games-2026-11.json')
    const result = await GameSync.newGames(new ChessComClient(http), 'hikaru', november)
    expect(result).toEqual([])
    expect(requested(http)).toEqual([cc + '/games/archives', cc + '/games/2026/11'])
  })

  test('chessComCursorInAnEarlierMonthReadsForwardFromIt', async () => {
    const http = chessCom()
    const october = stored('chesscom-games-2026-10.json')
    // Cursor in October (by month URL): November and October are read, September is not.
    const newest = { ...october[2], date: new Date('2026-10-31T23:00:00Z') }
    const result = await GameSync.newGames(new ChessComClient(http), 'hikaru', [newest])
    // Stops at the stored game (same id) inside October.
    expect(result.length).toBe(3)
    expect(result.some((s) => s.id === newest.id)).toBe(false)
    expect(requested(http)).toContain(cc + '/games/2026/10')
    expect(requested(http)).not.toContain(cc + '/games/2026/09')
  })

  test('otherPlatformsGamesDoNotMoveTheCursor', async () => {
    const result = await GameSync.newGames(new ChessComClient(chessCom()), 'hikaru', lichessStored())
    expect(result.length).toBe(6)
  })

  test('cursorIsTheNewestStoredGameOfThatPlatform', () => {
    const november = stored('chesscom-games-2026-11.json')
    const lichess = lichessStored()
    const cursor = GameSync.cursor('chesscom', [...november, ...lichess])
    expect(cursor?.getTime()).toBe(Math.max(...november.map((s) => s.date.getTime())))
    expect(GameSync.cursor('lichess', november)).toBeUndefined()
  })

  // MARK: Lichess

  test('lichessAsksSinceTheCursorAndStopsAtAKnownGame', async () => {
    const all = lichessStored() // newest first
    const known = all[2]
    const since = Math.trunc(known.date.getTime() / 1000) * 1000
    const http = new FixtureHTTP(fixture)
    http.route(
      `https://lichess.org/api/games/user/DrNykterstein?since=${since}&max=${GameSync.limit}&moves=true&pgnInJson=true&clocks=false&evals=true&accuracy=true`,
      'lichess-games.ndjson',
    )
    const result = await GameSync.newGames(new LichessClient(http), 'DrNykterstein', [known])
    expect(result.map((s) => s.id)).toEqual([all[0].id, all[1].id])
    expect(http.requests[http.requests.length - 1][1]).toBe('application/x-ndjson')
  })

  test('lichessFirstSyncHasNoSince', async () => {
    const http = new FixtureHTTP(fixture)
    http.route(
      `https://lichess.org/api/games/user/DrNykterstein?max=${GameSync.limit + 10}&moves=true&pgnInJson=true&clocks=false&evals=true&accuracy=true`,
      'lichess-games.ndjson',
    )
    const result = await GameSync.newGames(new LichessClient(http), 'DrNykterstein', [])
    expect(result.length).toBe(3)
  })

  test('rateLimitSurfacesForBackoff', async () => {
    const http = new FixtureHTTP(fixture)
    http.status(cc + '/games/archives', 429)
    const november = stored('chesscom-games-2026-11.json')
    const e = await GameSync.newGames(new ChessComClient(http), 'hikaru', november).then(
      () => undefined,
      (err: unknown) => err,
    )
    expect(isImportError(e, 'rateLimited')).toBe(true)
  })

  // MARK: Schedule

  test('scheduleThrottlesAndBacksOff', () => {
    const t0 = new Date(1_800_000_000 * 1000)
    const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000)
    let s = SyncSchedule.make()
    expect(SyncSchedule.isDue(s, t0, false)).toBe(true)
    s = SyncSchedule.started(s, t0)
    s = SyncSchedule.succeeded(s, t0)
    expect(SyncSchedule.isDue(s, at(10 * 60), false)).toBe(false)
    expect(SyncSchedule.isDue(s, at(10 * 60), true)).toBe(true) // pull to refresh
    expect(SyncSchedule.isDue(s, at(15 * 60), false)).toBe(true)

    // 429 / offline: 15 min, then 30, 60 ... capped at 6 h; even a pull waits it out.
    s = SyncSchedule.started(s, t0)
    s = SyncSchedule.failed(s, t0, ImportError.rateLimited())
    expect(SyncSchedule.isDue(s, at(14 * 60), true)).toBe(false)
    expect(SyncSchedule.isDue(s, at(15 * 60), false)).toBe(true)
    s = SyncSchedule.failed(s, t0, ImportError.network())
    expect(s.retryAfter?.getTime()).toBe(at(30 * 60).getTime())
    for (let i = 0; i < 10; i++) s = SyncSchedule.failed(s, t0, ImportError.network())
    expect(s.retryAfter?.getTime()).toBe(at(SyncSchedule.maxBackoff).getTime())
    s = SyncSchedule.succeeded(s, t0)
    expect(s.failures).toBe(0)
    expect(s.retryAfter).toBeUndefined()
  })

  test('scheduleRoundTripsThroughDefaultsData', () => {
    const s = SyncSchedule.failed(SyncSchedule.make(), new Date(1_800_000_000 * 1000), ImportError.rateLimited())
    const back = SyncSchedule.decode(JSON.parse(JSON.stringify(SyncSchedule.encode(s))))
    expect(back).toEqual(s)
  })
})
