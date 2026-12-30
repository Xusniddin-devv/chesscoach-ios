import { expect, test } from 'vitest'
import type { Verdict } from './Classifier'
import { explain } from './Explainer'
import type { MoveClass } from './MoveClass'
import type { Motif } from './Motifs'

const before = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3'

function verdict(motifs: Motif[], cpLoss: number, bestUci = 'f1c4', cls: MoveClass = 'blunder'): Verdict {
  return {
    ply: 5, san: 'Ng5', uci: 'f3g5', mover: 'w', classification: cls, cpLoss, winDrop: 0, evalWhiteCp: 0,
    bestMove: bestUci, bestSan: 'Bc4', bestLineSan: [], motifs,
    facts: {
      fenBefore: before, fenAfter: before, playedUci: 'f3g5', playedSan: 'Ng5', bestUci, bestPv: [], bestReplyUci: '',
      cpLoss, evalAfterWhiteCp: 0, moveNumber: 3, mover: 'w',
    },
  }
}

test('explanationInWords', () => {
  const v = verdict(['hanging-piece'], 320)
  expect(explain(v, 'words')).toBe('Ng5 is a blunder: your piece can simply be captured there. Better was Bc4 - your bishop moves from f1 to c4.')
  expect(explain(v, 'notation')).toBe('Ng5 is a blunder: your piece can simply be captured there. Better was Bc4.')
})

test('explanationWithoutMotifUsesPawnUnits', () => {
  const v = verdict([], 130)
  expect(explain(v, 'words')).toBe(
    'Ng5 is a blunder: it gives up about 1.3 pawns of advantage (chess engines measure positions in pawn-units: +1.0 means being one pawn ahead). Better was Bc4 - your bishop moves from f1 to c4.',
  )
  expect(explain(verdict([], 130), 'notation')).toContain('about 1.3 pawns of advantage. Better')
})

test('captureWording', () => {
  const b = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  const v = verdict(['missed-capture'], 200, 'e4d5')
  v.facts.fenBefore = b
  expect(explain(v, 'words').endsWith('Better was exd5 - your pawn on e4 takes the pawn on d5.')).toBe(true)
})
