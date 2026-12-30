import { expect, test } from 'vitest'
import type { AnalysisRequest, PVLine } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { FakeEngine } from '../testing/FakeEngine'
import { classifyPlayed } from './Classifier'
import { makeGameAnalysis, type GameAnalysis } from './GameAnalysis'
import { GuessScoring, guessMatchedGame, type GuessResult } from './GuessScoring'

test('guessPointsFollowTheBands', () => {
  expect(GuessScoring.points(true, 400)).toBe(3)
  expect(GuessScoring.points(false, 0)).toBe(2)
  expect(GuessScoring.points(false, 50)).toBe(2)
  expect(GuessScoring.points(false, 51)).toBe(1)
  expect(GuessScoring.points(false, 150)).toBe(1)
  expect(GuessScoring.points(false, 151)).toBe(0)
  expect(GuessScoring.points(false, -20)).toBe(2)
})

test('guessTotal', () => {
  const r = (points: number): GuessResult => ({
    ply: points, guessUci: '', guessSan: '', guessClass: 'good', cpLoss: 0, playedUci: '', playedSan: '',
    playedClass: 'good', bestUci: '', bestSan: '', points,
  })
  expect(GuessScoring.total([r(3), r(0), r(2)])).toEqual({ points: 5, max: 9 })
  expect(GuessScoring.total([])).toEqual({ points: 0, max: 0 })
})

const line = (cp: number, pv: string[] = []): PVLine => ({ multipv: 1, depth: 14, score: { cp }, pv })

function sampleAnalysis(): GameAnalysis {
  const e4 = classifyPlayed({
    fenBefore: Rules.startFen, fenAfter: Rules.fen(Rules.startFen, ['e2e4'])!, playedUci: 'e2e4', playedSan: 'e4',
    mover: 'w', ply: 1,
    before: { bestMove: 'd2d4', lines: [line(40, ['d2d4'])] }, after: { bestMove: 'e7e5', lines: [line(-10, ['e7e5'])] },
  })
  const e5 = classifyPlayed({
    fenBefore: Rules.fen(Rules.startFen, ['e2e4'])!, fenAfter: Rules.fen(Rules.startFen, ['e2e4', 'e7e5'])!,
    playedUci: 'e7e5', playedSan: 'e5', mover: 'b', ply: 2,
    before: { bestMove: 'e7e5', lines: [line(-10, ['e7e5'])] }, after: { bestMove: 'g1f3', lines: [line(10, ['g1f3'])] },
  })
  return makeGameAnalysis({ depth: 14, verdicts: [e4, e5], whiteWin: [50, 50, 50], accuracyWhite: 90, accuracyBlack: 90 })
}

test('guessingTheGameMoveUsesTheSavedVerdict', async () => {
  const engine = new FakeEngine()
  const analysis = sampleAnalysis()
  const result = (await GuessScoring.grade('e2e4', 1, Rules.startFen, ['e2e4', 'e7e5'], analysis, engine))!
  expect(guessMatchedGame(result)).toBe(true)
  expect(result.cpLoss).toBe(analysis.verdicts[0].cpLoss)
  expect(result.points).toBe(GuessScoring.points(false, analysis.verdicts[0].cpLoss))
  expect(result.bestSan).toBe('d4')
  expect(engine.requests).toEqual([])
})

test('guessingTheSavedBestMoveScoresThreeWithoutTheEngine', async () => {
  const engine = new FakeEngine()
  const result = (await GuessScoring.grade('d2d4', 1, Rules.startFen, ['e2e4', 'e7e5'], sampleAnalysis(), engine))!
  expect(result.points).toBe(3)
  expect(result.guessClass).toBe('best')
  expect(result.guessSan).toBe('d4')
  expect(engine.requests).toEqual([])
})

test('otherGuessesAreSearchedAtDepth14MultiPV3', async () => {
  const engine = new FakeEngine()
  const before: AnalysisRequest = { startFen: Rules.startFen, moves: [], depth: 14, multiPV: 3 }
  const after: AnalysisRequest = { startFen: Rules.startFen, moves: ['c2c4'], depth: 14, multiPV: 3 }
  engine.script(before, { bestMove: 'd2d4', lines: [line(40, ['d2d4'])] })
  engine.script(after, { bestMove: 'e7e5', lines: [line(0, ['e7e5'])] })
  const result = (await GuessScoring.grade('c2c4', 1, Rules.startFen, ['e2e4', 'e7e5'], sampleAnalysis(), engine))!
  expect(engine.requests).toEqual([before, after])
  expect(result.cpLoss).toBe(40)
  expect(result.points).toBe(2)
  expect(result.playedSan).toBe('e4')

  const bad: AnalysisRequest = { startFen: Rules.startFen, moves: ['g2g4'], depth: 14, multiPV: 3 }
  engine.script(bad, { bestMove: 'd7d5', lines: [line(160, ['d7d5'])] })
  const g4 = (await GuessScoring.grade('g2g4', 1, Rules.startFen, ['e2e4', 'e7e5'], sampleAnalysis(), engine))!
  expect(g4.cpLoss).toBe(200)
  expect(g4.points).toBe(0)
})

test('illegalGuessOrPlyWithoutVerdictGivesNil', async () => {
  const engine = new FakeEngine()
  expect(await GuessScoring.grade('e2e5', 1, Rules.startFen, ['e2e4'], sampleAnalysis(), engine)).toBeUndefined()
  expect(await GuessScoring.grade('e2e4', 5, Rules.startFen, ['e2e4'], sampleAnalysis(), engine)).toBeUndefined()
})
