import { describe, expect, test } from 'vitest'
import { UCIParser } from './UCIParser'

describe('UCIParser', () => {
  test('parsesInfoWithMateAndMultipv', () => {
    expect(UCIParser.info('info depth 12 seldepth 18 multipv 2 score mate -3 nodes 1 pv e2e4 e7e5')).toEqual({
      multipv: 2, depth: 12, score: { cp: undefined, mate: -3 }, pv: ['e2e4', 'e7e5'],
    })
    expect(UCIParser.info('info depth 5 currmove e2e4 currmovenumber 1')).toBeUndefined()
    expect(UCIParser.bestMove('bestmove (none)')).toBe('')
  })
  test('parsesCentipawnInfoWithoutMultipv', () => {
    expect(UCIParser.info('info depth 8 seldepth 10 score cp -35 wdl 10 900 90 nodes 99 pv g1f3')).toEqual({
      multipv: 1, depth: 8, score: { cp: -35 }, pv: ['g1f3'],
    })
    expect(UCIParser.info('info string NNUE evaluation using nn.nnue')).toBeUndefined()
  })
  test('parsesBestMoveWithPonder', () => {
    expect(UCIParser.bestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4')
    expect(UCIParser.bestMove('readyok')).toBeUndefined()
  })
})
