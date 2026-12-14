// Port of App/Features/Guess/GuessModel.swift: "Guess the move" on a saved, analysed game: the
// user picks a side, and at each of that side's moves the board waits for a guess, scored against
// the engine from the saved analysis (best 3, within 50 cp 2, within 150 cp 1). The reveal shows
// the guess, the game's move and the best move; the other side's moves play themselves.
import type { GameAnalysis } from '../../core/analysis/GameAnalysis'
import { GuessScoring, type GuessResult } from '../../core/analysis/GuessScoring'
import { moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { PieceTracker } from '../../core/display/PieceTracker'
import type { ChessEngine } from '../../core/engine/EngineTypes'
import type { GameSnapshot } from '../../core/persistence/GameSnapshot'
import { Rules, type Color, type Square } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { Observable } from '../../ui/observable'
import type { PlayerBarModel } from '../shared/GameParts'
import { tray } from '../shared/material'
import { REVIEW_DEPTH } from '../review/ReviewModel'
import { uciSquarePair } from '../review/comment'

export type GuessPhase =
  | { kind: 'choosing' }
  | { kind: 'guessing' }
  | { kind: 'grading'; san: string }
  | { kind: 'revealed'; result: GuessResult }
  | { kind: 'failed'; uci: string }
  | { kind: 'finished' }

export class GuessModel extends Observable {
  readonly snapshot: GameSnapshot
  readonly analysis: GameAnalysis
  readonly opponentName: string
  readonly userAvatar: string
  readonly opponentAvatar: string | undefined
  /** Pro games: both players by name (no "you"), their photos, and the opening skipped. */
  readonly names: Record<Color, string> | undefined
  readonly avatars: Partial<Record<Color, string>> | undefined
  phase: GuessPhase = { kind: 'choosing' }
  side: Color
  orientation: Color
  ply = 0
  results: GuessResult[] = []

  private readonly engine: ChessEngine
  private abort: AbortController | undefined
  private positionCache: { ply: number; fen: string; tracker: PieceTracker } | undefined

  /** The side came with the link (the daily GM game): no side picker. */
  readonly sideChosen: boolean

  constructor(o: {
    snapshot: GameSnapshot
    analysis: GameAnalysis
    opponentName: string
    userAvatar: string
    opponentAvatar?: string
    engine: ChessEngine
    names?: Record<Color, string>
    avatars?: Partial<Record<Color, string>>
    side?: Color
  }) {
    super()
    this.snapshot = o.snapshot
    this.analysis = o.analysis
    this.opponentName = o.opponentName
    this.userAvatar = o.userAvatar
    this.opponentAvatar = o.opponentAvatar
    this.engine = o.engine
    this.names = o.names
    this.avatars = o.avatars
    this.side = o.side ?? o.snapshot.userColor
    this.sideChosen = o.side !== undefined
    this.orientation = this.side
  }

  /** A pro game: both sides are named players. */
  get isPro(): boolean {
    return this.names !== undefined
  }

  /** Guessing your own moves (never in a pro game). */
  get guessingSelf(): boolean {
    return !this.isPro && this.side === this.snapshot.userColor
  }

  plies(color: Color): number[] {
    return this.analysis.verdicts
      // Pro games start after the opening book: the guesses are the player's own ideas.
      .filter((v) => v.mover === color && v.ply <= this.snapshot.moves.length && !(this.isPro && v.classification === 'book'))
      .map((v) => v.ply)
      .sort((a, b) => a - b)
  }

  get guessPlies(): number[] {
    return this.plies(this.side)
  }

  get progress(): { done: number; total: number } {
    const plies = this.guessPlies
    const i = plies.indexOf(this.ply)
    const index = i < 0 ? plies.length : i
    const done = this.phase.kind === 'revealed' ? index + 1 : index
    return { done: Math.min(done, plies.length), total: plies.length }
  }

  name(color: Color): string {
    if (this.names) return this.names[color]
    return color === this.snapshot.userColor ? t('You') : this.opponentName
  }

  choose(color: Color): void {
    this.side = color
    this.orientation = color
    this.changed()
  }

  flip(): void {
    this.orientation = this.orientation === 'w' ? 'b' : 'w'
    this.changed()
  }

  // MARK: Flow

  start(): void {
    this.results = []
    this.orientation = this.side
    const first = this.guessPlies[0]
    if (first === undefined) this.phase = { kind: 'finished' }
    else {
      this.ply = first
      this.phase = { kind: 'guessing' }
    }
    this.changed()
  }

  guess(uci: string): boolean {
    if (this.phase.kind !== 'guessing') return false
    const applied = Rules.apply(uci, this.displayedFen)
    if (!applied) return false
    this.phase = { kind: 'grading', san: applied.san }
    this.grade(uci)
    this.changed()
    return true
  }

  private grade(uci: string): void {
    const ply = this.ply
    this.abort?.abort()
    const abort = new AbortController()
    this.abort = abort
    GuessScoring.grade(uci, ply, this.snapshot.startFen, this.snapshot.moves, this.analysis, this.engine, REVIEW_DEPTH, abort.signal).then(
      (result) => {
        if (abort.signal.aborted || this.ply !== ply) return
        if (result) {
          this.results = [...this.results, result]
          this.phase = { kind: 'revealed', result }
        } else {
          this.phase = { kind: 'guessing' }
        }
        this.changed()
      },
      () => {
        if (abort.signal.aborted || this.ply !== ply) return
        this.phase = { kind: 'failed', uci }
        this.changed()
      },
    )
  }

  retry(): void {
    if (this.phase.kind !== 'failed') return
    const uci = this.phase.uci
    this.phase = { kind: 'grading', san: Rules.apply(uci, this.displayedFen)?.san ?? uci }
    this.grade(uci)
    this.changed()
  }

  next(): void {
    const plies = this.guessPlies
    const index = plies.indexOf(this.ply)
    if (index < 0 || index + 1 >= plies.length) this.phase = { kind: 'finished' }
    else {
      this.ply = plies[index + 1]
      this.phase = { kind: 'guessing' }
    }
    this.changed()
  }

  skip(): void {
    if (this.phase.kind !== 'guessing' && this.phase.kind !== 'failed') return
    this.abort?.abort()
    this.next()
  }

  finish(): void {
    this.abort?.abort()
    this.phase = { kind: 'finished' }
    this.changed()
  }

  cancel(): void {
    this.abort?.abort()
  }

  restart(): void {
    this.abort?.abort()
    this.results = []
    this.ply = 0
    this.phase = { kind: 'choosing' }
    this.changed()
  }

  get revealed(): GuessResult | undefined {
    return this.phase.kind === 'revealed' ? this.phase.result : undefined
  }

  // MARK: Board

  /** The game's moves up to the board's position (the strip beside the board). */
  get playedMoves(): { ply: number; san: string }[] {
    if (this.phase.kind === 'choosing' || this.phase.kind === 'finished') return []
    return this.snapshot.sans.slice(0, Math.max(0, this.ply - 1)).map((san, i) => ({ ply: i + 1, san }))
  }

  get displayedFen(): string {
    return this.position(Math.max(0, this.ply - 1)).fen
  }
  get displayedTracker(): PieceTracker {
    return this.position(Math.max(0, this.ply - 1)).tracker
  }

  private position(count: number): { fen: string; tracker: PieceTracker } {
    if (this.positionCache?.ply === count) return this.positionCache
    let fen = this.snapshot.startFen
    let tracker = PieceTracker.fromFen(fen)
    for (const uci of this.snapshot.moves.slice(0, count)) {
      const applied = Rules.apply(uci, fen)
      if (!applied) break
      tracker = tracker.apply(uci, fen)
      fen = applied.fenAfter
    }
    this.positionCache = { ply: count, fen, tracker }
    return this.positionCache
  }

  get lastMove(): { from: Square; to: Square } | undefined {
    if (this.ply <= 1 || this.phase.kind === 'choosing') return undefined
    return uciSquarePair(this.snapshot.moves[this.ply - 2])
  }

  get interactive(): boolean {
    return this.phase.kind === 'guessing'
  }

  /** On the reveal: the guess, the game's move and the best move as arrows in class colours. */
  get arrows(): { from: Square; to: Square; color: string }[] {
    const r = this.revealed
    if (!r) return []
    const seen = new Set<string>()
    const out: { from: Square; to: Square; color: string }[] = []
    const entries: [string, MoveClass][] = [
      [r.bestUci, 'best'],
      [r.playedUci, r.playedClass],
      [r.guessUci, r.guessClass],
    ]
    for (const [uci, c] of entries) {
      if (seen.has(uci)) continue
      seen.add(uci)
      const sq = uciSquarePair(uci)
      if (sq) out.push({ ...sq, color: `var(--class-${c})` })
    }
    return out
  }

  get badges(): Partial<Record<Square, MoveClass>> {
    const r = this.revealed
    return r ? { [r.guessUci.slice(2, 4)]: r.guessClass } : {}
  }

  get statusText(): string {
    const p = this.phase
    switch (p.kind) {
      case 'choosing':
        return this.sideChosen && this.isPro ? t("Find %@'s move", this.name(this.side)) : t('Pick a side to guess')
      case 'guessing': {
        const n = Math.floor((this.ply + 1) / 2)
        return this.guessingSelf ? t('Move %lld · what would you play?', n) : t('Move %lld · what would %@ play?', n, this.name(this.side))
      }
      case 'grading':
        return t('Checking %@…', p.san)
      case 'failed':
        return t("Couldn't check that move")
      case 'revealed':
        return `${p.result.guessSan} · ${moveClassLabel(p.result.guessClass)} ${moveClassGlyph(p.result.guessClass)}`
      case 'finished':
        return ''
    }
  }

  // MARK: Score

  get total(): { points: number; max: number } {
    return GuessScoring.total(this.results)
  }

  get gameTotal(): number {
    return this.results.reduce((sum, r) => {
      const v = this.analysis.verdicts.find((x) => x.ply === r.ply)
      return sum + GuessScoring.points(r.playedUci === r.bestUci, v?.cpLoss ?? 0)
    }, 0)
  }

  get bestCount(): number {
    return this.results.filter((r) => r.points === GuessScoring.maxPoints).length
  }

  bar(color: Color): PlayerBarModel {
    const tr = tray(color, this.displayedFen)
    const isUser = color === this.snapshot.userColor
    const avatar = this.avatars ? this.avatars[color] : isUser ? this.userAvatar : this.opponentAvatar
    return { name: this.name(color), avatar, captured: tr.captured, materialLead: tr.lead }
  }
}
