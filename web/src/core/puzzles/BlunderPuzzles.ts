// Port of ChessCore/Puzzles/BlunderPuzzles.swift: turns the user's own mistakes into puzzles,
// the position before the bad move with the engine's best move (and best line, up to 3 plies).
// Own puzzles are synchronous; `fixIt` fills from the PuzzleBank (load it first).
import type { Verdict } from '../analysis/Classifier'
import type { MoveClass } from '../analysis/MoveClass'
import type { Motif } from '../analysis/Motifs'
import { isFreeplay, type GameSnapshot } from '../persistence/GameSnapshot'
import { Rules } from '../rules/Rules'
import { isServable, type Puzzle } from './Puzzle'
import { PuzzleBank } from './PuzzleBank'

const CLASSES: ReadonlySet<MoveClass> = new Set<MoveClass>(['mistake', 'blunder', 'miss'])

export interface BlunderPuzzlesApi {
  readonly classes: ReadonlySet<MoveClass>
  readonly maxPlies: number
  from(snapshot: GameSnapshot): Puzzle[]
  fixIt(motif: Motif, snapshots: GameSnapshot[], rating: number, count?: number): Puzzle[]
  id(gameId: string, ply: number): string
  puzzle(verdict: Verdict, snapshot: GameSnapshot): Puzzle | undefined
}

export const BlunderPuzzles: BlunderPuzzlesApi = {
  classes: CLASSES,
  maxPlies: 3,

  from(snapshot) {
    // Prefer the full analysis; fall back to the live grades saved with the game.
    const verdicts = snapshot.analysis?.verdicts ?? snapshot.verdicts
    return verdicts
      .filter((v) => v.mover === snapshot.userColor && CLASSES.has(v.classification))
      .map((v) => BlunderPuzzles.puzzle(v, snapshot))
      .filter((p): p is Puzzle => p !== undefined)
      .filter((p) => {
        if (isServable(p)) return true
        console.error(`Dropped own-mistake puzzle ${p.id}: line ${p.moves.join(' ')} not playable from ${p.fen}`)
        return false
      })
  },

  /**
   * Profile's "Fix it" for one habit: the user's own positions with that motif first (newest
   * game first), then other own mistakes, then bank puzzles on the matching themes near
   * `rating`, up to `count`. `snapshots` newest first; analysis-board lines are skipped.
   */
  fixIt(motif, snapshots, rating, count = 5) {
    const own = snapshots.filter((s) => !isFreeplay(s)).flatMap((s) => BlunderPuzzles.from(s))
    const matching = own.filter((p) => p.themes.includes(motif))
    const picked = matching.slice(0, count)
    const ids = new Set(picked.map((p) => p.id))
    for (const p of own) {
      if (picked.length >= count) break
      if (ids.has(p.id)) continue
      picked.push(p)
      ids.add(p.id)
    }
    if (picked.length < count) {
      picked.push(...PuzzleBank.forWeakness(motif, rating, ids).slice(0, count - picked.length))
    }
    return picked
  },

  id(gameId, ply) {
    return `${gameId}-${ply}`
  },

  puzzle(verdict, snapshot) {
    const facts = verdict.facts
    let line = facts.bestPv.length === 0 ? [verdict.bestMove] : [...facts.bestPv]
    if (line[0] !== verdict.bestMove && verdict.bestMove !== '') line = [verdict.bestMove]
    line = line.slice(0, BlunderPuzzles.maxPlies)
    // The solution must end on the solver's move and every move must be legal.
    if (line.length % 2 === 0) line.pop()
    if (line.length === 0 || Rules.fen(facts.fenBefore, line) === undefined || line[0] === verdict.uci) return undefined

    const themes: string[] = [...verdict.motifs, verdict.classification]
    const rating = snapshot.playerRatingUsed
    const id = BlunderPuzzles.id(snapshot.id, verdict.ply)

    // Show the opponent's previous move as the setup move when the game has it.
    const moveIndex = verdict.ply - 1
    if (moveIndex >= 1 && moveIndex < snapshot.moves.length && snapshot.moves[moveIndex] === verdict.uci) {
      const before = Rules.fen(snapshot.startFen, snapshot.moves.slice(0, moveIndex - 1))
      if (before !== undefined && Rules.apply(snapshot.moves[moveIndex - 1], before)?.fenAfter === facts.fenBefore) {
        return {
          id, fen: before, moves: [snapshot.moves[moveIndex - 1], ...line], rating, themes, hasSetupMove: true, endsAfterKeyMove: true,
        }
      }
    }
    return { id, fen: facts.fenBefore, moves: line, rating, themes, hasSetupMove: false, endsAfterKeyMove: true }
  },
}
