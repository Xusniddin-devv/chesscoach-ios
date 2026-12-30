import { expect, test } from 'vitest'
import { Rules } from '../rules/Rules'
import type { Verdict } from './Classifier'
import { keyMoment, moveClassCounts } from './GameSummary'
import type { MoveClass } from './MoveClass'

function verdict(ply: number, cls: MoveClass, winDrop: number): Verdict {
  const fen = Rules.startFen
  return {
    ply, san: 'e4', uci: 'e2e4', mover: ply % 2 === 1 ? 'w' : 'b', classification: cls, cpLoss: 0, winDrop, evalWhiteCp: 0,
    bestMove: 'e2e4', bestSan: 'e4', bestLineSan: [], motifs: [],
    facts: { fenBefore: fen, fenAfter: fen, playedUci: 'e2e4', playedSan: 'e4', bestUci: 'e2e4', bestPv: [], bestReplyUci: '', cpLoss: 0, evalAfterWhiteCp: 0, moveNumber: 1, mover: 'w' },
  }
}

test('classCountsKeepOrderAndSkipZeros', () => {
  const counts = moveClassCounts([verdict(1, 'blunder', 30), verdict(3, 'best', 0), verdict(5, 'best', 0), verdict(7, 'brilliant', 0)])
  expect(counts.map((c) => c.moveClass)).toEqual(['brilliant', 'best', 'blunder'])
  expect(counts.map((c) => c.count)).toEqual([1, 2, 1])
})

test('keyMomentIsTheBiggestDrop', () => {
  const verdicts = [verdict(4, 'mistake', 18), verdict(9, 'blunder', 41), verdict(12, 'blunder', 41)]
  expect(keyMoment(verdicts)?.ply).toBe(9)
  expect(keyMoment([verdict(2, 'inaccuracy', 6)])).toBeUndefined()
})
