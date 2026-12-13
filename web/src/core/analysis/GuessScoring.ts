// Port of ChessCore/Analysis/GuessScoring.swift.
import type { ChessEngine } from '../engine/EngineTypes'
import { Rules } from '../rules/Rules'
import { classifyPlayed } from './Classifier'
import type { GameAnalysis } from './GameAnalysis'
import type { MoveClass } from './MoveClass'

/** One guess in "Guess the move". `id` is the ply. */
export interface GuessResult {
  ply: number
  guessUci: string
  guessSan: string
  /** The guess graded like a played move. */
  guessClass: MoveClass
  cpLoss: number
  playedUci: string
  playedSan: string
  playedClass: MoveClass
  bestUci: string
  bestSan: string
  points: number
}

export const guessMatchedGame = (r: GuessResult): boolean => r.guessUci === r.playedUci
export const guessMatchedBest = (r: GuessResult): boolean => r.guessUci === r.bestUci

export interface GuessScoringApi {
  readonly maxPoints: number
  readonly closeCp: number
  readonly nearCp: number
  points(isBest: boolean, cpLoss: number): number
  grade(
    guess: string, ply: number, startFen: string, moves: string[], analysis: GameAnalysis,
    engine: ChessEngine, depth?: number, signal?: AbortSignal,
  ): Promise<GuessResult | undefined>
  total(results: GuessResult[]): { points: number; max: number }
}

/**
 * Scoring for "Guess the move": the engine's best move = 3 points, a move within 50 cp of it
 * = 2, within 150 cp = 1, anything else 0.
 */
export const GuessScoring: GuessScoringApi = {
  maxPoints: 3,
  closeCp: 50,
  nearCp: 150,

  points(isBest: boolean, cpLoss: number): number {
    if (isBest) return 3
    const loss = Math.max(0, cpLoss)
    if (loss <= GuessScoring.closeCp) return 2
    if (loss <= GuessScoring.nearCp) return 1
    return 0
  },

  /**
   * Grades `guess` at `ply` (1-based) of a game with a saved analysis. The game's own move and
   * the saved best move need no engine; any other move is searched before and after (depth
   * `depth`, MultiPV 3) and classified like a played move. Undefined when the ply has no verdict
   * or the guess is illegal.
   */
  async grade(guess, ply, startFen, moves, analysis, engine, depth = 14, signal) {
    if (ply < 1 || ply > moves.length) return undefined
    const saved = analysis.verdicts.find((v) => v.ply === ply)
    if (!saved) return undefined
    const fenBefore = Rules.fen(startFen, moves.slice(0, ply - 1))
    if (fenBefore === undefined) return undefined
    const applied = Rules.apply(guess, fenBefore)
    if (!applied) return undefined
    const played = moves[ply - 1]
    const bestUci = saved.bestMove === '' ? played : saved.bestMove
    const bestSan = saved.bestSan === '' ? bestUci : saved.bestSan

    const result = (moveClass: MoveClass, cpLoss: number, isBest: boolean): GuessResult => ({
      ply, guessUci: guess, guessSan: applied.san, guessClass: moveClass, cpLoss,
      playedUci: played, playedSan: saved.san, playedClass: saved.classification,
      bestUci, bestSan, points: GuessScoring.points(isBest, cpLoss),
    })

    if (guess === played) return result(saved.classification, saved.cpLoss, guess === bestUci)
    if (guess === bestUci) return result('best', 0, true)
    const history = moves.slice(0, ply - 1)
    const before = await engine.analyze({ startFen, moves: history, depth, multiPV: 3 }, signal)
    const after = await engine.analyze({ startFen, moves: [...history, guess], depth, multiPV: 3 }, signal)
    const verdict = classifyPlayed({
      fenBefore, fenAfter: applied.fenAfter, playedUci: guess, playedSan: applied.san,
      mover: saved.mover, ply, before, after,
    })
    // A fresh search may prefer the guess over the saved best move: then it is best too.
    const isBest = verdict.bestMove === guess
    return result(verdict.classification, isBest ? 0 : verdict.cpLoss, isBest)
  },

  /** The final tally: total points and the most there were. */
  total(results: GuessResult[]) {
    return { points: results.reduce((a, r) => a + r.points, 0), max: results.length * GuessScoring.maxPoints }
  },
}
