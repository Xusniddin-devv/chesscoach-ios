// Port of ChessCore/Training/SRS.swift: SM-2-lite spaced repetition for puzzle scheduling.
import { roundHalfAway } from '../util'

export interface SRSState {
  intervalDays: number
  ease: number
  reps: number
  lapses: number
}

export interface SRSReview {
  state: SRSState
  due: Date
}

export interface SRSApi {
  readonly minEase: number
  readonly failRetryMinutes: number
  /** `SRSState.new` */
  readonly newState: SRSState
  review(state: SRSState, success: boolean, now: Date): SRSReview
}

export const SRS: SRSApi = {
  minEase: 1.3,
  failRetryMinutes: 10.0,
  newState: Object.freeze({ intervalDays: 0, ease: 2.5, reps: 0, lapses: 0 }),

  review(state, success, now) {
    if (!success) {
      const failed: SRSState = { intervalDays: 0, ease: Math.max(SRS.minEase, state.ease - 0.2), reps: 0, lapses: state.lapses + 1 }
      return { state: failed, due: new Date(now.getTime() + SRS.failRetryMinutes * 60 * 1000) }
    }
    const reps = state.reps + 1
    const interval = reps === 1 ? 1 : reps === 2 ? 3 : roundHalfAway(state.intervalDays * state.ease * 10) / 10
    const next: SRSState = { intervalDays: interval, ease: state.ease, reps, lapses: state.lapses }
    return { state: next, due: new Date(now.getTime() + interval * 86_400 * 1000) }
  },
}
