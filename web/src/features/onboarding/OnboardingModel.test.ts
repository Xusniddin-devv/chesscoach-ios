// The onboarding state machine against fixture clients: lookups on both sites, the import
// hand-over, the new-player questions and what `save()` writes.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { AnalysisQueueEvent } from '../../core/analysis/AnalysisQueue'
import { ChessComClient } from '../../core/import/ChessComClient'
import { ImportError, type GameImportClient, type ImportPlatform } from '../../core/import/ImportTypes'
import { FixtureHTTP } from '../../core/testing/FixtureHTTP'
import type { GameSnapshot } from '../../core/persistence/GameSnapshot'
import { OnboardingModel, type OnboardingBackground, type OnboardingStore } from './OnboardingModel'

const fixture = (name: string): string => readFileSync(new URL(`../../core/import/__fixtures__/${name}`, import.meta.url), 'utf8')
const cc = 'https://api.chess.com/pub/player/hikaru'

function chessCom(): ChessComClient {
  const http = new FixtureHTTP(fixture)
  http.route(cc, 'chesscom-player.json')
  http.route(cc + '/stats', 'chesscom-stats.json')
  http.route(cc + '/games/archives', 'chesscom-archives.json')
  http.route(cc + '/games/2026/11', 'chesscom-games-2026-11.json')
  http.route(cc + '/games/2026/10', 'chesscom-games-2026-10.json')
  http.status(cc + '/games/2026/09', 500)
  return new ChessComClient(http)
}

function failing(platform: ImportPlatform, error: ImportError): GameImportClient {
  return {
    platform,
    profile: () => Promise.reject(error),
    recentGames: () => Promise.reject(error),
  }
}

class FakeBackground implements OnboardingBackground {
  positionsRead = 0
  queued: GameSnapshot[] = []
  replanned = false
  stopped = false
  listen(_handler: (e: AnalysisQueueEvent) => void) {
    return () => {}
  }
  quick(games: GameSnapshot[]) {
    this.queued = games
  }
  stopAll() {
    this.stopped = true
  }
  replanWhenQuickDone() {
    this.replanned = true
  }
}

function memoryStore() {
  const saved: { profile?: Parameters<OnboardingStore['saveProfile']>[0]; games: GameSnapshot[]; plan: boolean; puzzleRating?: number } = { games: [], plan: false }
  const store: OnboardingStore = {
    saveProfile: async (p) => void (saved.profile = p),
    saveGames: async (g) => void (saved.games = g),
    savePlan: async () => void (saved.plan = true),
    savePrefs: async (p) => void (saved.puzzleRating = p.puzzleRating),
  }
  return { saved, store }
}

const until = async (cond: () => boolean, ms = 3000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}

function model(clients: Partial<Record<ImportPlatform, GameImportClient>>): OnboardingModel {
  const m = new OnboardingModel()
  m.debounceMs = 0
  m.timeScale = 0.01
  m.makeClient = (p) => clients[p] ?? failing(p, ImportError.userNotFound())
  return m
}

describe('OnboardingModel', () => {
  test('looks one name up on both sites and maps the errors', async () => {
    const m = model({ chesscom: chessCom(), lichess: failing('lichess', ImportError.rateLimited()) })
    m.go('find')
    m.setUsername('hikaru')
    expect(m.isSearching).toBe(true)
    await until(() => !m.isSearching)
    expect(m.foundProfiles.map((p) => p.platform)).toEqual(['chesscom'])
    expect(m.lookup('lichess')).toEqual({ kind: 'failed', message: 'Lichess asked us to slow down.' })

    m.setUsername('')
    expect(m.lookup('chesscom').kind).toBe('idle')
  })

  test('not found on either site', async () => {
    const m = model({})
    m.setUsername('nobody_here_123')
    await until(() => !m.isSearching)
    expect(m.lookup('chesscom').kind).toBe('notFound')
    expect(m.lookup('lichess').kind).toBe('notFound')
  })

  test('import lays the games out, hands over and reveals the platform rating', async () => {
    const m = model({ chesscom: chessCom() })
    const bg = new FakeBackground()
    m.background = bg
    m.go('find')
    m.setUsername('hikaru')
    await until(() => m.foundProfiles.length === 1)
    m.pick(m.foundProfiles[0])
    expect(m.step).toBe('importing')
    await until(() => m.step === 'reveal')
    expect(m.fetchedCount).toBeGreaterThan(0)
    expect(bg.queued.length).toBe(m.games.filter((g) => g.analysis === undefined).length)
    expect(m.report).toBeDefined()
    expect(m.rating).toBe(2838)
    expect(m.target).toBeGreaterThan(m.rating)

    const { saved, store } = memoryStore()
    m.buildPlan(new Set())
    await m.save(store)
    expect(saved.profile?.platform).toBe('chesscom')
    expect(saved.games.length).toBe(m.games.length)
    expect(saved.plan).toBe(true)
    expect(saved.puzzleRating).toBe(2300)
    expect(bg.replanned).toBe(true)
  })

  test('cancelling the import goes back and forgets the games', async () => {
    const m = model({ chesscom: chessCom() })
    m.background = new FakeBackground()
    m.go('find')
    m.setUsername('hikaru')
    await until(() => m.foundProfiles.length === 1)
    m.pick(m.foundProfiles[0])
    m.cancelImport()
    expect(m.step).toBe('find')
    expect(m.games).toEqual([])
  })

  test('new player: three answers, estimated rating, no games saved', async () => {
    const m = model({})
    m.go('find')
    m.startQuestions()
    expect(m.step).toBe('question-0')
    m.answer(0, 1)
    m.answer(1, 2)
    expect(m.step).toBe('question-2')
    m.answer(2, 0)
    expect(m.step).toBe('reveal')
    expect(m.rating).toBe(400 + 200 + 200)
    m.back()
    expect(m.step).toBe('question-2')

    const { saved, store } = memoryStore()
    await m.save(store)
    expect(saved.profile?.platform).toBe('')
    expect(saved.games).toEqual([])
    expect(saved.puzzleRating).toBe(800)
  })
})
