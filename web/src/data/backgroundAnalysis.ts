// Port of App/Services/BackgroundAnalysis.swift: the app's low-priority analysis. Onboarding hands
// it the imported games it hasn't read; it quick-analyses them, then full-depth analyses imported
// games when the app is idle. Results go straight into the stored games; when the last quick
// result lands, the week's plan is rebuilt from every imported game.
//
// Web: it only works while the page is visible (a hidden tab holds the queue), and the engine
// preempts background searches for any foreground request.
import { AnalysisQueue, type AnalysisQueueEvent, type Hold } from '../core/analysis/AnalysisQueue'
import { isFullAnalysis } from '../core/analysis/GameAnalysis'
import { makeWeaknessReport, weaknessReportTop } from '../core/onboarding/OnboardingAnalysis'
import { TrainingPlan } from '../core/onboarding/TrainingPlan'
import { isImported, needsFullAnalysis, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { BlunderPuzzles } from '../core/puzzles/BlunderPuzzles'
import { PuzzleBank } from '../core/puzzles/PuzzleBank'
import { getEngine } from '../engine/StockfishEngine'
import { completedLessonIds, getGame, getProfile, latestPlan, listGames, saveGame, savePlan } from './db'
import { readPref } from './prefsStore'
import { notifyDataChanged } from './training'

export class BackgroundAnalysis {
  private queue: AnalysisQueue | undefined
  private quickIds = new Set<string>()
  private listeners = new Set<(e: AnalysisQueueEvent) => void>()
  private replanAfterQuick = false
  private fullPassDue = false
  private visibilityHold: Hold | undefined
  /** Positions searched since launch (the onboarding counter reads it). */
  positionsRead = 0

  private get q(): AnalysisQueue {
    if (!this.queue) {
      this.queue = new AnalysisQueue(getEngine(), { idleDelayMs: 3000 })
      this.queue.onEvent((e) => void this.handle(e))
      if (typeof document !== 'undefined') {
        const sync = () => {
          if (document.hidden && !this.visibilityHold) this.visibilityHold = this.queue?.hold()
          else if (!document.hidden && this.visibilityHold) {
            this.queue?.release(this.visibilityHold)
            this.visibilityHold = undefined
          }
        }
        document.addEventListener('visibilitychange', sync)
        sync()
      }
    }
    return this.queue
  }

  get pendingQuick(): number {
    return this.quickIds.size
  }

  listen(handler: (e: AnalysisQueueEvent) => void): () => void {
    this.listeners.add(handler)
    return () => this.listeners.delete(handler)
  }

  quick(games: GameSnapshot[]): void {
    const todo = games.filter((g) => g.analysis === undefined && !this.quickIds.has(g.id))
    if (todo.length === 0) return
    for (const g of todo) this.quickIds.add(g.id)
    this.q.enqueue(todo, 'quick')
  }

  /** Onboarding saved games that are still being read: replan when they are done. */
  replanWhenQuickDone(): void {
    this.fullPassDue = true
    if (this.pendingQuick === 0) {
      void this.refreshPlan()
      void this.scheduleFullPass()
    } else {
      this.replanAfterQuick = true
    }
  }

  /** Launch (Home): anything imported but unread gets a quick pass; quick results get a full pass. */
  async resumeStoredWork(): Promise<void> {
    const games = await this.imported()
    this.quick(games)
    this.fullPassDue = games.some(needsFullAnalysis)
    if (this.pendingQuick === 0) await this.scheduleFullPass()
  }

  stopAll(): void {
    this.quickIds.clear()
    this.replanAfterQuick = false
    this.queue?.removeAll()
  }

  hold(): Hold {
    return this.q.hold()
  }
  release(hold: Hold): void {
    this.queue?.release(hold)
  }

  private async handle(e: AnalysisQueueEvent): Promise<void> {
    if (e.kind === 'progress') this.positionsRead += 1
    if (e.kind === 'finished') {
      if (e.game.analysis?.pass === 'quick') {
        this.quickIds.delete(e.game.id)
        this.fullPassDue = true
      }
      await this.store(e.game)
    }
    if (e.kind === 'failed' && e.pass === 'quick') this.quickIds.delete(e.id)
    for (const l of this.listeners) l(e)
    if (this.pendingQuick === 0 && ((e.kind === 'finished' && e.game.analysis?.pass === 'quick') || (e.kind === 'failed' && e.pass === 'quick'))) {
      if (this.replanAfterQuick) {
        this.replanAfterQuick = false
        await this.refreshPlan()
      }
      await this.scheduleFullPass()
    }
  }

  private async scheduleFullPass(): Promise<void> {
    if (!this.fullPassDue || !readPref('hasOnboarded')) return
    this.fullPassDue = false
    const games = (await this.imported()).filter((g) => g.analysis !== undefined && needsFullAnalysis(g))
    if (games.length > 0) this.q.enqueue(games, 'full')
  }

  /** Writes a finished analysis into the stored game, if it is stored. Never replaces a full analysis with a quick one. */
  private async store(game: GameSnapshot): Promise<void> {
    const analysis = game.analysis
    if (!analysis) return
    const stored = await getGame(game.id)
    if (!stored) return
    if (stored.analysis && isFullAnalysis(stored.analysis) && !isFullAnalysis(analysis)) return
    await saveGame({ ...stored, analysis })
    notifyDataChanged()
  }

  /** Rebuilds this week's plan from every imported game, keeping its start date. */
  async refreshPlan(): Promise<void> {
    const [row, profile] = await Promise.all([latestPlan(), getProfile()])
    if (!row || !profile) return
    const games = await this.imported()
    const report = makeWeaknessReport(games)
    if (report.gamesAnalysed === 0) return
    await PuzzleBank.load()
    const ownMistakes = games.flatMap((g) => BlunderPuzzles.from(g)).length
    const rebuilt = TrainingPlan.make({
      weaknesses: weaknessReportTop(report),
      rating: profile.currentRating,
      ownMistakes,
      completedLessons: await completedLessonIds(),
      now: row.plan.created,
    })
    if (JSON.stringify(TrainingPlan.encode(rebuilt)) === JSON.stringify(TrainingPlan.encode(row.plan))) return
    await savePlan(rebuilt, row.created)
    notifyDataChanged()
  }

  private async imported(): Promise<GameSnapshot[]> {
    return (await listGames()).filter(isImported)
  }
}

export const backgroundAnalysis = new BackgroundAnalysis()
