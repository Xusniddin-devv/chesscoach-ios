// Port of ChessCore/Analysis/GameAnalyzer.swift.
import {
  EngineCancelled,
  type AnalysisRequest,
  type AnalysisResult,
  type ChessEngine,
  type Score,
} from '../engine/EngineTypes'
import { Rules, type Color } from '../rules/Rules'
import { roundHalfAway } from '../util'
import { gameAccuracy } from './Accuracy'
import { classifyPlayed, type Verdict } from './Classifier'
import { toCp, winPercent } from './EvalMath'
import { makeGameAnalysis, type AnalysisPass, type GameAnalysis } from './GameAnalysis'
import { OpeningBook } from './OpeningBook'

export type GameAnalyzerError =
  | { kind: 'illegalMove'; ply: number; uci: string }
  | { kind: 'invalidStartFen' }

export class GameAnalyzerFailure extends Error {
  readonly error: GameAnalyzerError
  constructor(error: GameAnalyzerError) {
    super(error.kind === 'illegalMove' ? `illegal move ${error.uci} at ply ${error.ply}` : 'invalid start FEN')
    this.name = 'GameAnalyzerFailure'
    this.error = error
  }
}

export type AnalysisMode = { kind: 'full'; depth: number } | { kind: 'quick'; nodes: number; maxPly: number }

function sideToMove(fen: string): Color {
  return fen.split(' ').filter((s) => s !== '')[1] === 'b' ? 'b' : 'w'
}

/**
 * What to search in one game and how to turn the searches into a `GameAnalysis`.
 *
 * Full: every position at a fixed depth, MultiPV 2 (review grade). Quick: node-limited, MultiPV
 * 1, the opening-book prefix not searched (those plies are book) and nothing after `quickMaxPly`.
 * Quick plans read the OpeningBook: `await OpeningBook.load()` first.
 */
export class AnalysisPlan {
  /** Bulk review depth (global constraints). */
  static readonly fullDepth = 14
  /** Quick pass node limit. */
  static readonly quickNodes = 40_000
  /** Quick pass stops here: long endgames add time, rarely a new habit. */
  static readonly quickMaxPly = 120

  static readonly quick: AnalysisMode = { kind: 'quick', nodes: AnalysisPlan.quickNodes, maxPly: AnalysisPlan.quickMaxPly }
  static readonly full: AnalysisMode = { kind: 'full', depth: AnalysisPlan.fullDepth }

  readonly startFen: string
  readonly moves: string[]
  readonly mode: AnalysisMode
  /** FEN after each ply; index 0 is the start. */
  readonly fens: string[]
  readonly sans: string[]
  readonly movers: Color[]
  /** Plies covered: all of them for full, at most `maxPly` for quick. */
  readonly plies: number
  /** Quick only: the first `bookPlies` plies stay inside the opening book. */
  readonly bookPlies: number
  /** Position indices to search, in order. */
  readonly positions: number[]

  /** Throws `GameAnalyzerFailure` (illegalMove) on an illegal move. */
  constructor(startFen: string, moves: string[], mode: AnalysisMode) {
    const fens = [startFen]
    const sans: string[] = []
    const movers: Color[] = []
    moves.forEach((uci, i) => {
      const applied = Rules.apply(uci, fens[i])
      if (!applied) throw new GameAnalyzerFailure({ kind: 'illegalMove', ply: i, uci })
      movers.push(sideToMove(fens[i]))
      sans.push(applied.san)
      fens.push(applied.fenAfter)
    })
    this.startFen = startFen
    this.moves = moves
    this.mode = mode
    this.fens = fens
    this.sans = sans
    this.movers = movers
    if (mode.kind === 'full') {
      this.plies = moves.length
      this.bookPlies = 0
    } else {
      this.plies = Math.min(moves.length, Math.max(0, mode.maxPly))
      let book = 0
      while (book < this.plies && OpeningBook.lookup(fens[book + 1]) !== undefined) book += 1
      this.bookPlies = book
    }
    this.positions = []
    for (let i = this.bookPlies; i <= this.plies; i++) this.positions.push(i)
  }

  get pass(): AnalysisPass {
    return this.mode.kind === 'full' ? 'full' : 'quick'
  }

  request(position: number): AnalysisRequest {
    const moves = this.moves.slice(0, position)
    if (this.mode.kind === 'full') {
      return { startFen: this.startFen, moves, depth: this.mode.depth, multiPV: 2 }
    }
    return { startFen: this.startFen, moves, depth: 0, multiPV: 1, nodes: this.mode.nodes }
  }

  /**
   * The analysis from one result per position in `positions` (a missing one counts as 0.00).
   * `evalSource` marks evals that came from a platform; such an analysis is always quick.
   */
  assemble(results: Map<number, AnalysisResult>, evalSource?: string): GameAnalysis {
    const zero: AnalysisResult = { bestMove: '', lines: [{ multipv: 1, depth: 0, score: { cp: 0 }, pv: [] }] }
    const zeroScore: Score = { cp: 0 }
    const bookResult = results.get(this.bookPlies)
    const bookWhiteCp =
      bookResult !== undefined ? toCp(bookResult.lines[0]?.score ?? zeroScore, sideToMove(this.fens[this.bookPlies])) : undefined
    const filled: AnalysisResult[] = []
    for (let i = 0; i <= this.plies; i++) {
      const r = results.get(i)
      if (r) {
        filled.push(r)
      } else if (i < this.bookPlies && bookWhiteCp !== undefined) {
        const stm = sideToMove(this.fens[i])
        const score: Score = { cp: Math.trunc(roundHalfAway(stm === 'w' ? bookWhiteCp : -bookWhiteCp)) }
        filled.push({ bestMove: '', lines: [{ multipv: 1, depth: 0, score, pv: [] }] })
      } else {
        filled.push(zero)
      }
    }
    const whiteWin: number[] = []
    for (let i = 0; i <= this.plies; i++) {
      const score = filled[i].lines[0]?.score ?? zeroScore
      const w = winPercent(toCp(score, sideToMove(this.fens[i])))
      whiteWin.push(Number.isFinite(w) ? Math.min(Math.max(w, 0), 100) : 50)
    }
    const verdicts: Verdict[] = []
    for (let i = 0; i < this.plies; i++) {
      const v = classifyPlayed({
        fenBefore: this.fens[i],
        fenAfter: this.fens[i + 1],
        playedUci: this.moves[i],
        playedSan: this.sans[i],
        mover: this.movers[i],
        ply: i + 1,
        before: filled[i],
        after: filled[i + 1],
      })
      if (i < this.bookPlies) {
        v.classification = 'book'
        v.motifs = []
      }
      verdicts.push(v)
    }
    const accuracy = gameAccuracy(whiteWin, this.movers.slice(0, this.plies))
    let depth: number
    let nodes: number | undefined
    if (this.mode.kind === 'full') {
      depth = evalSource === undefined ? this.mode.depth : 0
      nodes = undefined
    } else {
      const depths = [...results.values()].map((r) => r.lines[0]?.depth).filter((d): d is number => d !== undefined)
      depth = depths.length ? Math.max(...depths) : 0
      nodes = this.mode.nodes
    }
    return makeGameAnalysis({
      depth,
      verdicts,
      whiteWin,
      accuracyWhite: Number.isFinite(accuracy.white) ? accuracy.white : 100,
      accuracyBlack: Number.isFinite(accuracy.black) ? accuracy.black : 100,
      pass: evalSource === undefined ? this.pass : 'quick',
      evalSource,
      nodes,
    })
  }

  static sideToMove(fen: string): Color {
    return sideToMove(fen)
  }
}

/**
 * Bulk both-colour analysis of one finished game: every planned position is searched once,
 * then each ply is classified from the search before and after it.
 */
export class GameAnalyzer {
  readonly engine: ChessEngine
  readonly mode: AnalysisMode

  /** `mode` may be a depth (full pass at that depth, default 14) or an AnalysisMode. */
  constructor(engine: ChessEngine, mode: number | AnalysisMode = 14) {
    this.engine = engine
    this.mode = typeof mode === 'number' ? { kind: 'full', depth: mode } : mode
  }

  get depth(): number {
    return this.mode.kind === 'full' ? this.mode.depth : 0
  }

  /**
   * Throws on any engine error (the caller may retry) and `EngineCancelled` when `signal` fires.
   * `progress(done, total)` fires after each searched position.
   */
  async analyze(
    startFen: string,
    moves: string[],
    progress: (done: number, total: number) => void = () => {},
    signal?: AbortSignal,
  ): Promise<GameAnalysis> {
    const plan = new AnalysisPlan(startFen, moves, this.mode)
    const results = new Map<number, AnalysisResult>()
    for (let n = 0; n < plan.positions.length; n++) {
      if (signal?.aborted) throw new EngineCancelled()
      const position = plan.positions[n]
      results.set(position, await this.engine.analyze(plan.request(position), signal))
      progress(n + 1, plan.positions.length)
    }
    return plan.assemble(results)
  }
}
