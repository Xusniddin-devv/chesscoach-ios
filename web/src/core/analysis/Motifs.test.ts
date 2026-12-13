import { expect, test } from 'vitest'
import { Rules, type Color } from '../rules/Rules'
import type { MoveFacts } from './Classifier'
import { detectMotifs } from './Motifs'

const italianBefore = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'

function facts(
  before: string,
  after: string | undefined,
  o: { uci: string; san: string; best: string; reply?: string; cpLoss: number; mover?: Color; mateFor?: number; mateAgainst?: number; moveNumber?: number },
): MoveFacts {
  return {
    fenBefore: before,
    fenAfter: after ?? Rules.apply(o.uci, before)!.fenAfter,
    playedUci: o.uci,
    playedSan: o.san,
    bestUci: o.best,
    bestPv: [o.best],
    bestReplyUci: o.reply ?? '',
    cpLoss: o.cpLoss,
    evalAfterWhiteCp: 0,
    mateForMoverBefore: o.mateFor,
    mateAgainstMoverAfter: o.mateAgainst,
    moveNumber: o.moveNumber ?? 20,
    mover: o.mover ?? 'w',
  }
}

test('hangingKnightAfterNg5', () => {
  const f = facts(italianBefore, undefined, { uci: 'f3g5', san: 'Ng5', best: 'f1c4', reply: 'd8g5', cpLoss: 320, moveNumber: 3 })
  expect(detectMotifs(f)).toEqual(['hanging-piece'])
})

test('allowedMateComesFirst', () => {
  const f = facts(italianBefore, undefined, { uci: 'f3g5', san: 'Ng5', best: 'f1c4', cpLoss: 320, mateAgainst: 2, moveNumber: 3 })
  expect(detectMotifs(f)[0]).toBe('allowed-mate')
  expect(detectMotifs(f)).toContain('hanging-piece')
})

test('missedMateNeedsLossOver200', () => {
  const low = facts(italianBefore, undefined, { uci: 'f1c4', san: 'Bc4', best: 'f3g5', cpLoss: 150, mateFor: 3 })
  const high = facts(italianBefore, undefined, { uci: 'f1c4', san: 'Bc4', best: 'f3g5', cpLoss: 250, mateFor: 3 })
  expect(detectMotifs(low)).not.toContain('missed-mate')
  expect(detectMotifs(high)).toContain('missed-mate')
})

test('allowedForkCountsTwoValuablePieces', () => {
  const after = '7k/8/8/8/3n4/8/P7/2R3K1 b - - 0 1'
  expect(Rules.apply('d4e2', after)).toBeDefined()
  const f = facts('7k/8/8/8/3n4/8/P7/2R3K1 w - - 0 1', after, { uci: 'a2a3', san: 'a3', best: 'c1c8', reply: 'd4e2', cpLoss: 300 })
  expect(detectMotifs(f)).toContain('allowed-fork')
  expect(detectMotifs({ ...f, cpLoss: 149 })).not.toContain('allowed-fork')
  expect(detectMotifs({ ...f, bestReplyUci: '' })).not.toContain('allowed-fork')
})

test('missedCaptureWhenBestIsCapture', () => {
  const before = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  expect(Rules.apply('e4d5', before)?.isCapture).toBe(true)
  const f = facts(before, undefined, { uci: 'a2a3', san: 'a3', best: 'e4d5', cpLoss: 100 })
  expect(detectMotifs(f)).toContain('missed-capture')
  expect(detectMotifs({ ...f, cpLoss: 99 })).not.toContain('missed-capture')
})

test('openingPrincipleEarlyQueen', () => {
  const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  const f = facts(before, undefined, { uci: 'd1h5', san: 'Qh5', best: 'g1f3', cpLoss: 60, moveNumber: 3 })
  expect(detectMotifs(f)).toContain('opening-principle')
  expect(detectMotifs({ ...f, moveNumber: 6 })).not.toContain('opening-principle')
})

test('missedMateBoundaryAndSuppression', () => {
  const f = (loss: number, against?: number) =>
    facts(italianBefore, undefined, { uci: 'f1c4', san: 'Bc4', best: 'f3g5', cpLoss: loss, mateFor: 3, mateAgainst: against })
  expect(detectMotifs(f(200))).not.toContain('missed-mate')
  expect(detectMotifs(f(201))).toContain('missed-mate')
  const both = detectMotifs(f(400, 2))
  expect(both).toContain('allowed-mate')
  expect(both).not.toContain('missed-mate')
})

test('allowedForkBoundaryAt150', () => {
  const after = '7k/8/8/8/3n4/8/P7/2R3K1 b - - 0 1'
  const f = facts('7k/8/8/8/3n4/8/P7/2R3K1 w - - 0 1', after, { uci: 'a2a3', san: 'a3', best: 'c1c8', reply: 'd4e2', cpLoss: 150 })
  expect(detectMotifs(f)).toContain('allowed-fork')
})

test('openingPrincipleBoundaries', () => {
  const before = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  const f = (loss: number, n: number) => facts(before, undefined, { uci: 'd1h5', san: 'Qh5', best: 'g1f3', cpLoss: loss, moveNumber: n })
  expect(detectMotifs(f(60, 5))).toContain('opening-principle')
  expect(detectMotifs(f(60, 6))).not.toContain('opening-principle')
  expect(detectMotifs(f(50, 3))).toContain('opening-principle')
  expect(detectMotifs(f(49, 3))).not.toContain('opening-principle')
})

test('motifOrderIsSpecOrder', () => {
  const ng5 = facts(italianBefore, undefined, { uci: 'f3g5', san: 'Ng5', best: 'f3e5', cpLoss: 320, mateAgainst: 2, moveNumber: 3 })
  expect(detectMotifs(ng5)).toEqual(['allowed-mate', 'hanging-piece', 'missed-capture'])
  const before = '7k/B7/8/8/3n4/8/1P6/2R3K1 w - - 0 1'
  const f = facts(before, undefined, { uci: 'b2b3', san: 'b3', best: 'a7d4', reply: 'd4e2', cpLoss: 300 })
  expect(detectMotifs(f)).toEqual(['hanging-piece', 'allowed-fork', 'missed-capture'])
})
