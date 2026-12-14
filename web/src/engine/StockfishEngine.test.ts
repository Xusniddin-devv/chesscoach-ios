// Runs the real Stockfish 18 lite WASM (the npm build, under Node) through StockfishEngine.
// Mirrors StockfishKitTests/StockfishEngineTests.swift.
import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'
import { EngineCancelled, EngineYielded, type AnalysisRequest } from '../core/engine/EngineTypes'
import { Rules } from '../core/rules/Rules'
import { StockfishEngine, type EngineChannel } from './StockfishEngine'

interface NodeEngine {
  sendCommand(cmd: string): void
  listener?: (line: string) => void
}

const require = createRequire(import.meta.url)
const initEngine = require('stockfish') as (flavor: string) => Promise<NodeEngine>

// The npm build's factory can only be instantiated once per process, so a "restart" hands the
// same WASM instance to a fresh channel (the engine's own state handling is what is tested).
let instance: Promise<NodeEngine> | undefined

async function nodeChannel(): Promise<EngineChannel> {
  instance ??= initEngine('lite-single')
  const engine = await instance
  let listener: (line: string) => void = () => {}
  let alive = true
  engine.listener = (line) => {
    if (alive) listener(line)
  }
  return {
    // `quit` would exit the Node process; a dropped channel is simply ignored.
    send: (cmd) => {
      if (alive && cmd !== 'quit') engine.sendCommand(cmd)
    },
    onLine: (l) => {
      listener = l
    },
    onError: () => {},
    terminate: () => {
      alive = false
    },
  }
}

const e = new StockfishEngine(nodeChannel)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const req = (startFen: string, moves: string[], depth: number, multiPV: number, nodes?: number): AnalysisRequest => ({ startFen, moves, depth, multiPV, nodes })
const backRank = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'

describe('StockfishEngine (real WASM)', { timeout: 30_000 }, () => {
  test('concurrentAnalysesDoNotCross', async () => {
    const [rx, ry] = await Promise.all([e.analyze(req(backRank, [], 10, 1)), e.analyze(req(Rules.startFen, [], 10, 1))])
    expect(rx.bestMove).toBe('d1d8')
    expect(rx.lines[0].score.mate).toBe(1)
    expect(Rules.apply(ry.bestMove, Rules.startFen)).toBeDefined()
  })

  test('identicalRequestIsServedFromCache', async () => {
    const r = req(Rules.startFen, ['e2e4'], 8, 2)
    const before = e.searchCount
    const first = await e.analyze(r)
    const second = await e.analyze(r)
    expect(e.searchCount).toBe(before + 1)
    expect(first).toEqual(second)
    expect(first.lines.map((l) => l.multipv)).toEqual([1, 2])
  })

  test('terminalPositionReturnsNoMove', async () => {
    const r = await e.analyze(req('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', [], 6, 2))
    expect(r.bestMove).toBe('')
  })

  test('restartRecoversAfterQuit', async () => {
    await e.analyze(req(Rules.startFen, [], 4, 1))
    await e.restart()
    const before = e.searchCount
    expect((await e.analyze(req(Rules.startFen, [], 4, 1))).bestMove).not.toBe('')
    expect(e.searchCount).toBe(before + 1)
  })

  test.each([600, 1300, 1600, 2300, 3000])('opponentReturnsLegalMove %i', async (elo) => {
    const uci = await e.opponentMove(Rules.startFen, ['e2e4'], elo)
    expect(Rules.apply(uci, Rules.fen(Rules.startFen, ['e2e4'])!)).toBeDefined()
  })

  test('limitedOpponentSendsUCIElo', async () => {
    await e.opponentMove(Rules.startFen, [], 1600)
    expect(e.lastSearchOptions).toContain('setoption name UCI_LimitStrength value true')
    expect(e.lastSearchOptions).toContain('setoption name UCI_Elo value 1400')
  })

  test.each([600, 1600])('analysisAfterOpponentRestoresAnalystOptions %i', async (elo) => {
    await e.opponentMove(Rules.startFen, [], elo)
    await e.clearCache()
    const r = await e.analyze(req(backRank, [], 10, 3))
    expect(r.bestMove).toBe('d1d8')
    expect(r.lines.map((l) => l.multipv)).toEqual([1, 2, 3])
    expect(e.lastSearchOptions).toContain('setoption name UCI_LimitStrength value false')
    expect(e.lastSearchOptions).toContain('setoption name Skill Level value 20')
  })

  test('humanlikeOpponentTakesAFreeQueen', async () => {
    const fen = 'rnb1kbnr/ppp1pppp/8/3q4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3'
    let takes = 0
    for (let i = 0; i < 20; i++) if ((await e.opponentMove(fen, [], 1000)) === 'e4d5') takes += 1
    // iOS asserts >= 15. The lite net scores exd5 about +720 against +220 for the next lines at
    // depth 8, so the 135 cp temperature leaves exd5 about 77% of picks (iOS full net: ~90%).
    // >= 10 keeps the check meaningful without failing on chance (p < 0.002).
    expect(takes).toBeGreaterThanOrEqual(10)
  })

  test('cancelledAnalyzeDoesNotRestartEngine', async () => {
    await e.analyze(req(Rules.startFen, ['a2a3'], 4, 1))
    const starts = e.startCount
    const controller = new AbortController()
    const deep = e.analyze(req(Rules.startFen, ['g1f3'], 30, 1), controller.signal)
    await sleep(300)
    controller.abort()
    await expect(deep).rejects.toBeInstanceOf(EngineCancelled)
    const r = await e.analyze(req(Rules.startFen, ['b1c3'], 6, 1))
    expect(r.bestMove).not.toBe('')
    expect(r.lines[0].depth).toBe(6)
    expect(e.startCount).toBe(starts)
  })

  test('cancelledQueuedRequestSendsNothing', async () => {
    const before = e.searchCount
    const running = e.analyze(req(Rules.startFen, ['h2h3'], 12, 1))
    await sleep(50)
    const controller = new AbortController()
    const queued = e.analyze(req(Rules.startFen, ['h2h4'], 12, 1), controller.signal)
    controller.abort()
    await expect(queued).rejects.toBeInstanceOf(EngineCancelled)
    await running
    expect(e.searchCount).toBe(before + 1)
    expect(e.lastPositionCommand).toBe(`position fen ${Rules.startFen} moves h2h3`)
  })

  test('configureDuringSearchAppliesToNextSearch', async () => {
    const running = e.analyze(req(Rules.startFen, ['g2g3'], 12, 1))
    await sleep(20)
    await e.configure(2, 32)
    await running
    await e.analyze(req(Rules.startFen, ['g2g4'], 4, 1))
    expect(e.lastSearchOptions).toContain('setoption name Threads value 2')
    expect(e.lastSearchOptions).toContain('setoption name Hash value 32')
    await e.configure(1, 32)
    await e.analyze(req(Rules.startFen, ['b2b3'], 4, 1))
    expect(e.lastSearchOptions).toContain('setoption name Threads value 1')
  })

  test('movetimeSearchReportsDepthAndSendsMovetime', async () => {
    const depth = await e.searchMovetime(Rules.startFen, ['d2d4'], 2, 200)
    expect(depth).toBeGreaterThanOrEqual(1)
    expect(e.lastPositionCommand).toBe(`position fen ${Rules.startFen} moves d2d4`)
    expect(e.lastSearchOptions).toContain('setoption name MultiPV value 2')
  })

  test('sendsHistoryNotBareFen', async () => {
    await e.analyze(req(Rules.startFen, ['e2e4', 'e7e5'], 2, 1))
    expect(e.lastPositionCommand).toBe(`position fen ${Rules.startFen} moves e2e4 e7e5`)
  })

  test('nodeLimitedRequestSendsGoNodes', async () => {
    const r = await e.analyze(req(Rules.startFen, ['e2e4'], 0, 1, 20_000))
    expect(e.lastGoCommand).toBe('go nodes 20000')
    expect(r.bestMove).not.toBe('')
    expect(r.lines.length).toBe(1)
  })

  test('foregroundRequestStopsABackgroundSearchAtOnce', async () => {
    const starts = e.startCount
    const preemptions = e.preemptions
    const background = e.analyzeInBackground(req(Rules.startFen, ['c2c4'], 40, 1))
    const bgResult = background.then(
      () => 'resolved',
      (err: unknown) => err,
    )
    await sleep(300)
    const started = performance.now()
    const r = await e.analyze(req(Rules.startFen, ['d2d4'], 6, 1))
    const waited = performance.now() - started
    expect(r.bestMove).not.toBe('')
    expect(waited).toBeLessThan(1000)
    expect(await bgResult).toBeInstanceOf(EngineYielded)
    expect(e.preemptions).toBe(preemptions + 1)
    expect(e.startCount).toBe(starts)
    const again = await e.analyzeInBackground(req(Rules.startFen, ['c2c4'], 0, 1, 5_000))
    expect(again.bestMove).not.toBe('')
  })

  test('waitingForegroundRequestsGoBeforeWaitingBackgroundOnes', async () => {
    const order: string[] = []
    const running = e.analyze(req(Rules.startFen, ['a2a4'], 22, 1))
    await sleep(30)
    const bg = e
      .analyzeInBackground(req(Rules.startFen, ['h2h4'], 0, 1, 2_000))
      .catch(() => undefined)
      .then(() => order.push('bg'))
    await sleep(30)
    const fg = e.analyze(req(Rules.startFen, ['b2b4'], 4, 1)).then(() => order.push('fg'))
    await running
    await fg
    await bg
    expect(order).toEqual(['fg', 'bg'])
  })

  test('sendsBareFenWithoutMoves', async () => {
    await e.analyze(req(Rules.startFen, [], 3, 1))
    expect(e.lastPositionCommand).toBe(`position fen ${Rules.startFen}`)
  })
})
