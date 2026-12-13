// Port of StockfishKit/UCIParser.swift: the two Stockfish output lines the engine needs.
import type { PVLine, Score } from '../core/engine/EngineTypes'

function int(token: string | undefined): number | undefined {
  if (token === undefined || !/^[-+]?\d+$/.test(token)) return undefined
  return Number(token)
}

export const UCIParser = {
  /**
   * A scored `info` line (`multipv` defaults to 1, `pv` may be empty); undefined for lines
   * without a depth and a score, such as `currmove` progress or `info string`.
   */
  info(line: string): PVLine | undefined {
    const tokens = line.split(' ').filter((s) => s.length > 0)
    if (tokens[0] !== 'info') return undefined
    let depth: number | undefined
    let multipv = 1
    let score: Score | undefined
    let pv: string[] = []
    let i = 1
    while (i < tokens.length) {
      const next = tokens[i + 1]
      switch (tokens[i]) {
        case 'depth':
          depth = int(next)
          break
        case 'multipv':
          multipv = int(next) ?? 1
          break
        case 'score': {
          const value = int(tokens[i + 2])
          if (next === 'cp') score = { cp: value }
          if (next === 'mate') score = { mate: value }
          break
        }
        case 'pv':
          pv = tokens.slice(i + 1)
          i = tokens.length
          break
      }
      i += 1
    }
    if (depth === undefined || score === undefined || (score.cp === undefined && score.mate === undefined)) return undefined
    return { multipv, depth, score, pv }
  },

  /** The move of a `bestmove` line, "" for `bestmove (none)`; undefined for any other line. */
  bestMove(line: string): string | undefined {
    const tokens = line.split(' ').filter((s) => s.length > 0)
    if (tokens[0] !== 'bestmove' || tokens.length < 2) return undefined
    return tokens[1] === '(none)' ? '' : tokens[1]
  },
}

/** The deepest line reported for each MultiPV slot, in slot order. */
export function deepestLines(output: string[]): PVLine[] {
  const deepest = new Map<number, PVLine>()
  for (const raw of output) {
    const line = UCIParser.info(raw)
    if (!line) continue
    if (line.depth >= (deepest.get(line.multipv)?.depth ?? 0)) deepest.set(line.multipv, line)
  }
  return [...deepest.values()].sort((a, b) => a.multipv - b.multipv)
}
