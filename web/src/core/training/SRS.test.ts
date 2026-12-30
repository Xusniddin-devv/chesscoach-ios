import { expect, test } from 'vitest'
import { SRS, type SRSState } from './SRS'

const now = new Date(1_781_136_000 * 1000) // 2026-06-11T00:00:00Z

test('srsProgressesOneThreeThenIntervalTimesEase', () => {
  const r1 = SRS.review(SRS.newState, true, now)
  expect(r1.state.intervalDays).toBe(1)
  expect(r1.state.reps).toBe(1)
  const r2 = SRS.review(r1.state, true, now)
  expect(r2.state.intervalDays).toBe(3)
  const r3 = SRS.review(r2.state, true, now)
  expect(Math.abs(r3.state.intervalDays - 7.5) < 1e-9).toBe(true)
  expect(r3.due).toEqual(new Date(now.getTime() + 7.5 * 86_400_000))
})

test('srsFailureResetsRepsLowersEaseRetriesInTenMinutes', () => {
  const learned = SRS.review(SRS.review(SRS.newState, true, now).state, true, now).state
  const failed = SRS.review(learned, false, now)
  expect(failed.state.reps).toBe(0)
  expect(failed.state.lapses).toBe(1)
  expect(failed.state.intervalDays).toBe(0)
  expect(Math.abs(failed.state.ease - 2.3) < 1e-9).toBe(true)
  expect(failed.due).toEqual(new Date(now.getTime() + 600_000))
})

test('srsEaseNeverDropsBelowMinimum', () => {
  let s: SRSState = { intervalDays: 0, ease: 1.35, reps: 0, lapses: 0 }
  s = SRS.review(s, false, now).state
  expect(s.ease).toBe(1.3)
  s = SRS.review(s, false, now).state
  expect(s.ease).toBe(1.3)
})

test('srsIntervalRoundsToOneDecimal', () => {
  const s: SRSState = { intervalDays: 7.5, ease: 2.3, reps: 3, lapses: 1 }
  expect(SRS.review(s, true, now).state.intervalDays).toBe(17.3)
})
