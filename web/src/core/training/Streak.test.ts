import { expect, test } from 'vitest'
import { calendarFor } from '../calendar'
import { Streak } from './Streak'

const utc = calendarFor('UTC')
const day = (d: number, hour = 12) => utc.date(2026, 11, d, hour)

test('streakStartsAtOneAndHoldsWithinADay', () => {
  const s = Streak.recordingActivity(Streak.make(), day(10, 8), utc)
  expect(s.count).toBe(1)
  const again = Streak.recordingActivity(s, day(10, 23), utc)
  expect(again.count).toBe(1)
  expect(Streak.isActive(again, day(10), utc)).toBe(true)
})

test('streakAdvancesOnConsecutiveDays', () => {
  let s = Streak.make()
  for (let d = 10; d <= 14; d++) s = Streak.recordingActivity(s, day(d), utc)
  expect(s.count).toBe(5)
  expect(Streak.current(s, day(14), utc)).toBe(5)
  expect(Streak.current(s, day(15, 22), utc)).toBe(5)
  expect(Streak.isActive(s, day(15), utc)).toBe(false)
})

test('missedDayResetsStreak', () => {
  let s = Streak.make()
  for (let d = 10; d <= 12; d++) s = Streak.recordingActivity(s, day(d), utc)
  expect(Streak.current(s, day(14), utc)).toBe(0)
  s = Streak.recordingActivity(s, day(14), utc)
  expect(s.count).toBe(1)
})

test('streakAcrossMidnightCountsAsNextDay', () => {
  let s = Streak.recordingActivity(Streak.make(), day(10, 23), utc)
  s = Streak.recordingActivity(s, day(11, 0), utc)
  expect(s.count).toBe(2)
})

test('emptyStreakIsZero', () => {
  expect(Streak.current(Streak.make(), day(10), utc)).toBe(0)
})

// Web-only: the calendar helper with a non-UTC zone across a DST change.
test('calendarDaysAcrossDst', () => {
  const ny = calendarFor('America/New_York')
  const a = ny.date(2026, 3, 7, 12)
  const b = ny.date(2026, 3, 9, 12)
  expect(ny.days(a, b)).toBe(2)
  expect(ny.startOfDay(b).toISOString()).toBe('2026-03-09T04:00:00.000Z')
  expect(ny.addingDays(a, 2).getTime()).toBe(b.getTime())
})
