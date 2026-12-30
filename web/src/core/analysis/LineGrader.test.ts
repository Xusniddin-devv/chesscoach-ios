import { expect, test } from 'vitest'
import type { AnalysisRequest } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { FakeEngine } from '../testing/FakeEngine'
import { classifyPlayed } from './Classifier'
import { LineGrader } from './LineGrader'

const request = (moves: string[]): AnalysisRequest => ({ startFen: Rules.startFen, moves, depth: 14, multiPV: 2 })

async function eventually(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + 3000
  while (!condition()) {
    if (Date.now() >= deadline) return false
    await new Promise((r) => setTimeout(r, 0))
  }
  return true
}

async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0))
}

test('lineGraderGradesInOrderWithOwnHistory', async () => {
  const line = ['e2e4', 'e7e5', 'g1f3']
  const engine = new FakeEngine()
  engine.analysisGate.close()
  const grader = new LineGrader(engine)
  line.forEach((m, i) => expect(grader.enqueue(line.slice(0, i), m)).toBe(true))
  expect(grader.pendingCount).toBe(3)
  expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
  await settle()
  expect(engine.requests).toEqual([request([])])

  engine.analysisGate.open()
  expect(await eventually(() => grader.verdicts.size === 3)).toBe(true)
  expect(grader.pendingCount).toBe(0)
  expect(engine.requests).toEqual([
    request([]), request(['e2e4']), request(['e2e4']), request(['e2e4', 'e7e5']), request(['e2e4', 'e7e5']), request(line),
  ])
  expect(grader.verdicts.get(1)?.san).toBe('e4')
  expect(grader.verdicts.get(2)?.mover).toBe('b')
  expect(grader.verdicts.get(3)?.uci).toBe('g1f3')
})

test('lineGraderResetDropsLateGradesWithoutError', async () => {
  const engine = new FakeEngine()
  engine.analysisGate.close()
  const grader = new LineGrader(engine)
  grader.enqueue([], 'e2e4')
  grader.enqueue(['e2e4'], 'e7e5')
  expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
  grader.reset()
  engine.analysisGate.open()
  await settle()
  expect(grader.verdicts.size).toBe(0)
  expect(grader.pendingCount).toBe(0)
  expect(grader.hasError).toBe(false)
})

test('lineGraderLateResultOfOldGenerationIsDropped', async () => {
  const engine = new FakeEngine({ honorsCancellation: false })
  engine.analysisGate.close()
  const grader = new LineGrader(engine)
  grader.enqueue([], 'e2e4')
  expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
  grader.reset()
  engine.analysisGate.open()
  await settle()
  expect(grader.verdicts.size).toBe(0)
})

test('lineGraderDiscardKeepsEarlierPlies', async () => {
  const grader = new LineGrader(new FakeEngine())
  grader.enqueue([], 'e2e4')
  grader.enqueue(['e2e4'], 'e7e5')
  expect(await eventually(() => grader.verdicts.size === 2)).toBe(true)
  grader.discard(1)
  expect([...grader.verdicts.keys()].sort()).toEqual([1])
  grader.enqueue(['e2e4'], 'c7c5')
  expect(await eventually(() => grader.verdicts.size === 2)).toBe(true)
  expect(grader.verdicts.get(2)?.san).toBe('c5')
})

test('lineGraderDiscardWithNothingLaterKeepsTheRunningGrade', async () => {
  const engine = new FakeEngine()
  engine.analysisGate.close()
  const grader = new LineGrader(engine)
  grader.enqueue([], 'e2e4')
  expect(await eventually(() => engine.analysisGate.waiterCount === 1)).toBe(true)
  grader.discard(1)
  engine.analysisGate.open()
  expect(await eventually(() => grader.verdicts.size === 1)).toBe(true)
  expect(engine.requests).toEqual([request([]), request(['e2e4'])])
})

test('lineGraderEngineErrorWaitsForRetry', async () => {
  const engine = new FakeEngine()
  engine.failNextAnalyze()
  const grader = new LineGrader(engine)
  grader.enqueue([], 'e2e4')
  expect(await eventually(() => grader.hasError)).toBe(true)
  expect(grader.pendingCount).toBe(1)
  expect(grader.verdicts.size).toBe(0)
  grader.retry()
  expect(await eventually(() => grader.verdicts.size === 1)).toBe(true)
  expect(grader.hasError).toBe(false)
})

test('lineGraderRejectsIllegalMoves', () => {
  const grader = new LineGrader(new FakeEngine())
  expect(grader.enqueue([], 'e2e5')).toBe(false)
  expect(grader.enqueue(['e2e5'], 'e7e5')).toBe(false)
  expect(grader.pendingCount).toBe(0)
})

test('lineGraderUsesItsStartFen', async () => {
  const fen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1'
  const engine = new FakeEngine()
  const grader = new LineGrader(engine, fen)
  grader.enqueue([], 'e8d7')
  expect(await eventually(() => grader.verdicts.size === 1)).toBe(true)
  expect(grader.verdicts.get(1)?.mover).toBe('b')
  expect(engine.requests[0]?.startFen).toBe(fen)
})

test('lineGraderRestoresSavedGradesWithoutSearching', () => {
  const engine = new FakeEngine()
  const grader = new LineGrader(engine)
  const saved = classifyPlayed({
    fenBefore: Rules.startFen, fenAfter: Rules.fen(Rules.startFen, ['e2e4'])!, playedUci: 'e2e4', playedSan: 'e4',
    mover: 'w', ply: 1, before: { bestMove: 'e2e4', lines: [] }, after: { bestMove: 'e7e5', lines: [] },
  })
  grader.restore([saved])
  expect(grader.verdicts.get(1)).toEqual(saved)
  expect(engine.requests).toEqual([])
  grader.discard(0)
  expect(grader.verdicts.size).toBe(0)
})
