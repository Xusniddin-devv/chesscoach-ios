import { expect, test } from 'vitest'
import { EngineCancelled, type AnalysisResult } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { FakeEngine, FakeEngineError, until } from '../testing/FakeEngine'
import { winPercent } from './EvalMath'
import { GameAnalyzer, GameAnalyzerFailure } from './GameAnalyzer'

function result(best: string, cp: number, second?: number): AnalysisResult {
  const lines = [{ multipv: 1, depth: 14, score: { cp }, pv: best === '' ? [] : [best] }]
  if (second !== undefined) lines.push({ multipv: 2, depth: 14, score: { cp: second }, pv: [] })
  return { bestMove: best, lines }
}

function script(engine: FakeEngine, moves: string[], results: AnalysisResult[], startFen = Rules.startFen, depth = 14) {
  results.forEach((r, i) => engine.script({ startFen, moves: moves.slice(0, i), depth, multiPV: 2 }, r))
}

const fourPly = ['e2e4', 'e7e5', 'g1f3', 'b8c6']

test('analyzesBothColoursInPlyOrder', async () => {
  const engine = new FakeEngine()
  script(engine, fourPly, [result('e2e4', 30), result('e7e5', 30), result('g1f3', 30), result('b8c6', 30), result('f1b5', 30)])
  const a = await new GameAnalyzer(engine).analyze(Rules.startFen, fourPly)
  expect(a.verdicts.length).toBe(4)
  expect(a.verdicts.map((v) => v.mover)).toEqual(['w', 'b', 'w', 'b'])
  expect(a.verdicts.map((v) => v.ply)).toEqual([1, 2, 3, 4])
  expect(a.verdicts.map((v) => v.uci)).toEqual(fourPly)
  expect(a.whiteWin.length).toBe(5)
  expect(a.depth).toBe(14)
  expect(a.whiteWin[1] < 50 && a.whiteWin[0] > 50).toBe(true)
})

test('oneSearchPerPosition', async () => {
  const engine = new FakeEngine()
  await new GameAnalyzer(engine, 9).analyze(Rules.startFen, fourPly)
  expect(engine.requests.length).toBe(5)
  engine.requests.forEach((r, i) => {
    expect(r).toEqual({ startFen: Rules.startFen, moves: fourPly.slice(0, i), depth: 9, multiPV: 2 })
  })
})

test('finalMateIsBestNotMiss', async () => {
  const moves = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7']
  const engine = new FakeEngine()
  const rs = Array.from({ length: 11 }, () => result('a2a3', 0))
  rs[10] = { bestMove: 'h5f7', lines: [{ multipv: 1, depth: 14, score: { mate: 1 }, pv: ['h5f7'] }] }
  rs.push({ bestMove: '', lines: [{ multipv: 1, depth: 14, score: { mate: 0 }, pv: [] }] })
  script(engine, moves, rs)
  const a = await new GameAnalyzer(engine).analyze(Rules.startFen, moves)
  const last = a.verdicts[a.verdicts.length - 1]
  expect(last.classification === 'best' || last.classification === 'great').toBe(true)
  expect(last.uci).toBe('h5f7')
  expect(a.whiteWin[a.whiteWin.length - 1]).toBe(winPercent(10000))
})

test('customStartFen', async () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
  const engine = new FakeEngine()
  const a = await new GameAnalyzer(engine).analyze(fen, ['e7e5', 'g1f3'])
  expect(a.verdicts.map((v) => v.mover)).toEqual(['b', 'w'])
  expect(engine.requests.every((r) => r.startFen === fen)).toBe(true)
  expect(a.verdicts[0].facts.fenBefore).toBe(fen)
})

test('cancellationStops', async () => {
  const engine = new FakeEngine()
  engine.analysisGate.close()
  const controller = new AbortController()
  const task = new GameAnalyzer(engine).analyze(Rules.startFen, fourPly, undefined, controller.signal)
  await until(() => engine.analysisGate.waiterCount > 0)
  controller.abort()
  await expect(task).rejects.toBeInstanceOf(EngineCancelled)
  expect(engine.requests.length).toBe(1)
})

test('progressReportsEveryPosition', async () => {
  const calls: number[][] = []
  await new GameAnalyzer(new FakeEngine()).analyze(Rules.startFen, fourPly, (d, t) => calls.push([d, t]))
  expect(calls).toEqual([[1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
})

test('engineErrorThrows', async () => {
  const engine = new FakeEngine()
  engine.failNextAnalyze()
  await expect(new GameAnalyzer(engine).analyze(Rules.startFen, fourPly)).rejects.toBeInstanceOf(FakeEngineError)
})

test('oneMoveGameHasFiniteAccuraciesAndEncodes', async () => {
  const a = await new GameAnalyzer(new FakeEngine()).analyze(Rules.startFen, ['e2e4'])
  expect(Number.isFinite(a.accuracyWhite) && Number.isFinite(a.accuracyBlack)).toBe(true)
  expect(a.whiteWin.every(Number.isFinite)).toBe(true)
  expect(() => JSON.stringify(a)).not.toThrow()
})

test('zeroMoveGameIsFinite', async () => {
  const a = await new GameAnalyzer(new FakeEngine()).analyze(Rules.startFen, [])
  expect(a.verdicts.length === 0 && a.whiteWin.length === 1).toBe(true)
  expect(() => JSON.stringify(a)).not.toThrow()
})

test('illegalMoveThrows', async () => {
  const p = new GameAnalyzer(new FakeEngine()).analyze(Rules.startFen, ['e2e5'])
  await expect(p).rejects.toBeInstanceOf(GameAnalyzerFailure)
  await p.catch((e: GameAnalyzerFailure) => expect(e.error).toEqual({ kind: 'illegalMove', ply: 0, uci: 'e2e5' }))
})
