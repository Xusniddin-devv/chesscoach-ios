// Port of App/Persistence/TrainingModels.swift (TrainingStore) and the allowances of
// App/Features/Paywall/ProGate.swift: puzzle SRS rows, lesson completions and the day streak,
// plus a change signal so the tabs reload after a write.
import { useEffect, useState } from 'react'
import { SRS } from '../core/training/SRS'
import { Streak } from '../core/training/Streak'
import { currentCalendar } from '../core/calendar'
import { LessonLibrary, type Lesson } from '../core/lessons/Lesson'
import {
  allPuzzleProgress,
  getPuzzleProgress,
  getStreak,
  markLessonCompleted,
  newPuzzleProgress,
  putPuzzleProgress,
  setStreak,
  completedLessonIds,
  type PuzzleProgressRow,
} from './db'

// MARK: Change signal

const listeners = new Set<() => void>()
let version = 0

/** Call after any write the tabs show (games, progress, plan, profile). */
export function notifyDataChanged(): void {
  version += 1
  for (const l of listeners) l()
}

/** A number that grows after every `notifyDataChanged()`; use it as an effect dependency. */
export function useDataVersion(): number {
  const [v, setV] = useState(version)
  useEffect(() => {
    const on = () => setV(version)
    listeners.add(on)
    return () => {
      listeners.delete(on)
    }
  }, [])
  return v
}

// MARK: Streak

export async function currentStreak(now: Date = new Date()): Promise<{ count: number; activeToday: boolean }> {
  const s = await getStreak()
  const streak = Streak.make(s.count, s.lastDay)
  return { count: Streak.current(streak, now), activeToday: Streak.isActive(streak, now) }
}

export async function recordActivity(now: Date = new Date()): Promise<void> {
  const s = await getStreak()
  const next = Streak.recordingActivity(Streak.make(s.count, s.lastDay), now)
  await setStreak({ count: next.count, lastDay: next.lastDay })
  notifyDataChanged()
}

// MARK: Puzzles

/**
 * Records the first outcome of an attempt: schedules the puzzle by SRS (success only when
 * solved first try without a hint) and counts it.
 */
export async function recordOutcome(
  puzzleId: string,
  source: PuzzleProgressRow['source'],
  clean: boolean,
  solved: boolean,
  now: Date = new Date(),
): Promise<void> {
  const row = (await getPuzzleProgress(puzzleId)) ?? newPuzzleProgress(puzzleId, source)
  const review = SRS.review({ intervalDays: row.intervalDays, ease: row.ease, reps: row.reps, lapses: row.lapses }, clean, now)
  row.intervalDays = review.state.intervalDays
  row.ease = review.state.ease
  row.reps = review.state.reps
  row.lapses = review.state.lapses
  row.due = review.due
  row.lastAttempt = now
  if (solved) {
    row.solvedCount += 1
    row.lastSolved = now
  } else {
    row.failedCount += 1
  }
  await putPuzzleProgress(row)
  notifyDataChanged()
}

/** Marks a later solve in the same attempt (after a retry): counts it, SRS unchanged. */
export async function recordLateSolve(puzzleId: string, now: Date = new Date()): Promise<void> {
  const row = await getPuzzleProgress(puzzleId)
  if (!row) return
  row.solvedCount += 1
  row.lastSolved = now
  await putPuzzleProgress(row)
  notifyDataChanged()
}

// MARK: Lessons

export async function completeLesson(id: string, now: Date = new Date()): Promise<void> {
  const done = await completedLessonIds()
  if (!done.has(id)) await markLessonCompleted(id, now)
  notifyDataChanged()
}

// MARK: Allowances (ProGate.swift)

export const FREE_PUZZLES_PER_DAY = 5
export const FREE_LESSONS_PER_TRACK = 1

export const PuzzleAllowance = {
  /** Distinct puzzles first attempted or retried today, not counting the daily puzzle. */
  usedToday(progress: readonly PuzzleProgressRow[], dailyId: string | undefined, now: Date = new Date()): number {
    const cal = currentCalendar()
    const ids = new Set(progress.filter((r) => r.puzzleId !== dailyId && r.lastAttempt !== undefined && cal.isSameDay(r.lastAttempt, now)).map((r) => r.puzzleId))
    return ids.size
  },
  /** Puzzles left today; undefined means unlimited (Pro). */
  remaining(progress: readonly PuzzleProgressRow[], dailyId: string | undefined, isPro: boolean, now: Date = new Date()): number | undefined {
    return isPro ? undefined : Math.max(0, FREE_PUZZLES_PER_DAY - PuzzleAllowance.usedToday(progress, dailyId, now))
  },
  async remainingNow(dailyId: string | undefined, isPro: boolean): Promise<number | undefined> {
    if (isPro) return undefined
    return PuzzleAllowance.remaining(await allPuzzleProgress(), dailyId, isPro)
  },
}

/** Profile: up to `shown` habits; free users see the top `free` one, the rest as a locked teaser. */
export const WeaknessAllowance = {
  shown: 3,
  free: 1,
  split<T>(all: readonly T[], isPro: boolean): { open: T[]; locked: T[] } {
    const top = all.slice(0, WeaknessAllowance.shown)
    const open = isPro ? top.length : Math.min(WeaknessAllowance.free, top.length)
    return { open: top.slice(0, open), locked: top.slice(open) }
  },
}

/** Learn: the first `FREE_LESSONS_PER_TRACK` lessons of each track are free. */
export const LessonAllowance = {
  isLockedAt(index: number, isPro: boolean): boolean {
    return !isPro && index >= FREE_LESSONS_PER_TRACK
  },
  isLocked(lesson: Lesson, isPro: boolean): boolean {
    const i = LessonLibrary.lessons(lesson.track).findIndex((l) => l.id === lesson.id)
    return i >= 0 && LessonAllowance.isLockedAt(i, isPro)
  },
}
