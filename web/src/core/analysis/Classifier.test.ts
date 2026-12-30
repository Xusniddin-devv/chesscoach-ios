import { expect, test } from 'vitest'
import type { AnalysisResult, Score } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { classifyPlayed, decodeVerdict, type PlayedMoveInput } from './Classifier'

const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

function res(best: string, scores: Score[], pv: string[] = []): AnalysisResult {
  return { bestMove: best, lines: scores.map((score, i) => ({ multipv: i + 1, depth: 12, score, pv })) }
}

function e4Input(o: { ply?: number; best?: string; before: number[]; whiteAfterCp: number }): PlayedMoveInput {
  const best = o.best ?? 'e2e4'
  return {
    fenBefore: startFen, fenAfter: afterE4, playedUci: 'e2e4', playedSan: 'e4', mover: 'w', ply: o.ply ?? 20,
    before: { bestMove: best, lines: o.before.map((cp, i) => ({ multipv: i + 1, depth: 12, score: { cp }, pv: [best] })) },
    after: res('e7e5', [{ cp: -o.whiteAfterCp }], ['e7e5', 'g1f3']),
  }
}

test('forcedWhenOneLegalMove', () => {
  const before = '7k/8/8/8/8/8/6q1/7K w - - 0 1'
  expect(Rules.legalMoveCount(before)).toBe(1)
  const v = classifyPlayed({
    fenBefore: before, fenAfter: '7k/8/8/8/8/8/6K1/8 b - - 0 1', playedUci: 'h1g2', playedSan: 'Kxg2', mover: 'w', ply: 20,
    before: res('h1g2', [{ cp: -900 }]), after: res('h8g8', [{ cp: 0 }]),
  })
  expect(v.classification).toBe('forced')
})

test('missFromWinningToBelow70', () => {
  const v = classifyPlayed(e4Input({ best: 'd2d4', before: [500], whiteAfterCp: 100 }))
  expect(v.classification).toBe('miss')
  expect(v.cpLoss).toBe(400)
})

test('brilliantRookSacrifice', () => {
  const v = classifyPlayed({
    fenBefore: '4k3/8/1p6/8/8/8/8/2R1K3 w - - 0 1', fenAfter: '4k3/8/1p6/2R5/8/8/8/4K3 b - - 1 1',
    playedUci: 'c1c5', playedSan: 'Rc5', mover: 'w', ply: 20,
    before: res('c1c5', [{ cp: 50 }]), after: res('b6c5', [{ cp: -50 }]),
  })
  expect(v.classification).toBe('brilliant')
})

test('queenTradeIsNeverBrilliant', () => {
  const v = classifyPlayed({
    fenBefore: '4k3/8/6Q1/8/7p/6q1/8/4K3 w - - 0 1', fenAfter: '4k3/8/8/8/7p/6Q1/8/4K3 b - - 0 1',
    playedUci: 'g6g3', playedSan: 'Qxg3', mover: 'w', ply: 30,
    before: res('g6g3', [{ cp: 0 }]), after: res('h4g3', [{ cp: 0 }]),
  })
  expect(v.classification).toBe('best')
})

test('bookIsPlyAtMost8AndLossAtMost35', () => {
  const v = classifyPlayed(e4Input({ ply: 3, best: 'd2d4', before: [30], whiteAfterCp: 10 }))
  expect(v.cpLoss).toBe(20)
  expect(v.classification).toBe('book')
  const late = classifyPlayed(e4Input({ ply: 9, best: 'd2d4', before: [30], whiteAfterCp: 10 }))
  expect(late.classification).toBe('excellent')
})

test('greatNeedsGap150', () => {
  expect(classifyPlayed(e4Input({ before: [200, 40], whiteAfterCp: 200 })).classification).toBe('great')
  expect(classifyPlayed(e4Input({ before: [200, 100], whiteAfterCp: 200 })).classification).toBe('best')
})

test('blunderMistakeInaccuracyByWinDrop', () => {
  const blunder = classifyPlayed(e4Input({ best: 'd2d4', before: [0], whiteAfterCp: -300 }))
  expect(blunder.classification).toBe('blunder')
  expect(blunder.winDrop).toBe(25.1)
  const mistake = classifyPlayed(e4Input({ best: 'd2d4', before: [0], whiteAfterCp: -150 }))
  expect(mistake.classification).toBe('mistake')
  expect(mistake.winDrop).toBe(13.5)
  const inaccuracy = classifyPlayed(e4Input({ best: 'd2d4', before: [0], whiteAfterCp: -80 }))
  expect(inaccuracy.classification).toBe('inaccuracy')
  expect(inaccuracy.winDrop).toBe(7.3)
})

test('excellentVsGood', () => {
  const excellent = classifyPlayed(e4Input({ best: 'd2d4', before: [30], whiteAfterCp: 15 }))
  expect(excellent.cpLoss).toBe(15)
  expect(excellent.classification).toBe('excellent')
  const good = classifyPlayed(e4Input({ best: 'd2d4', before: [30], whiteAfterCp: 0 }))
  expect(good.cpLoss).toBe(30)
  expect(good.winDrop < 5).toBe(true)
  expect(good.classification).toBe('good')
})

test('neverSuggestsPlayedMoveAsBetter', () => {
  const v = classifyPlayed(e4Input({ before: [30], whiteAfterCp: 30 }))
  expect(v.bestMove).toBe('e2e4')
  expect(v.bestSan).toBe('e4')
  expect(['best', 'great', 'book']).toContain(v.classification)
  expect(v.bestLineSan).toEqual(['e5', 'Nf3'])
})

test('mateScoresSurviveIntoFacts', () => {
  const v = classifyPlayed({
    fenBefore: startFen, fenAfter: afterE4, playedUci: 'e2e4', playedSan: 'e4', mover: 'w', ply: 20,
    before: res('d2d4', [{ mate: 2 }]), after: res('d8h4', [{ mate: 1 }]),
  })
  expect(v.facts.mateForMoverBefore).toBe(2)
  expect(v.facts.mateAgainstMoverAfter).toBe(1)
  expect(v.mateBefore === 2 && v.mateAfter === 1).toBe(true)
  expect(v.classification).toBe('miss')
})

test('blackMoverSignsAndRounding', () => {
  const fenA = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  const v = classifyPlayed({
    fenBefore: afterE4, fenAfter: fenA, playedUci: 'e7e5', playedSan: 'e5', mover: 'b', ply: 20,
    before: res('c7c5', [{ cp: 20 }]), after: res('g1f3', [{ cp: 50 }]),
  })
  expect(v.cpLoss).toBe(70)
  expect(v.winDrop).toBe(6.4)
  expect(v.classification).toBe('inaccuracy')
  expect(v.evalWhiteCp).toBe(50)
  expect(v.facts.moveNumber).toBe(1)
})

test('verdictCodableRoundTrip', () => {
  const v = classifyPlayed(e4Input({ before: [30], whiteAfterCp: 30 }))
  expect(decodeVerdict(JSON.parse(JSON.stringify(v)))).toEqual(v)
})

test('bookBeatsGreatWhenPlayedIsBest', () => {
  expect(classifyPlayed(e4Input({ ply: 3, before: [200, 40], whiteAfterCp: 200 })).classification).toBe('book')
})

test('missBeatsBook', () => {
  expect(classifyPlayed(e4Input({ ply: 4, best: 'd2d4', before: [500], whiteAfterCp: 100 })).classification).toBe('miss')
})

test('missBeatsBestWhenPlayedIsBestMove', () => {
  const v = classifyPlayed({
    fenBefore: startFen, fenAfter: afterE4, playedUci: 'e2e4', playedSan: 'e4', mover: 'w', ply: 20,
    before: res('e2e4', [{ mate: 2 }]), after: res('e7e5', [{ cp: -100 }]),
  })
  expect(v.classification).toBe('miss')
})

test('missBeatsBrilliantOnWinningSacrifice', () => {
  const v = classifyPlayed({
    fenBefore: '4k3/8/1p6/8/8/8/8/2R1K3 w - - 0 1', fenAfter: '4k3/8/1p6/2R5/8/8/8/4K3 b - - 1 1',
    playedUci: 'c1c5', playedSan: 'Rc5', mover: 'w', ply: 20,
    before: res('c1c5', [{ cp: 500 }]), after: res('b6c5', [{ cp: -100 }]),
  })
  expect(v.classification).toBe('miss')
})

test('cpLossAtMost5CountsAsBest', () => {
  const v = classifyPlayed(e4Input({ best: 'd2d4', before: [30], whiteAfterCp: 27 }))
  expect(v.cpLoss).toBe(3)
  expect(v.classification).toBe('best')
})

test('bookRejectsLossOver35', () => {
  const v = classifyPlayed(e4Input({ ply: 3, best: 'd2d4', before: [30], whiteAfterCp: -10 }))
  expect(v.cpLoss).toBe(40)
  expect(v.classification).toBe('good')
})

test('onlyPositiveMatesAreRecorded', () => {
  const v = classifyPlayed({
    fenBefore: startFen, fenAfter: afterE4, playedUci: 'e2e4', playedSan: 'e4', mover: 'w', ply: 20,
    before: res('d2d4', [{ mate: -3 }]), after: res('e7e5', [{ mate: -2 }]),
  })
  expect(v.facts.mateForMoverBefore).toBeUndefined()
  expect(v.facts.mateAgainstMoverAfter).toBeUndefined()
  expect(v.mateBefore === undefined && v.mateAfter === undefined).toBe(true)
})

const scholarsFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'
function matingInput(before: AnalysisResult): PlayedMoveInput {
  const applied = Rules.apply('h5f7', scholarsFen)!
  return {
    fenBefore: scholarsFen, fenAfter: applied.fenAfter, playedUci: 'h5f7', playedSan: applied.san, mover: 'w', ply: 20, before,
    after: { bestMove: '', lines: [{ multipv: 1, depth: 0, score: { mate: 0 }, pv: [] }] },
  }
}

test('checkmatingMoveIsBestNotMiss', () => {
  const v = classifyPlayed(matingInput(res('h5f7', [{ mate: 1 }], ['h5f7'])))
  expect(v.san).toBe('Qxf7#')
  expect(v.classification).toBe('best')
  expect(v.cpLoss).toBe(0)
  expect(v.winDrop).toBe(0)
  expect(v.evalWhiteCp).toBe(10000)
  expect(v.motifs).toEqual([])
  expect(v.mateAfter).toBeUndefined()
})

test('checkmatingMoveWithClearSecondBestIsGreat', () => {
  const v = classifyPlayed(matingInput(res('h5f7', [{ mate: 1 }, { cp: 300 }], ['h5f7'])))
  expect(v.classification).toBe('great')
  expect(v.motifs).toEqual([])
})

test('checkmatingMoveAsBlackIsBest', () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2'
  const applied = Rules.apply('d8h4', fen)!
  const v = classifyPlayed({
    fenBefore: fen, fenAfter: applied.fenAfter, playedUci: 'd8h4', playedSan: applied.san, mover: 'b', ply: 20,
    before: res('d8h4', [{ mate: 1 }], ['d8h4']),
    after: { bestMove: '', lines: [{ multipv: 1, depth: 0, score: { mate: 0 }, pv: [] }] },
  })
  expect(v.classification).toBe('best')
  expect(v.evalWhiteCp).toBe(-10000)
  expect(v.motifs).toEqual([])
})
