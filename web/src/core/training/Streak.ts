// Port of ChessCore/Training/Streak.swift: daily activity streak, counted in calendar days of
// the given calendar (the user's local days by default). Pure: callers store the state.
import { currentCalendar, type DayCalendar } from '../calendar'

export interface Streak {
  count: number
  /** Start of the last day with activity; undefined before the first activity. */
  lastDay?: Date
}

export interface StreakApi {
  make(count?: number, lastDay?: Date): Streak
  /** Same day keeps the count, the next day advances it, a gap of a day or more starts over at 1. */
  recordingActivity(s: Streak, now: Date, calendar?: DayCalendar): Streak
  /** The streak as shown at `now`: alive today and yesterday, 0 once a day is missed. */
  current(s: Streak, now: Date, calendar?: DayCalendar): number
  /** True when activity was already recorded on the day of `now`. */
  isActive(s: Streak, now: Date, calendar?: DayCalendar): boolean
}

export const Streak: StreakApi = {
  make(count = 0, lastDay) {
    return { count, lastDay }
  },

  recordingActivity(s, now, calendar = currentCalendar()) {
    const today = calendar.startOfDay(now)
    const last = s.lastDay
    if (!last) return { count: 1, lastDay: today }
    const gap = calendar.days(last, today)
    if (gap <= 0) return { count: Math.max(s.count, 1), lastDay: last.getTime() >= today.getTime() ? last : today }
    if (gap === 1) return { count: s.count + 1, lastDay: today }
    return { count: 1, lastDay: today }
  },

  current(s, now, calendar = currentCalendar()) {
    if (!s.lastDay) return 0
    return calendar.days(s.lastDay, calendar.startOfDay(now)) <= 1 ? s.count : 0
  },

  isActive(s, now, calendar = currentCalendar()) {
    if (!s.lastDay) return false
    return calendar.isSameDay(s.lastDay, now)
  },
}
