// Port of App/Features/Review/ReviewModel.swift: one saved game under review: the full-game
// analysis (run once, stored with the game), stepping through the game, and branches tried on the
// board, graded live and never saved.
import type { Verdict } from '../../core/analysis/Classifier'
import type { MoveWording } from '../../core/analysis/Explainer'
import { GAME_ANALYSIS_CURRENT_VERSION, isFullAnalysis, type GameAnalysis } from '../../core/analysis/GameAnalysis'
import { GameAnalyzer } from '../../core/analysis/GameAnalyzer'
import { LineGrader } from '../../core/analysis/LineGrader'
import { isNegativeClass, moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { OpeningBook } from '../../core/analysis/OpeningBook'
import { PieceTracker } from '../../core/display/PieceTracker'
import type { ChessEngine } from '../../core/engine/EngineTypes'
import { Bot } from '../../core/play/Bots'
import { isImported, isProGame, type GameSnapshot, type ProSide } from '../../core/persistence/GameSnapshot'
import { Rules, type Color, type Square } from '../../core/rules/Rules'
import { saveGame } from '../../data/db'
import { displayName, shortName } from '../../pro/broadcast'
import { t } from '../../i18n'
import { Observable } from '../../ui/observable'
import type { MoveStripItem, PlayerBarModel } from '../shared/GameParts'
import { tray } from '../shared/material'
import { cpFromWhiteWin, reviewComment, uciSquarePair } from './comment'

export const REVIEW_DEPTH = 14

export interface BranchMove {
  ply: number
  uci: string
  san: string
}

export class ReviewModel extends Observable {
  snapshot: GameSnapshot
  readonly wording: MoveWording
  readonly grader: LineGrader
  userAvatar: string

  analysisProgress: number | undefined
  analysedPositions = 0
  totalPositions = 0
  analysis: GameAnalysis | undefined
  analysisFailed = false

  selectedPly = 0
  branch: BranchMove[] | undefined
  branchBase = 0
  orientation: Color
  showsBest = false

  private readonly engine: ChessEngine
  private abort: AbortController | undefined
  private run = 0
  private positionCache: { key: string; fen: string; tracker: PieceTracker } | undefined
  private unsubscribe: () => void

  constructor(snapshot: GameSnapshot, engine: ChessEngine, wording: MoveWording, userAvatar: string) {
    super()
    this.snapshot = snapshot
    this.engine = engine
    this.wording = wording
    this.userAvatar = userAvatar
    this.orientation = snapshot.userColor
    const stored = snapshot.analysis
    if (stored && stored.version === GAME_ANALYSIS_CURRENT_VERSION && stored.verdicts.length === snapshot.moves.length && isFullAnalysis(stored)) {
      this.analysis = stored
    }
    this.grader = new LineGrader(engine, snapshot.startFen, REVIEW_DEPTH)
    this.unsubscribe = this.grader.subscribe(() => this.changed())
  }

  get bot(): Bot | undefined {
    return Bot.all.find((b) => b.id === this.snapshot.botId)
  }

  /** A top-level game from Pro games: both sides are named players, neither is "you". */
  get isPro(): boolean {
    return isProGame(this.snapshot) && this.snapshot.pro !== undefined
  }

  /** Pro games: the player of `color`. */
  proSide(color: Color): ProSide | undefined {
    const pro = this.snapshot.pro
    return pro ? (color === 'w' ? pro.white : pro.black) : undefined
  }

  /** A pro game's player by surname ("Sindarov"); "You" / the opponent otherwise. */
  nameOf(color: Color): string {
    const side = this.proSide(color)
    if (side) return shortName(side.name)
    return color === this.snapshot.userColor ? t('You') : this.botName
  }

  /** Pro games still being played (the broadcast refreshes them). */
  get isLive(): boolean {
    return this.isPro && this.snapshot.result === '*'
  }

  get botName(): string {
    if (this.isPro) return this.nameOf(this.snapshot.userColor === 'w' ? 'b' : 'w')
    return this.bot?.name ?? this.snapshot.opponentName ?? (isImported(this.snapshot) || this.snapshot.botId === '' ? t('Opponent') : this.snapshot.botId)
  }

  get needsAnalysis(): boolean {
    return this.analysis === undefined
  }
  get isAnalysing(): boolean {
    return this.analysisProgress !== undefined
  }

  // MARK: Analysis

  /** Analyses the game if it has no current analysis, then stores it with the game. */
  async start(): Promise<void> {
    if (!this.needsAnalysis || this.abort) return
    this.run += 1
    const thisRun = this.run
    const abort = new AbortController()
    this.abort = abort
    this.analysisFailed = false
    this.analysedPositions = 0
    this.totalPositions = this.snapshot.moves.length + 1
    this.analysisProgress = 0
    this.changed()
    try {
      const result = await new GameAnalyzer(this.engine, REVIEW_DEPTH).analyze(
        this.snapshot.startFen,
        this.snapshot.moves,
        (done, total) => {
          if (thisRun !== this.run) return
          this.analysedPositions = done
          this.totalPositions = total
          this.analysisProgress = done / Math.max(total, 1)
          this.changed()
        },
        abort.signal,
      )
      if (thisRun !== this.run) return
      this.abort = undefined
      this.analysisProgress = undefined
      await this.store(result)
    } catch {
      if (thisRun !== this.run) return
      this.abort = undefined
      this.analysisProgress = undefined
      this.analysisFailed = !abort.signal.aborted
    }
    this.changed()
  }

  private async store(result: GameAnalysis): Promise<void> {
    this.analysis = result
    this.snapshot = {
      ...this.snapshot,
      analysis: result,
      openingName: OpeningBook.deepest(this.snapshot.startFen, this.snapshot.moves)?.name,
    }
    try {
      await saveGame(this.snapshot)
    } catch {
      // The analysis stays on screen; the next visit runs it again.
    }
  }

  /** Leaving Review: stops the analysis (nothing partial is stored) and drops branch grades. */
  cancel(): void {
    this.run += 1
    this.abort?.abort()
    this.abort = undefined
    this.analysisProgress = undefined
    this.grader.reset()
    this.unsubscribe()
  }

  // MARK: Lines and positions

  get currentLine(): string[] {
    if (!this.branch) return this.snapshot.moves
    return [...this.snapshot.moves.slice(0, this.branchBase), ...this.branch.map((b) => b.uci)]
  }

  get isInBranch(): boolean {
    return this.branch !== undefined
  }

  select(ply: number): void {
    this.selectedPly = Math.min(Math.max(0, ply), this.currentLine.length)
    this.changed()
  }

  step(delta: number): void {
    this.select(this.selectedPly + delta)
  }

  get canStepBack(): boolean {
    return this.selectedPly > 0
  }
  get canStepForward(): boolean {
    return this.selectedPly < this.currentLine.length
  }

  /** Branches need the engine to themselves: only once the game is analysed. */
  get interactive(): boolean {
    return this.analysis !== undefined && !this.isAnalysing
  }

  /**
   * A move played on the board at the shown position. The line's own next move just steps
   * forward; anything else starts a branch here (or replaces the rest of the current one).
   */
  playBranchMove(uci: string): boolean {
    if (!this.interactive) return false
    const applied = Rules.apply(uci, this.displayedFen)
    if (!applied) return false
    const line = this.currentLine
    if (this.selectedPly < line.length && line[this.selectedPly] === uci) {
      this.selectedPly += 1
      this.changed()
      return true
    }
    if (this.branch && this.selectedPly >= this.branchBase) {
      if (this.branch.length > this.selectedPly - this.branchBase) {
        this.branch = this.branch.slice(0, this.selectedPly - this.branchBase)
        this.grader.discard(this.selectedPly)
      }
    } else {
      this.grader.reset()
      this.branchBase = this.selectedPly
      this.branch = []
    }
    const history = line.slice(0, this.selectedPly)
    this.branch = [...this.branch, { ply: this.selectedPly + 1, uci, san: applied.san }]
    this.grader.enqueue(history, uci)
    this.selectedPly += 1
    this.showsBest = false
    this.changed()
    return true
  }

  exitBranch(): void {
    if (!this.branch) return
    this.grader.reset()
    this.branch = undefined
    this.selectedPly = Math.min(this.branchBase, this.snapshot.moves.length)
    this.changed()
  }

  get displayedFen(): string {
    return this.position(this.selectedPly).fen
  }
  get displayedTracker(): PieceTracker {
    return this.position(this.selectedPly).tracker
  }

  get displayedLastMove(): { from: Square; to: Square } | undefined {
    if (this.selectedPly === 0) return undefined
    const uci = this.currentLine[this.selectedPly - 1]
    return uci ? uciSquarePair(uci) : undefined
  }

  /** Replayed from the start so piece ids stay the same between plies (stepping animates). */
  private position(ply: number): { fen: string; tracker: PieceTracker } {
    const prefix = this.currentLine.slice(0, ply)
    const key = prefix.join(' ')
    if (this.positionCache?.key === key) return this.positionCache
    let fen = this.snapshot.startFen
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

  /** The position after `ply` of the game itself (Guess). */
  gameFen(ply: number): string {
    let fen = this.snapshot.startFen
    for (const uci of this.snapshot.moves.slice(0, ply)) {
      const applied = Rules.apply(uci, fen)
      if (!applied) break
      fen = applied.fenAfter
    }
    return fen
  }

  // MARK: Verdicts

  private isBranchPly(ply: number): boolean {
    return this.branch !== undefined && ply > this.branchBase
  }

  verdictAt(ply: number): Verdict | undefined {
    if (ply <= 0) return undefined
    if (this.isBranchPly(ply)) return this.grader.verdicts.get(ply)
    return this.gameVerdict(ply)
  }

  gameVerdict(ply: number): Verdict | undefined {
    const v = this.analysis?.verdicts[ply - 1]
    if (v && v.ply === ply) return v
    return this.analysis?.verdicts.find((x) => x.ply === ply)
  }

  get selectedVerdict(): Verdict | undefined {
    return this.verdictAt(this.selectedPly)
  }

  get isCheckingSelected(): boolean {
    return this.isBranchPly(this.selectedPly) && !this.grader.verdicts.has(this.selectedPly) && !this.grader.hasError
  }

  get marks(): Partial<Record<Square, MoveClass>> {
    const v = this.selectedVerdict
    return v ? { [v.uci.slice(2, 4)]: v.classification } : {}
  }

  get canShowBest(): boolean {
    const v = this.selectedVerdict
    return v !== undefined && isNegativeClass(v.classification) && uciSquarePair(v.bestMove) !== undefined
  }

  get arrows(): { from: Square; to: Square; color: string }[] {
    if (!this.showsBest || !this.canShowBest) return []
    const best = uciSquarePair(this.selectedVerdict!.bestMove)!
    return [{ ...best, color: 'var(--color-accent)' }]
  }

  toggleBest(): void {
    this.showsBest = !this.showsBest
    this.changed()
  }

  get whiteCp(): number {
    if (this.isBranchPly(this.selectedPly)) {
      let latest: Verdict | undefined
      for (const [ply, v] of this.grader.verdicts) if (ply > this.branchBase && ply <= this.selectedPly && (!latest || ply > latest.ply)) latest = v
      if (latest) return latest.evalWhiteCp
      return cpFromWhiteWin(this.analysis?.whiteWin[this.branchBase] ?? 50)
    }
    return cpFromWhiteWin(this.analysis?.whiteWin[this.selectedPly] ?? 50)
  }

  // MARK: Explanation and status

  private isUserMove(v: Verdict): boolean {
    if (this.isPro) return this.isBranchPly(v.ply)
    return this.isBranchPly(v.ply) || v.mover === this.snapshot.userColor
  }

  get explanation(): string | undefined {
    const v = this.selectedVerdict
    if (!v) return undefined
    const byUser = this.isUserMove(v)
    return reviewComment(v, byUser, this.isPro ? this.nameOf(v.mover) : this.botName, this.wording)
  }

  get openingName(): string | undefined {
    return this.snapshot.openingName ?? OpeningBook.deepest(this.snapshot.startFen, this.snapshot.moves)?.name
  }

  get statusText(): string {
    if (this.isAnalysing) return t('Analysing %lld / %lld', this.analysedPositions, this.totalPositions)
    if (this.analysisFailed) return t('Analysis stopped')
    if (this.isBranchPly(this.selectedPly) && this.grader.hasError) return t('Analysis stopped')
    if (this.selectedPly === 0) return this.openingName ?? t('Start position')
    const san = this.sanAt(this.selectedPly) ?? ''
    if (this.isCheckingSelected) return t('Checking %@…', san)
    const v = this.selectedVerdict
    if (!v) return san
    return `${v.san} · ${moveClassLabel(v.classification)} ${moveClassGlyph(v.classification)}`
  }

  private sanAt(ply: number): string | undefined {
    if (this.isBranchPly(ply)) return this.branch?.find((b) => b.ply === ply)?.san
    return this.snapshot.sans[ply - 1]
  }

  get stripItems(): MoveStripItem[] {
    const game = this.snapshot.sans.map((san, i) => ({ ply: i + 1, san, moveClass: this.verdictAt(i + 1)?.classification }))
    if (!this.branch) return game
    return [
      ...game.slice(0, this.branchBase),
      ...this.branch.map((b) => ({ ply: b.ply, san: b.san, moveClass: this.grader.verdicts.get(b.ply)?.classification, isBranch: true })),
    ]
  }

  // MARK: Player bars

  accuracy(color: Color): number | undefined {
    const a = this.analysis
    if (!a) return undefined
    return color === 'w' ? a.accuracyWhite : a.accuracyBlack
  }

  private proBar(color: Color): PlayerBarModel | undefined {
    const side = this.proSide(color)
    if (!side) return undefined
    const tr = tray(color, this.displayedFen)
    const title = side.title ? `${side.title} ` : ''
    return { name: `${title}${displayName(side.name)}`, elo: side.rating, avatar: side.photo, captured: tr.captured, materialLead: tr.lead }
  }

  get opponentBar(): PlayerBarModel {
    const color: Color = this.snapshot.userColor === 'w' ? 'b' : 'w'
    const pro = this.proBar(color)
    if (pro) return pro
    const tr = tray(color, this.displayedFen)
    const bot = this.bot
    return {
      name: this.botName,
      elo: bot?.elo ?? this.snapshot.opponentRating,
      avatar: bot ? `/assets/bots/${bot.id}.webp` : undefined,
      captured: tr.captured,
      materialLead: tr.lead,
    }
  }

  get userBar(): PlayerBarModel {
    const pro = this.proBar(this.snapshot.userColor)
    if (pro) return pro
    const tr = tray(this.snapshot.userColor, this.displayedFen)
    return { name: t('You'), avatar: this.userAvatar, captured: tr.captured, materialLead: tr.lead }
  }

  flip(): void {
    this.orientation = this.orientation === 'w' ? 'b' : 'w'
    this.changed()
  }
}
