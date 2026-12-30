// Port of ChessCore/Analysis/GameAnalysis.swift.
import { decodeVerdict, type Verdict } from './Classifier'

/** How thoroughly a stored analysis was made. */
export type AnalysisPass = 'quick' | 'full'

export const GAME_ANALYSIS_CURRENT_VERSION = 1

/** Full-game analysis stored inside a saved game (GameSnapshot). */
export interface GameAnalysis {
  version: number
  depth: number
  /** One verdict per ply, both colours, in ply order (a quick pass may stop early). */
  verdicts: Verdict[]
  /** White win percentage per position; count is verdicts + 1. */
  whiteWin: number[]
  accuracyWhite: number
  accuracyBlack: number
  pass: AnalysisPass
  /** Undefined when this app's engine searched it; "lichess" when built from Lichess's evals. */
  evalSource?: string
  /** The node limit of a quick pass. */
  nodes?: number
}

export function makeGameAnalysis(a: {
  version?: number
  depth: number
  verdicts: Verdict[]
  whiteWin: number[]
  accuracyWhite: number
  accuracyBlack: number
  pass?: AnalysisPass
  evalSource?: string
  nodes?: number
}): GameAnalysis {
  return {
    version: a.version ?? GAME_ANALYSIS_CURRENT_VERSION,
    depth: a.depth,
    verdicts: a.verdicts,
    whiteWin: a.whiteWin,
    accuracyWhite: a.accuracyWhite,
    accuracyBlack: a.accuracyBlack,
    pass: a.pass ?? 'full',
    evalSource: a.evalSource,
    nodes: a.nodes,
  }
}

/** Review-grade: every ply searched at the bulk depth by this app's engine. */
export function isFullAnalysis(a: GameAnalysis): boolean {
  return a.pass === 'full'
}

/**
 * Lenient decoding like the Swift `init(from:)`: throws when a required field is missing or any
 * verdict fails (Swift decodes `[Verdict]` strictly here). Missing `pass` = full (data from
 * before quick passes); an unknown pass is not trusted as full.
 */
export function decodeGameAnalysis(json: unknown): GameAnalysis {
  if (typeof json !== 'object' || json === null) throw new Error('analysis')
  const o = json as Record<string, unknown>
  const int = (k: string) => {
    const v = o[k]
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(k)
    return v
  }
  const num = (k: string) => {
    const v = o[k]
    if (typeof v !== 'number') throw new Error(k)
    return v
  }
  if (!Array.isArray(o.verdicts)) throw new Error('verdicts')
  if (!Array.isArray(o.whiteWin) || !o.whiteWin.every((x) => typeof x === 'number')) throw new Error('whiteWin')
  let pass: AnalysisPass
  if (typeof o.pass === 'string') pass = o.pass === 'full' || o.pass === 'quick' ? o.pass : 'quick'
  else pass = 'full'
  return {
    version: int('version'),
    depth: int('depth'),
    verdicts: o.verdicts.map(decodeVerdict),
    whiteWin: o.whiteWin as number[],
    accuracyWhite: num('accuracyWhite'),
    accuracyBlack: num('accuracyBlack'),
    pass,
    evalSource: typeof o.evalSource === 'string' ? o.evalSource : undefined,
    nodes: typeof o.nodes === 'number' && Number.isInteger(o.nodes) ? o.nodes : undefined,
  }
}
