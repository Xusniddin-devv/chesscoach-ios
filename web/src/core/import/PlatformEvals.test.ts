// Port of the PlatformEvalTests suite in Tests/ChessCoreTests/QuickAnalysisTests.swift.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { isNegativeClass } from '../analysis/MoveClass'
import { userAccuracy } from '../persistence/GameSnapshot'
import { FixtureHTTP } from '../testing/FixtureHTTP'
import { ChessComClient } from './ChessComClient'
import type { ImportedGame } from './ImportTypes'
import { LichessClient } from './LichessClient'
import { PGNImporter } from './PGNImport'

const fixture = (name: string): string => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')

const lichessGames = (): ImportedGame[] => LichessClient.parseNDJSON(fixture('lichess-games-evals.ndjson'), 20)

describe('PlatformEvalTests', () => {
  test('lichessEvalsAndAccuracyDecode', () => {
    const games = lichessGames()
    expect(games.length).toBe(4)
    expect(games[0].evals?.length).toBe(36)
    expect(games[0].accuracy).toEqual({ white: 62, black: 98, source: 'lichess' })
    expect(games[2].evals).toBeUndefined() // never analysed on Lichess
    expect(games[2].accuracy).toBeUndefined()
    expect(games[0].evals?.some((e) => e.best !== undefined && e.variation !== undefined)).toBe(true)
  })

  test('completeEvalsBecomeAQuickAnalysisMarkedLichess', () => {
    const games = lichessGames()
    const s = PGNImporter.snapshotFromGame(games[0], 'DrNykterstein', 'lichess')
    const a = s.analysis!
    expect(a).toBeDefined()
    expect(a.pass).toBe('quick')
    expect(a.evalSource).toBe('lichess')
    expect(a.verdicts.length).toBe(s.moves.length)
    expect(a.whiteWin.length).toBe(s.moves.length + 1)
    // Lichess judged one blunder in this game (Black's opponent, White): our rules agree it is bad.
    // Swift `max(by:)` keeps the first of equal maxima.
    const worst = a.verdicts.reduce((m, v) => (v.winDrop > m.winDrop ? v : m))
    expect(worst.mover).toBe('w')
    expect(isNegativeClass(worst.classification)).toBe(true)
    expect(s.platformAccuracy?.black).toBe(98)
    expect(userAccuracy(s)).toBe(98)
  })

  test('mateEndingGameMissesOnlyTheFinalEvalAndStillCounts', () => {
    const games = lichessGames()
    expect(games[1].evals?.length).toBe(48)
    const s = PGNImporter.snapshotFromGame(games[1], 'DrNykterstein', 'lichess')
    const a = s.analysis!
    expect(a).toBeDefined()
    expect(s.moves.length).toBe(49)
    expect(a.verdicts.length).toBe(49)
    expect(a.whiteWin[a.whiteWin.length - 1]).toBeGreaterThan(99) // White mated Black
  })

  test('incompleteEvalsAreIgnored', () => {
    const games = lichessGames()
    const s = PGNImporter.snapshotFromGame(games[3], 'DrNykterstein', 'lichess')
    expect(s.analysis).toBeUndefined()
    expect(s.platformAccuracy).toBeDefined() // the accuracy itself is still the platform's
    const none = PGNImporter.snapshotFromGame(games[2], 'DrNykterstein', 'lichess')
    expect(none.analysis).toBeUndefined()
    expect(none.platformAccuracy).toBeUndefined()
  })

  test('chessComAccuraciesComeWithReviewedGames', async () => {
    const http = new FixtureHTTP(fixture)
    const cc = 'https://api.chess.com/pub/player/hikaru'
    http.route(cc + '/games/archives', 'chesscom-archives.json')
    http.route(cc + '/games/2026/11', 'chesscom-games-2026-11.json')
    http.route(cc + '/games/2026/10', 'chesscom-games-2026-10.json')
    const games = await new ChessComClient(http).recentGames('hikaru', 3)
    expect(games.length).toBe(3)
    expect(games.every((g) => g.accuracy?.source === 'chesscom' && g.evals === undefined)).toBe(true)
    // The newest game (November's last) was reviewed: white 79.8, black 88.91.
    expect(games[0].accuracy).toEqual({ white: 79.8, black: 88.91, source: 'chesscom' })
  })
})
