// Puzzle Rush: as many puzzles as you can in three minutes, each a little harder than the last;
// a wrong move is a strike and three strikes end the run. The queue comes from a seed over the
// bundled bank, so a friend's challenge link replays exactly the same puzzles.
import { isServable, type Puzzle } from './Puzzle'

export const RUSH_SECONDS = 180
export const RUSH_STRIKES = 3
/** More puzzles than anyone solves in three minutes. */
export const RUSH_LENGTH = 80
/** Rush puzzles are short: the setup move and at most two moves to find. */
export const RUSH_MAX_MOVES = 4

/** The rating the `index`-th puzzle (0-based) is drawn around: 500, then 40 points a puzzle, up to 2300. */
export function rushTarget(index: number): number {
  return Math.min(500 + 40 * Math.max(0, index), 2300)
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers everywhere. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** A fresh seed (0 … 2³² − 1). */
export function newRushSeed(): number {
  const buf = new Uint32Array(1)
  globalThis.crypto?.getRandomValues?.(buf)
  return buf[0] || Math.floor(Math.random() * 4_294_967_295) + 1
}

/**
 * The run's puzzles for `seed`: puzzle i is drawn near `rushTarget(i)` (±60, widening when the
 * bank has nothing left there), short and playable, never twice. `bank` sorted by rating.
 */
export function rushQueue(seed: number, bank: readonly Puzzle[], length: number = RUSH_LENGTH): Puzzle[] {
  const random = seededRandom(seed)
  const pool = bank.filter((p) => p.moves.length <= RUSH_MAX_MOVES && p.hasSetupMove)
  const used = new Set<string>()
  const out: Puzzle[] = []
  for (let i = 0; i < length && used.size < pool.length; i++) {
    const target = rushTarget(i)
    let picked: Puzzle | undefined
    for (let spread = 60; !picked && spread <= 2400; spread *= 2) {
      const band = pool.filter((p) => !used.has(p.id) && Math.abs(p.rating - target) <= spread)
      while (band.length > 0 && !picked) {
        const at = Math.floor(random() * band.length)
        const candidate = band.splice(at, 1)[0]
        used.add(candidate.id)
        if (isServable(candidate)) picked = candidate
      }
    }
    if (!picked) break
    out.push(picked)
  }
  return out
}

/** One puzzle's outcome in a run. */
export interface RushResult {
  id: string
  rating: number
  solved: boolean
}

export function rushScore(results: readonly RushResult[]): number {
  return results.filter((r) => r.solved).length
}

export function rushStrikes(results: readonly RushResult[]): number {
  return results.filter((r) => !r.solved).length
}

/** The run ends on the clock, on the last strike, or when the queue runs out. */
export function rushIsOver(o: { results: readonly RushResult[]; queueLength: number; remainingMs?: number; maxStrikes?: number }): boolean {
  if (o.remainingMs !== undefined && o.remainingMs <= 0) return true
  if (o.maxStrikes !== undefined && rushStrikes(o.results) >= o.maxStrikes) return true
  return o.results.length >= o.queueLength
}

/** "2:41" (rounds up, so the clock shows 0:00 only at the end). */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Free players get one run a day; Coach Pro any number. Challenges from a friend are always open. */
export const RushAllowance = {
  canStart(isPro: boolean, lastFreeDay: string | undefined, today: string): boolean {
    return isPro || lastFreeDay !== today
  },
}

/** The best score after `score`; `isNew` when it beat the old one. */
export function bestAfter(best: number | undefined, score: number): { best: number; isNew: boolean } {
  if (best === undefined || score > best) return { best: Math.max(score, best ?? 0), isNew: score > 0 }
  return { best, isNew: false }
}
