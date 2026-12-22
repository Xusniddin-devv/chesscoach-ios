// Port of App/Features/Onboarding/OnboardingModel.swift: find the account (one username, looked
// up on chess.com and Lichess at once) → import → reveal → goal → plan; or the new-player
// questions instead. Saves everything at the end.
//
// The import screen never makes the user wait for 20 full analyses: platform accuracies and
// Lichess evals arrive with the games, the rest get a quick pass in `BackgroundAnalysis`, the
// screen sweeps the 20 boards (real final positions and results) and moves on as soon as enough
// is known for the plan. The remaining games keep being read through the goal and plan steps,
// and after onboarding the plan is rebuilt when they are done.
import type { AnalysisQueueEvent } from '../../core/analysis/AnalysisQueue'
import type { Verdict } from '../../core/analysis/Classifier'
import { isFullAnalysis } from '../../core/analysis/GameAnalysis'
import { ChessComClient } from '../../core/import/ChessComClient'
import {
  ALL_IMPORT_PLATFORMS, currentRating, importPlatformTitle, isImportError,
  type GameImportClient, type ImportedGame, type ImportPlatform, type PlatformProfile,
} from '../../core/import/ImportTypes'
import { LichessClient } from '../../core/import/LichessClient'
import { PGNImporter } from '../../core/import/PGNImport'
import { CoachCommentary, type CoachLine } from '../../core/onboarding/CoachCommentary'
import { GoalModel, RatingDistribution } from '../../core/onboarding/GoalModel'
import { gameSummary, makeWeaknessReport, weaknessReportTop, type WeaknessReport } from '../../core/onboarding/OnboardingAnalysis'
import {
  ALL_NEW_PLAYER_GOALS, ALL_NEW_PLAYER_PLAYED, ALL_NEW_PLAYER_RULES, NewPlayerAnswers, TrainingPlan,
  type PlayFrequency,
} from '../../core/onboarding/TrainingPlan'
import type { GameSnapshot } from '../../core/persistence/GameSnapshot'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import { BlunderPuzzles } from '../../core/puzzles/BlunderPuzzles'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { Rules } from '../../core/rules/Rules'
import { idiv } from '../../core/util'
import { t } from '../../i18n'
import { Observable } from '../../ui/observable'

export type Step = 'welcome' | 'find' | 'importing' | 'question-0' | 'question-1' | 'question-2' | 'reveal' | 'goal' | 'plan'

export type Lookup =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'found'; profile: PlatformProfile }
  | { kind: 'notFound' }
  | { kind: 'failed'; message: string }

export type Phase = 'fetching' | 'reading' | 'done' | 'failed'

/** One of the 20 boards on the import screen. */
export interface Slot {
  id: number
  state: 'waiting' | 'fetched' | 'failed'
  snapshot?: GameSnapshot
  /** Position after each ply (index 0 = start), for the big board's flip-through. */
  fens: string[]
  /** A real accuracy only: the platform's, else this app's analysis. Never estimated. */
  accuracy?: number
  analysed: boolean
  won?: boolean
}

/** What the model needs from the app's background analysis (tests pass their own). */
export interface OnboardingBackground {
  positionsRead: number
  quick(games: GameSnapshot[]): void
  listen(handler: (e: AnalysisQueueEvent) => void): () => void
  stopAll(): void
  replanWhenQuickDone(): void
}

/** Where `save()` writes (the app passes db + prefs; tests their own). */
export interface OnboardingStore {
  saveProfile(p: { platform: string; username: string; avatarURL?: string; currentRating: number; goalRating: number; goalDate: Date }): Promise<void>
  saveGames(games: GameSnapshot[]): Promise<void>
  savePlan(plan: TrainingPlan): Promise<void>
  savePrefs(p: { puzzleRating: number; frequency?: PlayFrequency }): Promise<void>
}

const emptySlots = (): Slot[] => Array.from({ length: OnboardingModel.gameLimit }, (_, id) => ({ id, state: 'waiting', fens: [], analysed: false }))

const idleLookups = (): Record<ImportPlatform, Lookup> => ({ chesscom: { kind: 'idle' }, lichess: { kind: 'idle' } })

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(id)
      resolve()
    }, { once: true })
  })
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

export class OnboardingModel extends Observable {
  static readonly gameLimit = 20
  /** Move on once this many games are analysed (or the budget runs out)… */
  static readonly enoughGames = 8
  /** …measured from the moment the games are laid out. The sweep itself takes ~9 s. */
  static readonly readBudgetMs = 10_500
  /** Time per board in the sweep. */
  static readonly sweepStepMs = 450
  /** The coach's "reading the rest" line stays this long before the reveal. */
  static readonly handoffPauseMs = 1_400
  /** The coach asks how often the user plays once this many games are read or this long after the games are laid out… */
  static readonly askAfter = 3
  static readonly askAfterMs = 4_000
  /** …and waits for the answer until this long after the games are laid out. */
  static readonly questionCapMs = 12_000

  readonly reimport: boolean
  step: Step
  private history: Step[] = []

  // Find: one name, both platforms
  platform: ImportPlatform | undefined
  username = ''
  private lookups: Record<ImportPlatform, Lookup> = idleLookups()
  private pickedProfile: PlatformProfile | undefined

  /** Slot ids in the order their analysis arrived (the board shows the latest one). */
  finishOrder: number[] = []
  /** The coach's one question during the import (shown once a few games are read). */
  askingFrequency = false
  /** The answer: it sizes the week's tasks. */
  frequency: PlayFrequency | undefined

  // Import
  phase: Phase = 'fetching'
  failure = ''
  slots: Slot[] = emptySlots()
  fetchedCount = 0
  /** The board the sweep is on (undefined before it starts and after it ends). */
  sweepIndex: number | undefined
  /** Ply shown on the big board while the sweep flips through the current game. */
  sweepPly = 0
  sweepDone = false
  gamesAnalysed = 0
  /** Plies whose evals came with the games (Lichess), counted as read. */
  platformPlies = 0
  coachLine: CoachLine = { mood: 'neutral', text: '' }
  games: GameSnapshot[] = []
  /** What the reveal shows: the weaknesses known when the import screen handed over. */
  report: WeaknessReport | undefined

  // New player
  answers: (number | undefined)[] = [undefined, undefined, undefined]

  // Reveal, goal, plan
  rating: number = PlayerProfile.defaultRating
  target = 1000
  months = 3
  plan: TrainingPlan | undefined
  /** `save()` ran: the profile, goal, plan and games are stored. */
  saved = false

  private lookupTimer: ReturnType<typeof setTimeout> | undefined
  private lookupAbort: AbortController | undefined
  private importAbort: AbortController | undefined
  private unlisten: (() => void) | undefined
  private positionsBase = 0
  private picking = false

  makeClient: (platform: ImportPlatform) => GameImportClient = (p) => (p === 'chesscom' ? new ChessComClient() : new LichessClient())
  background: OnboardingBackground | undefined
  /** Lookup debounce (tests set 0). */
  debounceMs = 400
  /** Multiplies the import's timings (tests shrink them). */
  timeScale = 1

  constructor(reimport = false) {
    super()
    this.reimport = reimport
    this.step = reimport ? 'find' : 'welcome'
  }

  // MARK: Navigation

  go(next: Step): void {
    this.history.push(this.step)
    this.step = next
    this.changed()
  }

  get canGoBack(): boolean {
    return this.history.length > 0 && this.step !== 'importing'
  }

  back = (): void => {
    const previous = this.history.pop()
    if (previous === undefined) return
    this.step = previous
    this.changed()
  }

  // MARK: Find (one name, both platforms)

  setUsername(value: string): void {
    this.username = value
    this.usernameChanged()
  }

  /** Debounced lookup on both platforms at once as the user types. */
  private usernameChanged(): void {
    clearTimeout(this.lookupTimer)
    this.lookupAbort?.abort()
    const name = this.username.trim()
    if (name === '') {
      this.lookups = idleLookups()
      this.changed()
      return
    }
    this.lookups = { chesscom: { kind: 'checking' }, lichess: { kind: 'checking' } }
    this.changed()
    const abort = new AbortController()
    this.lookupAbort = abort
    this.lookupTimer = setTimeout(() => {
      for (const platform of ALL_IMPORT_PLATFORMS) {
        void OnboardingModel.lookup(name, this.makeClient(platform), abort.signal).then((result) => {
          if (abort.signal.aborted) return
          this.lookups = { ...this.lookups, [platform]: result }
          this.changed()
        })
      }
    }, this.debounceMs)
  }

  /** Asks one platform again after a network or rate-limit failure. */
  retryLookup(platform: ImportPlatform): void {
    const name = this.username.trim()
    if (name === '') return
    this.lookups = { ...this.lookups, [platform]: { kind: 'checking' } }
    this.changed()
    void OnboardingModel.lookup(name, this.makeClient(platform)).then((result) => {
      if (this.username.trim() !== name) return
      this.lookups = { ...this.lookups, [platform]: result }
      this.changed()
    })
  }

  static async lookup(name: string, client: GameImportClient, signal?: AbortSignal): Promise<Lookup> {
    try {
      return { kind: 'found', profile: await client.profile(name, signal) }
    } catch (e) {
      if (isImportError(e, 'userNotFound')) return { kind: 'notFound' }
      if (isAbort(e) || signal?.aborted) return { kind: 'idle' }
      if (isImportError(e, 'rateLimited')) return { kind: 'failed', message: t('%@ asked us to slow down.', importPlatformTitle(client.platform)) }
      return { kind: 'failed', message: t("Couldn't reach %@.", importPlatformTitle(client.platform)) }
    }
  }

  lookup(platform: ImportPlatform): Lookup {
    return this.lookups[platform]
  }

  get foundProfiles(): PlatformProfile[] {
    return ALL_IMPORT_PLATFORMS.flatMap((p) => {
      const l = this.lookups[p]
      return l.kind === 'found' ? [l.profile] : []
    })
  }

  get isSearching(): boolean {
    return ALL_IMPORT_PLATFORMS.some((p) => this.lookups[p].kind === 'checking')
  }

  /** The account the import reads. */
  get foundProfile(): PlatformProfile | undefined {
    return this.pickedProfile
  }

  /** The user chose their account: straight into the import. */
  pick(profile: PlatformProfile): void {
    if (this.step !== 'find' || this.picking) return
    this.picking = true
    this.platform = profile.platform
    this.pickedProfile = profile
    this.picking = false
    this.startImport()
  }

  // MARK: Import

  startImport(): void {
    const platform = this.platform
    const profile = this.foundProfile
    if (!platform || !profile) return
    if (this.step !== 'importing') this.go('importing')
    this.resetImport()
    this.coachLine = CoachCommentary.fetching(platform, OnboardingModel.gameLimit)
    this.changed()
    const abort = new AbortController()
    this.importAbort = abort
    void this.runImport(platform, profile.username, abort.signal)
  }

  private async runImport(platform: ImportPlatform, username: string, signal: AbortSignal): Promise<void> {
    const client = this.makeClient(platform)
    // 1. Fetch
    let fetched: ImportedGame[]
    try {
      fetched = await client.recentGames(username, OnboardingModel.gameLimit, (n) => {
        if (!signal.aborted) this.markFetched(n)
      }, signal)
    } catch (e) {
      if (signal.aborted || isAbort(e)) return
      this.fail(e, platform)
      return
    }
    if (signal.aborted) return

    // 2. Convert (replaying every game once).
    const converted: [GameSnapshot, string[]][] = []
    for (const game of fetched) {
      let s: GameSnapshot
      try {
        s = PGNImporter.snapshotFromGame(game, username, platform)
      } catch {
        continue
      }
      const fens = [s.startFen]
      for (const uci of s.moves) {
        const next = Rules.apply(uci, fens[fens.length - 1])?.fenAfter
        if (next) fens.push(next)
      }
      converted.push([s, fens])
    }
    if (signal.aborted) return
    if (converted.length === 0) {
      this.phase = 'failed'
      this.failure = t('No standard games found on %@ for %@.', importPlatformTitle(platform), username)
      this.coachLine = { mood: 'concerned', text: t("I couldn't find any standard games to read. Play a few and come back, or start fresh.") }
      this.changed()
      return
    }
    this.layOut(converted)
    await this.read(signal)
  }

  private resetImport(): void {
    this.importAbort?.abort()
    this.importAbort = undefined
    this.unlisten?.()
    this.unlisten = undefined
    this.phase = 'fetching'
    this.failure = ''
    this.slots = emptySlots()
    this.fetchedCount = 0
    this.sweepIndex = undefined
    this.sweepPly = 0
    this.sweepDone = false
    this.gamesAnalysed = 0
    this.platformPlies = 0
    this.games = []
    this.report = undefined
    this.finishOrder = []
    this.askingFrequency = false
  }

  private layOut(converted: [GameSnapshot, string[]][]): void {
    this.games = converted.map(([s]) => s)
    this.slots = Array.from({ length: OnboardingModel.gameLimit }, (_, i): Slot => {
      const c = converted[i]
      if (!c) return { id: i, state: 'failed', fens: [], analysed: false }
      const [s, fens] = c
      const summary = gameSummary(s)
      const slot: Slot = { id: i, state: 'fetched', snapshot: s, fens, analysed: s.analysis !== undefined }
      if (summary.accuracy !== undefined) slot.accuracy = summary.accuracy
      if (summary.won !== undefined) slot.won = summary.won
      return slot
    })
    this.fetchedCount = converted.length
    // Lichess games analysed there arrive graded already.
    const ready = this.games.filter((g) => g.analysis !== undefined)
    this.gamesAnalysed = ready.length
    this.finishOrder = this.slots.filter((s) => s.analysed).map((s) => s.id)
    this.platformPlies = ready.reduce((sum, g) => sum + (g.analysis?.verdicts.length ?? 0), 0)
    this.phase = 'reading'
    this.changed()
  }

  /** Sweeps the boards while the background queue reads; hands over once enough is known. */
  private async read(signal: AbortSignal): Promise<void> {
    const started = Date.now()
    const elapsed = () => (Date.now() - started) / this.timeScale
    const background = this.background
    if (background) {
      this.positionsBase = background.positionsRead
      this.unlisten?.()
      this.unlisten = background.listen((e) => this.handle(e))
      background.quick(this.games)
    }
    this.coachLine = CoachCommentary.analysing(0, this.games.length, this.games[0]?.opponentName)
    this.changed()
    void this.sweep(signal)

    // Wait for the sweep and enough analysed games, or the budget.
    while (!signal.aborted) {
      if (!this.askingFrequency && this.frequency === undefined && elapsed() >= OnboardingModel.askAfterMs) this.askFrequency()
      const enough = this.gamesAnalysed >= Math.min(OnboardingModel.enoughGames, this.games.length)
      if (this.sweepDone && (enough || elapsed() >= OnboardingModel.readBudgetMs)) break
      await sleep(100 * this.timeScale, signal)
    }
    if (signal.aborted) return
    this.handOver()
    // If the coach's question is open, give the user a moment to answer it (capped).
    while (this.askingFrequency && this.frequency === undefined && elapsed() < OnboardingModel.questionCapMs && !signal.aborted) {
      await sleep(100 * this.timeScale, signal)
    }
    await sleep(OnboardingModel.handoffPauseMs * this.timeScale, signal)
    if (signal.aborted || this.step !== 'importing') return
    this.go('reveal')
  }

  private async sweep(signal: AbortSignal): Promise<void> {
    const frames = 9
    for (const slot of this.slots) {
      if (slot.state !== 'fetched') continue
      if (signal.aborted) return
      this.sweepIndex = slot.id
      // Flip through the game into its final position.
      const count = slot.fens.length
      for (let f = 1; f <= frames; f++) {
        if (signal.aborted) return
        this.sweepPly = idiv((count - 1) * f, frames)
        this.changed()
        await sleep((OnboardingModel.sweepStepMs / frames) * this.timeScale, signal)
      }
    }
    if (signal.aborted) return
    this.sweepIndex = undefined
    this.sweepDone = true
    this.changed()
  }

  private handOver(): void {
    const report = makeWeaknessReport(this.games)
    this.report = report
    this.phase = 'done'
    const remaining = this.games.length - this.gamesAnalysed
    this.coachLine =
      remaining > 0 ? { mood: 'thinking', text: t("I've seen enough to start. Reading the rest while we set your goal.") } : CoachCommentary.done(report)
    this.prepareReveal()
    this.changed()
  }

  private handle(e: AnalysisQueueEvent): void {
    if (e.kind !== 'finished') return
    const game = e.game
    const i = this.games.findIndex((g) => g.id === game.id)
    if (i < 0) return
    const wasAnalysed = this.games[i].analysis !== undefined
    this.games = this.games.map((g, j) => (j === i ? game : g))
    const slotIndex = this.slots.findIndex((s) => s.snapshot?.id === game.id)
    if (slotIndex >= 0) {
      const accuracy = gameSummary(game).accuracy
      this.slots = this.slots.map((s, j) => (j === slotIndex ? { ...s, snapshot: game, analysed: true, accuracy } : s))
      if (!this.finishOrder.includes(slotIndex)) this.finishOrder = [...this.finishOrder, slotIndex]
    }
    if (!wasAnalysed) this.gamesAnalysed += 1
    if (this.step === 'importing' && this.phase === 'reading') this.coachLine = CoachCommentary.afterGame(i, game)
    if (this.gamesAnalysed >= OnboardingModel.askAfter && this.frequency === undefined && !this.askingFrequency && this.step === 'importing') this.askFrequency()
    this.changed()
  }

  /** Positions read so far: this import's engine searches plus the evals that came with the games. */
  get positionsRead(): number {
    return this.platformPlies + Math.max(0, (this.background?.positionsRead ?? 0) - this.positionsBase)
  }

  /** The game the sweep is on. */
  get sweepSlot(): Slot | undefined {
    return this.sweepIndex === undefined ? undefined : this.slots[this.sweepIndex]
  }

  private markFetched(n: number): void {
    this.fetchedCount = n
    this.slots = this.slots.map((s, i) => (i < n && s.state === 'waiting' ? { ...s, state: 'fetched' } : s))
    this.changed()
  }

  private fail(error: unknown, platform: ImportPlatform): void {
    const title = importPlatformTitle(platform)
    this.phase = 'failed'
    if (isImportError(error, 'rateLimited')) this.failure = t('%@ asked us to slow down. Try again in a minute.', title)
    else if (isImportError(error, 'userNotFound')) this.failure = t('%@ has no games for this account.', title)
    else this.failure = t("Couldn't reach %@. Check your connection and try again.", title)
    this.coachLine = { mood: 'concerned', text: t("That didn't work. Let's try again in a moment.") }
    this.changed()
  }

  private askFrequency(): void {
    this.askingFrequency = true
    this.changed()
  }

  /** The coach's question, answered with a reply chip. */
  answerFrequency(f: PlayFrequency): void {
    this.frequency = f
    this.changed()
  }

  /** The worst move the user made in a slot's game, once analysed: the board's key moment. */
  keyMoment(slot: Slot): Verdict | undefined {
    return slot.snapshot ? gameSummary(slot.snapshot).worst : undefined
  }

  cancelImport = (): void => {
    this.background?.stopAll()
    // The abandoned account's games must not be saved later as the user's.
    this.resetImport()
    this.back()
  }

  retryImport = (): void => {
    this.startImport()
  }

  // MARK: Reveal, goal, plan

  get newPlayerAnswers(): NewPlayerAnswers | undefined {
    const [r, p, g] = this.answers
    const rules = r === undefined ? undefined : ALL_NEW_PLAYER_RULES[r]
    const played = p === undefined ? undefined : ALL_NEW_PLAYER_PLAYED[p]
    const goal = g === undefined ? undefined : ALL_NEW_PLAYER_GOALS[g]
    if (!rules || !played || !goal) return undefined
    return { rules, played, goal }
  }

  prepareReveal(): void {
    const profile = this.foundProfile
    const platformRating = profile ? currentRating(profile) : undefined
    const answers = this.newPlayerAnswers
    if (platformRating !== undefined) {
      this.rating = platformRating
    } else if (answers) {
      this.rating = NewPlayerAnswers.estimatedRating(answers)
    } else {
      const ratings = this.games.map((g) => g.playerRatingUsed)
      this.rating = ratings.length === 0 ? PlayerProfile.defaultRating : idiv(ratings.reduce((a, b) => a + b, 0), ratings.length)
    }
    this.target = GoalModel.suggestedTarget(this.rating, this.months)
  }

  /** New to chess from the `find` step. */
  startQuestions = (): void => {
    this.resetImport()
    this.platform = undefined
    this.pickedProfile = undefined
    this.answers = [undefined, undefined, undefined]
    this.go('question-0')
  }

  answer(question: number, value: number): void {
    this.answers = this.answers.map((a, i) => (i === question ? value : a))
    if (question < 2) {
      this.go(`question-${question + 1}` as Step)
    } else {
      this.prepareReveal()
      this.go('reveal')
    }
  }

  setTarget(target: number): void {
    if (target === this.target) return
    this.target = target
    this.changed()
  }

  setMonths(months: number): void {
    this.months = months
    this.changed()
  }

  get distribution(): RatingDistribution {
    return RatingDistribution.forPlatform(this.platform)
  }

  get chance(): number {
    return GoalModel.chance(this.rating, this.target, this.months)
  }

  /** Puzzles from the user's own analysed mistakes. */
  get ownMistakePuzzles(): number {
    return this.games.flatMap((g) => BlunderPuzzles.from(g)).length
  }

  /** Built from everything read so far, including games finished after the reveal. Needs `PuzzleBank.load()`. */
  buildPlan(completedLessons: ReadonlySet<string>): void {
    const latest = this.games.length === 0 ? undefined : makeWeaknessReport(this.games)
    const answers = this.newPlayerAnswers
    const weaknesses = latest ? weaknessReportTop(latest) : answers ? NewPlayerAnswers.weaknesses(answers) : []
    this.plan = TrainingPlan.make({
      weaknesses,
      rating: this.rating,
      ownMistakes: this.ownMistakePuzzles,
      completedLessons,
      preferredTrack: answers ? NewPlayerAnswers.track(answers) : undefined,
      frequency: this.frequency ?? 'fewTimesAWeek',
    })
    this.changed()
  }

  /**
   * Persists the profile, games, goal and plan, and marks onboarding done. Games still being
   * read are saved as they are; the background queue fills them in and rebuilds the plan when
   * the last one is done.
   */
  async save(store: OnboardingStore, now: Date = new Date()): Promise<void> {
    const profile = this.foundProfile
    const goalDate = new Date(now)
    goalDate.setMonth(goalDate.getMonth() + this.months)
    await store.saveProfile({
      platform: this.platform ?? '',
      username: profile?.username ?? '',
      avatarURL: profile?.avatarURL,
      currentRating: this.rating,
      goalRating: this.target,
      goalDate,
    })
    // Games only come from the account the user picked (a new player has none).
    if (this.platform !== undefined && this.games.length > 0) await store.saveGames(this.games)
    if (this.plan) await store.savePlan(this.plan)
    const band = PuzzleBank.ratingRange
    const puzzleRating = Math.min(Math.max(idiv(this.rating, 100) * 100, band.lowerBound), band.upperBound - 100)
    await store.savePrefs({ puzzleRating, frequency: this.frequency })
    this.unlisten?.()
    this.unlisten = undefined
    if (this.platform !== undefined && this.games.length > 0) this.background?.replanWhenQuickDone()
    this.saved = true
    this.changed()
  }

  /** The screen went away: stop timers and listening (the background queue keeps its work). */
  dispose(): void {
    clearTimeout(this.lookupTimer)
    this.lookupAbort?.abort()
    this.importAbort?.abort()
    this.unlisten?.()
    this.unlisten = undefined
  }
}

/** Swift `ProfileStore.saveGames`: a game already stored keeps its analysis when that is a full one (or the import brings none). */
export function mergeImported(game: GameSnapshot, stored: GameSnapshot | undefined): GameSnapshot {
  if (!stored) return game
  const merged = { ...game }
  if (stored.analysis && (isFullAnalysis(stored.analysis) || merged.analysis === undefined)) merged.analysis = stored.analysis
  if (merged.openingName === undefined && stored.openingName !== undefined) merged.openingName = stored.openingName
  return merged
}
