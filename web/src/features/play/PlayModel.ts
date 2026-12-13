// Port of App/Features/Play/PlayModel.swift: the Play screen's state on top of one GameSession:
// viewing history, board decorations, the hint, captured material, the game-over summary
// analysis and saving the game (autosaved after every move, finally after the last grades).
import type { Verdict } from '../../core/analysis/Classifier'
import type { GameAnalysis } from '../../core/analysis/GameAnalysis'
import { GameAnalyzer } from '../../core/analysis/GameAnalyzer'
import { keyMoment, moveClassCounts } from '../../core/analysis/GameSummary'
import { moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { OpeningBook } from '../../core/analysis/OpeningBook'
import { userAccuracyFromVerdicts } from '../../core/analysis/UserAccuracy'
import { PieceTracker } from '../../core/display/PieceTracker'
import type { ChessEngine } from '../../core/engine/EngineTypes'
import { GameSession, type GamePhase } from '../../core/play/GameSession'
import type { Bot } from '../../core/play/Bots'
import type { GameSnapshot, PlayMode } from '../../core/persistence/GameSnapshot'
import { Rules, type Color, type Square } from '../../core/rules/Rules'
import { deleteGame, saveGame } from '../../data/db'
import { t } from '../../i18n'
import { Observable } from '../../ui/observable'
import type { MoveStripItem, PlayerBarModel } from '../shared/GameParts'
import { tray } from '../shared/material'

export type Outcome = 'won' | 'lost' | 'draw'

/** Review depth (ReviewModel.depth): the summary analysis is stored and reused by Review. */
export const REVIEW_DEPTH = 14
/** Move 12 is ply 23 / 24. */
const OPENING_PLIES = 24
const MAX_GRADE_RETRIES = 2

export class PlayModel extends Observable {
  readonly session: GameSession
  orientation: Color
  userAvatar: string
  hintUnavailable = false
  isHinting = false
  isSaved = false
  isSaving = false
  savedGameId: string | undefined

  summaryAnalysis: GameAnalysis | undefined
  /** 0…1 while the summary analysis runs. */
  summaryProgress: number | undefined
  private summaryAbort: AbortController | undefined
  private summaryCancelled = false
  private summaryDone: Promise<void> | undefined

  private storedViewedPly: number | undefined
  private movesWhenViewingStarted = 0
  private historyCache: { key: string; fen: string; tracker: PieceTracker } | undefined
  private openingCache: { key: string; name: string | undefined } | undefined
  private unsubscribe: () => void
  private autosaveTimer: ReturnType<typeof setTimeout> | undefined
  private disposed = false

  constructor(o: { bot: Bot; userColor: Color; mode: PlayMode; engine: ChessEngine; playerRating: number; userAvatar: string }) {
    super()
    this.session = new GameSession({ bot: o.bot, userColor: o.userColor, mode: o.mode, engine: o.engine, playerRating: o.playerRating })
    this.orientation = o.userColor
    this.userAvatar = o.userAvatar
    let lastCount = 0
    this.unsubscribe = this.session.subscribe(() => {
      if (this.interruption) this.storedViewedPly = undefined // the coach talks about the live position
      if (this.session.moves.length !== lastCount) {
        lastCount = this.session.moves.length
        this.scheduleAutosave()
      }
      this.changed()
    })
  }

  start(): void {
    this.session.start()
  }

  dispose(): void {
    this.disposed = true
    this.unsubscribe()
    this.cancelSummaryAnalysis()
    // Stops a running bot search (the session has no other way to let go of the engine).
    if (!this.isOver) this.session.resign()
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer)
  }

  get bot(): Bot {
    return this.session.bot
  }

  get phase(): GamePhase {
    return this.session.phase
  }

  // MARK: Moves

  /** Only on the user's turn with the user's side to move, and only on the live position. */
  get interactive(): boolean {
    return this.viewedPly === undefined && this.session.phase.kind === 'userTurn' && this.session.fen.split(' ')[1] === this.session.userColor
  }

  move(uci: string): boolean {
    this.hintUnavailable = false
    const played = this.session.userMove(uci)
    if (played) this.storedViewedPly = undefined
    this.changed()
    return played
  }

  // MARK: Viewing history

  /** The ply shown while looking back (0 = the start); undefined = live. */
  get viewedPly(): number | undefined {
    const ply = this.storedViewedPly
    return ply !== undefined && ply < this.session.moves.length ? ply : undefined
  }

  get hasNewMovesWhileViewing(): boolean {
    return this.viewedPly !== undefined && this.session.moves.length > this.movesWhenViewingStarted
  }

  select(ply: number | undefined): void {
    if (ply === undefined || ply >= this.session.moves.length) {
      this.returnToLive()
      return
    }
    if (this.viewedPly === undefined) this.movesWhenViewingStarted = this.session.moves.length
    this.storedViewedPly = Math.max(0, ply)
    this.changed()
  }

  step(delta: number): void {
    this.select(Math.max(0, this.displayedPly + delta))
  }

  returnToLive(): void {
    if (this.storedViewedPly === undefined) return
    this.storedViewedPly = undefined
    this.changed()
  }

  get displayedPly(): number {
    return this.viewedPly ?? this.session.moves.length
  }
  get canStepBack(): boolean {
    return this.displayedPly > 0
  }
  get canStepForward(): boolean {
    return this.viewedPly !== undefined
  }

  get displayedFen(): string {
    const ply = this.viewedPly
    return ply === undefined ? this.session.fen : this.history(ply).fen
  }

  get displayedTracker(): PieceTracker {
    const ply = this.viewedPly
    return ply === undefined ? this.session.tracker : this.history(ply).tracker
  }

  get displayedLastMove(): { from: Square; to: Square } | undefined {
    const ply = this.viewedPly
    if (ply === undefined) return this.session.lastMove
    if (ply === 0) return undefined
    const uci = this.session.moves[ply - 1]
    return { from: uci.slice(0, 2), to: uci.slice(2, 4) }
  }

  /** Replayed from the start so piece ids match the live tracker (stepping animates). */
  private history(ply: number): { fen: string; tracker: PieceTracker } {
    const prefix = this.session.moves.slice(0, ply)
    const key = prefix.join(' ')
    if (this.historyCache?.key === key) return this.historyCache
    let fen = this.session.startFen
    let tracker = PieceTracker.fromFen(fen)
    for (const uci of prefix) {
      const applied = Rules.apply(uci, fen)
      if (!applied) break
      tracker = tracker.apply(uci, fen)
      fen = applied.fenAfter
    }
    this.historyCache = { key, fen, tracker }
    return this.historyCache
  }

  // MARK: Move strip and status

  /** Grades are coaching: Silent shows them only once the game is over. */
  private get showsGrades(): boolean {
    return this.session.mode === 'training' || this.isOver
  }

  get stripItems(): MoveStripItem[] {
    const verdicts = this.session.verdicts
    return this.session.sans.map((san, i) => ({
      ply: i + 1,
      san,
      moveClass: this.showsGrades ? verdicts.get(i + 1)?.classification : undefined,
    }))
  }

  get statusText(): string | undefined {
    if (this.hintUnavailable) return t('Hint unavailable')
    if (this.isOver) return this.endReason
    const ply = this.viewedPly
    if (ply !== undefined) return ply > 0 ? this.verdictText(ply) : t('Start position')
    if (this.session.moves.length < OPENING_PLIES) {
      const opening = this.openingName
      if (opening) return opening
    }
    switch (this.session.phase.kind) {
      case 'botThinking':
        return t('%@ is thinking…', this.bot.name)
      case 'grading':
        return t('Checking your move…')
      default: {
        const keys = [...this.session.verdicts.keys()]
        return keys.length ? this.verdictText(Math.max(...keys)) : undefined
      }
    }
  }

  private verdictText(ply: number): string | undefined {
    const v = this.showsGrades ? this.session.verdicts.get(ply) : undefined
    return v ? `${v.san} · ${moveClassLabel(v.classification)} ${moveClassGlyph(v.classification)}` : undefined
  }

  private get openingName(): string | undefined {
    const key = this.session.moves.join(' ')
    if (this.openingCache?.key === key) return this.openingCache.name
    const name = OpeningBook.deepest(this.session.startFen, [...this.session.moves])?.name
    this.openingCache = { key, name }
    return name
  }

  // MARK: Player bars

  get opponentBar(): PlayerBarModel {
    const color: Color = this.session.userColor === 'w' ? 'b' : 'w'
    const tr = tray(color, this.displayedFen)
    return { name: this.bot.name, elo: this.bot.elo, avatar: `/assets/bots/${this.bot.id}.webp`, captured: tr.captured, materialLead: tr.lead }
  }

  get userBar(): PlayerBarModel {
    const tr = tray(this.session.userColor, this.displayedFen)
    return { name: t('You'), avatar: this.userAvatar, captured: tr.captured, materialLead: tr.lead }
  }

  async hint(): Promise<void> {
    this.hintUnavailable = false
    this.isHinting = true
    this.changed()
    const askedAt = this.session.moves.join(' ')
    const shown = await this.session.hint()
    this.isHinting = false
    this.hintUnavailable = !shown && this.session.moves.join(' ') === askedAt
    this.changed()
  }

  flip(): void {
    this.orientation = this.orientation === 'w' ? 'b' : 'w'
    this.changed()
  }

  // MARK: Board decorations

  get interruption(): Verdict | undefined {
    const p = this.session.phase
    return p.kind === 'interrupted' ? p.verdict : undefined
  }

  private get markedVerdict(): Verdict | undefined {
    const ply = this.viewedPly
    if (ply !== undefined) return this.showsGrades && ply > 0 ? this.session.verdicts.get(ply) : undefined
    return this.interruption
  }

  get marks(): Partial<Record<Square, MoveClass>> {
    const v = this.markedVerdict
    return v ? { [v.uci.slice(2, 4)]: v.classification } : {}
  }

  get arrows(): { from: Square; to: Square; color: string }[] {
    if (this.viewedPly !== undefined) return []
    const a = this.session.bestArrow
    return a ? [{ from: a.from, to: a.to, color: 'var(--color-accent)' }] : []
  }

  /** White-relative eval after the latest graded move up to the shown ply; even until the first grade. */
  get whiteCp(): number {
    const shown = this.displayedPly
    let best: Verdict | undefined
    for (const [ply, v] of this.session.verdicts) if (ply <= shown && (!best || ply > best.ply)) best = v
    return best?.evalWhiteCp ?? 0
  }

  // MARK: Game over

  get isOver(): boolean {
    return this.session.phase.kind === 'over'
  }

  get outcome(): Outcome | undefined {
    const p = this.session.phase
    if (p.kind !== 'over') return undefined
    switch (p.result) {
      case '1/2-1/2': return 'draw'
      case '1-0': return this.session.userColor === 'w' ? 'won' : 'lost'
      case '0-1': return this.session.userColor === 'b' ? 'won' : 'lost'
      default: return undefined
    }
  }

  get endReason(): string {
    const p = this.session.phase
    if (p.kind !== 'over') return ''
    switch (p.reason?.kind) {
      case 'checkmate': return t('Checkmate')
      case 'stalemate': return t('Stalemate')
      case 'insufficientMaterial': return t('Insufficient material')
      case 'threefold': return t('Threefold repetition')
      case 'fiftyMove': return t('Fifty-move rule')
      case undefined: return t('You resigned')
      default: return ''
    }
  }

  /** "You won by checkmate", "You resigned": whole sentences so each language orders its words. */
  get resultLine(): string {
    const p = this.session.phase
    if (p.kind !== 'over') return ''
    const outcome = this.outcome
    switch (p.reason?.kind) {
      case undefined: return t('You resigned')
      case 'checkmate':
        if (outcome === 'won') return t('You won by checkmate')
        if (outcome === 'lost') return t('%@ won by checkmate', this.bot.name)
        break
      case 'stalemate': return t('Draw by stalemate')
      case 'insufficientMaterial': return t('Draw by insufficient material')
      case 'threefold': return t('Draw by threefold repetition')
      case 'fiftyMove': return t('Draw by fifty-move rule')
    }
    return this.endReason
  }

  private get userVerdicts(): Verdict[] {
    return [...this.session.verdicts.values()].filter((v) => v.mover === this.session.userColor)
  }

  /** Undefined while grades are still running or when the user has no graded move. */
  get accuracy(): number | undefined {
    if (this.session.pendingGradeCount > 0) return undefined
    return userAccuracyFromVerdicts(this.userVerdicts, this.session.userColor)
  }

  /** The user played at least one move (a game with none is not worth keeping). */
  get hasUserMoves(): boolean {
    const first = this.session.startFen.split(' ')[1] === 'b' ? 'b' : 'w'
    return this.session.moves.some((_, i) => (i % 2 === 0 ? first : first === 'w' ? 'b' : 'w') === this.session.userColor)
  }

  // MARK: Game-over summary

  /** Both sides' analysis of the finished game at the Review depth, run while the panel is up. */
  analyzeFinishedGame(engine: ChessEngine): Promise<void> {
    if (!this.isOver || this.summaryAnalysis || this.summaryDone || this.session.moves.length === 0) return Promise.resolve()
    this.summaryDone = (async () => {
      await this.session.finalSnapshot()
      if (this.summaryCancelled || this.isSaved || this.disposed) return
      const moves = [...this.session.moves]
      const abort = new AbortController()
      this.summaryAbort = abort
      this.summaryProgress = 0
      this.changed()
      try {
        const analysis = await new GameAnalyzer(engine, REVIEW_DEPTH).analyze(
          this.session.startFen,
          moves,
          (done, total) => {
            if (this.summaryAbort !== abort) return
            this.summaryProgress = done / Math.max(total, 1)
            this.changed()
          },
          abort.signal,
        )
        if (this.summaryAbort === abort && analysis.verdicts.length === moves.length) this.summaryAnalysis = analysis
      } catch {
        // cancelled or failed: Review analyses the game later
      }
      if (this.summaryAbort === abort) {
        this.summaryAbort = undefined
        this.summaryProgress = undefined
        this.changed()
      }
    })()
    return this.summaryDone
  }

  cancelSummaryAnalysis(): void {
    this.summaryCancelled = true
    this.summaryAbort?.abort()
    this.summaryAbort = undefined
    if (this.summaryProgress !== undefined) {
      this.summaryProgress = undefined
      this.changed()
    }
  }

  async waitForSummary(): Promise<void> {
    await this.summaryDone
  }

  summaryAccuracy(color: Color): number | undefined {
    const a = this.summaryAnalysis
    if (a) return color === 'w' ? a.accuracyWhite : a.accuracyBlack
    return color === this.session.userColor ? this.accuracy : undefined
  }

  summaryCounts(color: Color): { moveClass: MoveClass; count: number }[] {
    const verdicts = this.summaryAnalysis?.verdicts ?? (color === this.session.userColor ? this.userVerdicts : [])
    return moveClassCounts(verdicts.filter((v) => v.mover === color))
  }

  get summaryKeyMoment(): Verdict | undefined {
    return keyMoment(this.summaryAnalysis?.verdicts ?? this.userVerdicts)
  }

  fenAfter(ply: number): string {
    return this.history(ply).fen
  }

  // MARK: Saving

  /** Autosave: the game so far, a moment after each move (never a game without user moves). */
  private scheduleAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer)
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = undefined
      if (this.isSaved || this.isSaving || this.disposed) return
      if (!this.hasUserMoves) {
        void deleteGame(this.session.snapshot().id).catch(() => {})
        return
      }
      void saveGame(this.session.snapshot()).catch(() => {})
    }, 400)
  }

  /** Removes the autosaved game (left before playing a move). */
  async discardIfEmpty(): Promise<void> {
    if (this.hasUserMoves) return
    await deleteGame(this.session.snapshot().id).catch(() => {})
  }

  /** Stores the finished game once, after its last grades are in, with the summary analysis. */
  async save(): Promise<void> {
    if (this.isSaved || this.isSaving) return
    this.isSaving = true
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer)
    this.changed()
    try {
      let snapshot: GameSnapshot = await this.session.finalSnapshot()
      let retries = 0
      while (this.session.hasEngineError && this.session.pendingGradeCount > 0 && retries < MAX_GRADE_RETRIES) {
        retries += 1
        this.session.retry()
        snapshot = await this.session.finalSnapshot()
      }
      const analysis = this.summaryAnalysis
      if (analysis && analysis.verdicts.length === snapshot.moves.length) {
        snapshot = { ...snapshot, analysis, openingName: OpeningBook.deepest(snapshot.startFen, snapshot.moves)?.name }
      }
      await saveGame(snapshot)
      this.savedGameId = snapshot.id
      this.isSaved = true
    } finally {
      this.isSaving = false
      this.changed()
    }
  }
}
