// Stand-in for Swift's `Clock<Duration>` as GameSession uses it (bot pacing). Milliseconds.
import { EngineCancelled } from '../engine/EngineTypes'

export interface SessionClock {
  /** Current instant in ms (any origin). */
  now(): number
  /** Resolves after `ms`; rejects with `EngineCancelled` when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

/** Swift `ContinuousClock`: wall time. */
export const realClock: SessionClock = {
  now: () => performance.now(),
  sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new EngineCancelled())
        return
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, Math.max(0, ms))
      const onAbort = () => {
        clearTimeout(timer)
        reject(new EngineCancelled())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  },
}

/** Swift-clocks `ImmediateClock`: sleeping advances `now` at once. */
export class ImmediateClock implements SessionClock {
  private t = 0
  now(): number {
    return this.t
  }
  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new EngineCancelled()
    this.t += Math.max(0, ms)
  }
}

/** Swift-clocks style `ManualClock` for tests: time moves only on `advance(by:)`. */
export class ManualClock implements SessionClock {
  private t = 0
  private sleepers: { deadline: number; resolve: () => void }[] = []
  /** Every requested sleep, in ms. */
  readonly sleepDurations: number[] = []

  get sleeperCount(): number {
    return this.sleepers.length
  }

  now(): number {
    return this.t
  }

  sleep(ms: number, signal?: AbortSignal): Promise<void> {
    this.sleepDurations.push(ms)
    if (signal?.aborted) return Promise.reject(new EngineCancelled())
    if (ms <= 0) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const sleeper = { deadline: this.t + ms, resolve }
      this.sleepers.push(sleeper)
      signal?.addEventListener(
        'abort',
        () => {
          const i = this.sleepers.indexOf(sleeper)
          if (i >= 0) {
            this.sleepers.splice(i, 1)
            reject(new EngineCancelled())
          }
        },
        { once: true },
      )
    })
  }

  advance(ms: number): void {
    this.t += ms
    const due = this.sleepers.filter((s) => s.deadline <= this.t)
    this.sleepers = this.sleepers.filter((s) => s.deadline > this.t)
    due.forEach((s) => s.resolve())
  }
}
