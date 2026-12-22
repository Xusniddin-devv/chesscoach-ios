// Port of ChessCore/Import/PlatformEvals.swift: a platform's per-ply evals → a quick analysis.
import { AnalysisPlan } from '../analysis/GameAnalyzer'
import type { GameAnalysis } from '../analysis/GameAnalysis'
import type { AnalysisResult, Score } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { PGNImporter } from './PGNImport'
import { platformEvalHasScore, type PlatformEval } from './ImportTypes'

export interface PlatformEvalsApi {
  /**
   * A quick analysis from a platform's per-ply evals, graded with this app's rules, or
   * undefined when the evals don't cover every ply. A game ending in mate or stalemate may
   * lack the final position's eval (Lichess omits it); it is filled from the rules.
   */
  analysis(startFen: string, moves: string[], evals: PlatformEval[], source: string): GameAnalysis | undefined
  /** Mate 0 / draw for a position with no legal moves, White's point of view. */
  terminalEval(fen: string): PlatformEval | undefined
  /** SAN line → UCI moves, stopping at the first one that doesn't parse. */
  line(san: string, fen: string): string[]
}

export const PlatformEvals: PlatformEvalsApi = {
  analysis(startFen, moves, evalsIn, source) {
    if (moves.length === 0) return undefined
    let plan: AnalysisPlan
    try {
      plan = new AnalysisPlan(startFen, moves, { kind: 'full', depth: 0 })
    } catch {
      return undefined
    }
    const evals = [...evalsIn]
    if (evals.length === moves.length - 1) {
      const terminal = PlatformEvals.terminalEval(plan.fens[moves.length])
      if (terminal) evals.push(terminal)
    }
    if (evals.length !== moves.length || !evals.every(platformEvalHasScore)) return undefined

    // Position p (after p plies) is evals[p - 1]; the start takes ply 1's eval.
    const results = new Map<number, AnalysisResult>()
    for (let p = 0; p <= moves.length; p++) {
      const ev = evals[Math.max(0, p - 1)]
      const stm = AnalysisPlan.sideToMove(plan.fens[p])
      const sign = stm === 'w' ? 1 : -1
      const score: Score = ev.mate !== undefined ? { mate: ev.mate * sign } : { cp: (ev.cp ?? 0) * sign }
      // evals[p].best is the best move in position p.
      const next = p < evals.length ? evals[p] : undefined
      const best = next?.best !== undefined && Rules.apply(next.best, plan.fens[p]) !== undefined ? next.best : ''
      const pv = next?.variation !== undefined ? PlatformEvals.line(next.variation, plan.fens[p]) : best === '' ? [] : [best]
      results.set(p, { bestMove: best, lines: [{ multipv: 1, depth: 0, score, pv }] })
    }
    return plan.assemble(results, source)
  },

  terminalEval(fen) {
    if (Rules.legalMoveCount(fen) !== 0) return undefined
    // Mate 0 converts to "the side to move is mated" whichever side that is.
    return Rules.isCheckmate(fen) ? { mate: 0 } : { cp: 0 }
  },

  line(san, fen) {
    let current = fen
    const out: string[] = []
    for (const token of san.split(' ').filter((x) => x !== '')) {
      const uci = PGNImporter.uci(token, current)
      const applied = uci !== undefined ? Rules.apply(uci, current) : undefined
      if (uci === undefined || !applied) break
      out.push(uci)
      current = applied.fenAfter
    }
    return out
  },
}
