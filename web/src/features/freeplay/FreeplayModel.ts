// Port of App/Features/Freeplay/FreeplayModel.swift: the analysis board: the user moves both
// colours from any position. Every move is graded live (LineGrader, depth 14); the shown position
// is searched for the eval bar and the best-move arrow (depth 14, or 20 with Deep). The line
// autosaves as an owner-less game (`source: freeplay`) that ratings and lists leave out.
// Playing a move at an earlier position replaces the rest of the line (no variations).
import type { Verdict } from '../../core/analysis/Classifier'
import { toCp } from '../../core/analysis/EvalMath'
import { LineGrader } from '../../core/analysis/LineGrader'
import { isNegativeClass, moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { OpeningBook } from '../../core/analysis/OpeningBook'
import { PieceTracker } from '../../core/display/PieceTracker'
import type { AnalysisResult, ChessEngine } from '../../core/engine/EngineTypes'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import { makeSnapshot, SnapshotSource, type GameResult, type GameSnapshot } from '../../core/persistence/GameSnapshot'
import { Rules, type Color, type GameState, type Square } from '../../core/rules/Rules'
import { saveGame } from '../../data/db'
import { t } from '../../i18n'
import { Observable } from '../../ui/observable'
import { classicPieceAsset } from '../../ui/board/BoardLook'
import type { MoveStripItem, PlayerBarModel } from '../shared/GameParts'
import { tray } from '../shared/material'
import { uciSquarePair } from '../review/comment'

export const FREEPLAY_DEPTH = 14
export const FREEPLAY_DEEP_DEPTH = 20

const sideToMove = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w')

export class FreeplayModel extends Observable {
  startFen: string
  moves: string[] = []
  sans: string[] = []
  selectedPly = 0
  orientation: Color = 'w'
  showsBest = false
  private _deep = false
  positionEval: AnalysisResult | undefined
  evalFailed = false
  grader: LineGrader

  private readonly engine: ChessEngine
  private evalAbort: AbortController | undefined
  private evalKey: string | undefined
  private lastWhiteCp = 0
  private recordId = crypto.randomUUID().toUpperCase()
  private date = new Date()
  private saved = false
  private positionCache: { key: string; fen: string; tracker: PieceTracker } | undefined
  private unsubscribe: () => void
  private gradedCount = 0

  constructor(engine: ChessEngine, saved?: GameSnapshot, startFen: string = Rules.startFen) {
    super()
    this.engine = engine
    if (saved && saved.source === SnapshotSource.freeplay) {
      this.saved = true
      this.recordId = saved.id
      this.date = saved.date
      this.startFen = saved.startFen
      this.grader = new LineGrader(engine, saved.startFen, FREEPLAY_DEPTH)
      let fen = saved.startFen
      for (const uci of saved.moves) {
        const applied = Rules.apply(uci, fen)
        if (!applied) break
        this.moves.push(uci)
        this.sans.push(applied.san)
        fen = applied.fenAfter
      }
      this.grader.restore(saved.verdicts.filter((v) => v.ply - 1 < this.moves.length && v.uci === this.moves[v.ply - 1]))
      this.moves.forEach((uci, i) => {
        if (!this.grader.verdicts.has(i + 1)) this.grader.enqueue(this.moves.slice(0, i), uci)
      })
      this.selectedPly = this.moves.length
    } else {
      this.startFen = startFen
      this.grader = new LineGrader(engine, startFen, FREEPLAY_DEPTH)
    }
    this.orientation = sideToMove(this.startFen) === 'b' && this.moves.length === 0 ? 'b' : 'w'
    this.unsubscribe = this.subscribeGrader()
  }

  private subscribeGrader(): () => void {
    return this.grader.subscribe(() => {
      // Grades landing are saved with the line.
      if (this.grader.verdicts.size !== this.gradedCount) {
        this.gradedCount = this.grader.verdicts.size
        void this.save()
      }
      this.changed()
    })
  }

  get deep(): boolean {
    return this._deep
  }
  set deep(on: boolean) {
    if (on === this._deep) return
    this._deep = on
    this.refreshEval()
    this.changed()
  }

  // MARK: Positions

  private position(ply: number): { fen: string; tracker: PieceTracker } {
    const prefix = this.moves.slice(0, ply)
    const key = `${this.startFen}|${prefix.join(' ')}`
    if (this.positionCache?.key === key) return this.positionCache
    let fen = this.startFen
    let tracker = PieceTracker.fromFen(fen)
    for (const uci of prefix) {
      const applied = Rules.apply(uci, fen)
      if (!applied) break
      tracker = tracker.apply(uci, fen)
      fen = applied.fenAfter
    }
    this.positionCache = { key, fen, tracker }
    return this.positionCache
  }

  get displayedFen(): string {
    return this.position(this.selectedPly).fen
  }
  get displayedTracker(): PieceTracker {
    return this.position(this.selectedPly).tracker
  }
  get displayedLastMove(): { from: Square; to: Square } | undefined {
    return this.selectedPly > 0 ? uciSquarePair(this.moves[this.selectedPly - 1]) : undefined
  }

  get state(): GameState {
    return Rules.state(this.displayedFen, this.moves.slice(0, this.selectedPly), this.startFen)
  }

  get isOver(): boolean {
    const k = this.state.kind
    return k !== 'active' && k !== 'check'
  }

  get interactive(): boolean {
    return !this.isOver
  }

  // MARK: Moves

  play(uci: string): boolean {
    const applied = Rules.apply(uci, this.displayedFen)
    if (!applied) return false
    if (this.selectedPly < this.moves.length && this.moves[this.selectedPly] === uci) {
      this.select(this.selectedPly + 1)
      return true
    }
    if (this.selectedPly < this.moves.length) {
      this.moves = this.moves.slice(0, this.selectedPly)
      this.sans = this.sans.slice(0, this.selectedPly)
      this.grader.discard(this.selectedPly)
    }
    this.grader.enqueue(this.moves, uci)
    this.moves = [...this.moves, uci]
    this.sans = [...this.sans, applied.san]
    this.selectedPly = this.moves.length
    this.refreshEval()
    void this.save()
    this.changed()
    return true
  }

  takeBack(): void {
    if (this.moves.length === 0) return
    this.moves = this.moves.slice(0, -1)
    this.sans = this.sans.slice(0, -1)
    this.grader.discard(this.moves.length)
    this.selectedPly = Math.min(this.selectedPly, this.moves.length)
    this.refreshEval()
    void this.save()
    this.changed()
  }

  get canTakeBack(): boolean {
    return this.moves.length > 0
  }

  select(ply: number): void {
    const clamped = Math.min(Math.max(0, ply), this.moves.length)
    if (clamped === this.selectedPly) return
    this.selectedPly = clamped
    this.refreshEval()
    this.changed()
  }

  step(delta: number): void {
    this.select(this.selectedPly + delta)
  }
  get canStepBack(): boolean {
    return this.selectedPly > 0
  }
  get canStepForward(): boolean {
    return this.selectedPly < this.moves.length
  }

  flip(): void {
    this.orientation = this.orientation === 'w' ? 'b' : 'w'
    this.changed()
  }

  toggleBest(): void {
    this.showsBest = !this.showsBest
    this.changed()
  }

  /** A new board from `fen` (the editor's position): a new saved line. */
  reset(fen: string): void {
    this.evalAbort?.abort()
    this.unsubscribe()
    this.grader.reset()
    this.startFen = fen
    this.grader = new LineGrader(this.engine, fen, FREEPLAY_DEPTH)
    this.gradedCount = 0
    this.unsubscribe = this.subscribeGrader()
    this.moves = []
    this.sans = []
    this.selectedPly = 0
    this.showsBest = false
    this.positionEval = undefined
    this.evalKey = undefined
    this.saved = false
    this.recordId = crypto.randomUUID().toUpperCase()
    this.date = new Date()
    this.orientation = sideToMove(fen)
    this.refreshEval()
    this.changed()
  }

  // MARK: Engine

  get depth(): number {
    return this._deep ? FREEPLAY_DEEP_DEPTH : FREEPLAY_DEPTH
  }

  private get currentKey(): string {
    return `${this.depth}|${this.startFen}|${this.moves.slice(0, this.selectedPly).join(' ')}`
  }

  /** Searches the shown position (once per position and depth). A newer position cancels the older search. */
  refreshEval(): void {
    const key = this.currentKey
    if (key === this.evalKey && !this.evalFailed) return
    this.evalKey = key
    this.evalFailed = false
    this.evalAbort?.abort()
    if (this.isOver) {
      this.positionEval = undefined
      return
    }
    const abort = new AbortController()
    this.evalAbort = abort
    const fen = this.displayedFen
    this.engine
      .analyze({ startFen: this.startFen, moves: this.moves.slice(0, this.selectedPly), depth: this.depth, multiPV: 2 }, abort.signal)
      .then(
        (result) => {
          if (abort.signal.aborted || this.evalKey !== key) return
          this.positionEval = result
          const score = result.lines[0]?.score
          if (score) this.lastWhiteCp = toCp(score, sideToMove(fen))
          this.changed()
        },
        () => {
          if (abort.signal.aborted || this.evalKey !== key) return
          this.evalFailed = true
          this.changed()
        },
      )
  }

  private get currentEval(): AnalysisResult | undefined {
    return this.evalKey === this.currentKey ? this.positionEval : undefined
  }

  cancel(): void {
    this.evalAbort?.abort()
    this.evalAbort = undefined
    this.unsubscribe()
  }

  get whiteCp(): number {
    const s = this.state
    if (s.kind === 'checkmate') return s.winner === 'w' ? 10000 : -10000
    if (this.isOver) return 0
    const score = this.currentEval?.lines[0]?.score
    if (score) return toCp(score, sideToMove(this.displayedFen))
    const v = this.selectedVerdict
    if (v) return v.evalWhiteCp
    return this.lastWhiteCp
  }

  get bestMove(): { from: Square; to: Square } | undefined {
    const best = this.currentEval?.bestMove
    return best ? uciSquarePair(best) : undefined
  }

  get arrows(): { from: Square; to: Square; color: string }[] {
    const best = this.bestMove
    return this.showsBest && best ? [{ ...best, color: 'var(--color-accent)' }] : []
  }

  // MARK: Grades

  get selectedVerdict(): Verdict | undefined {
    return this.selectedPly > 0 ? this.grader.verdicts.get(this.selectedPly) : undefined
  }

  get marks(): Partial<Record<Square, MoveClass>> {
    const v = this.selectedVerdict
    return v ? { [v.uci.slice(2, 4)]: v.classification } : {}
  }

  get stripItems(): MoveStripItem[] {
    return this.sans.map((san, i) => ({ ply: i + 1, san, moveClass: this.grader.verdicts.get(i + 1)?.classification }))
  }

  // MARK: Text

  get subtitle(): string {
    const opening = OpeningBook.deepest(this.startFen, this.moves.slice(0, this.selectedPly))?.name
    if (opening) return opening
    return this.startFen === Rules.startFen ? t('Start position') : t('Your position')
  }

  get statusText(): string {
    const s = this.state
    switch (s.kind) {
      case 'checkmate':
        return s.winner === 'w' ? t('Checkmate · White wins') : t('Checkmate · Black wins')
      case 'stalemate':
        return t('Stalemate · draw')
      case 'insufficientMaterial':
        return t('Draw · not enough material')
      case 'threefold':
        return t('Draw · threefold repetition')
      case 'fiftyMove':
        return t('Draw · fifty-move rule')
      default:
        break
    }
    if (this.grader.hasError) return t('Analysis stopped')
    if (this.selectedPly > 0) {
      const san = this.sans[this.selectedPly - 1]
      const v = this.selectedVerdict
      if (!v) return t('Checking %@…', san)
      const label = moveClassLabel(v.classification)
      const glyph = moveClassGlyph(v.classification)
      if (isNegativeClass(v.classification) && v.bestSan !== '' && v.bestSan !== v.san) return t('%@ · %@ %@ · best %@', v.san, label, glyph, v.bestSan)
      return `${v.san} · ${label} ${glyph}`
    }
    return sideToMove(this.displayedFen) === 'w' ? t('White to move') : t('Black to move')
  }

  bar(color: Color): PlayerBarModel {
    const tr = tray(color, this.displayedFen)
    return { name: color === 'w' ? t('White') : t('Black'), avatar: classicPieceAsset(`${color}k`), captured: tr.captured, materialLead: tr.lead }
  }

  // MARK: Saving

  get snapshot(): GameSnapshot {
    const finalFen = Rules.fen(this.startFen, this.moves) ?? this.startFen
    const s = Rules.state(finalFen, this.moves, this.startFen)
    let result: GameResult = '*'
    if (s.kind === 'checkmate') result = s.winner === 'w' ? '1-0' : '0-1'
    else if (s.kind !== 'active' && s.kind !== 'check') result = '1/2-1/2'
    return makeSnapshot({
      id: this.recordId,
      date: this.date,
      botId: '',
      userColor: 'w',
      mode: 'silent',
      startFen: this.startFen,
      moves: this.moves,
      sans: this.sans,
      result,
      verdicts: [...this.grader.verdicts.values()].sort((a, b) => a.ply - b.ply),
      analysisVersion: 1,
      playerRatingUsed: PlayerProfile.defaultRating,
      openingName: OpeningBook.deepest(this.startFen, this.moves)?.name,
      source: SnapshotSource.freeplay,
    })
  }

  /** Writes the line; an empty fresh board is not saved. */
  async save(): Promise<void> {
    if (!this.saved && this.moves.length === 0) return
    this.saved = true
    try {
      await saveGame(this.snapshot)
    } catch {
      // storage blocked: the line lasts for this visit
    }
  }
}
