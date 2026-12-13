// Port of ChessCore/Onboarding/GoalModel.swift: rating distributions and the goal-chance heuristic.
import { t } from '../../i18n'
import type { ImportPlatform } from '../import/ImportTypes'
import { idiv, roundHalfAway } from '../util'

export interface RatingAnchor {
  rating: number
  /** % of active players below `rating`. */
  below: number
}

/**
 * Rating distribution of active players on one platform.
 *
 * SOURCE (approximation, not official data): the anchor points below are hand-read from publicly
 * shared rating-distribution charts - chess.com rapid (chess.com's leaderboard and member-stats
 * pages, community-posted histograms, 2024-2025) and Lichess blitz (lichess.org/stat/rating/
 * distribution/blitz, 2025). They are rounded to whole percent and smoothed by monotone
 * interpolation into 50-point buckets. Good enough for "top N %" and a picture; the UI says
 * "approximate, active players".
 */
export class RatingDistribution {
  static readonly bucketWidth = 50
  /** Closed range 100...3000. */
  static readonly range = { lowerBound: 100, upperBound: 3000 } as const

  /** (rating, % of active players below it), increasing. */
  readonly anchors: readonly RatingAnchor[]

  constructor(anchors: readonly RatingAnchor[]) {
    this.anchors = anchors
  }

  static readonly chesscom = new RatingDistribution(
    ([
      [100, 0], [200, 4], [300, 11], [400, 21], [500, 32], [600, 43], [700, 53], [800, 62],
      [900, 70], [1000, 76.5], [1100, 81.5], [1200, 85.5], [1300, 88.7], [1400, 91.3],
      [1500, 93.4], [1600, 95.1], [1700, 96.4], [1800, 97.4], [1900, 98.2], [2000, 98.8],
      [2200, 99.5], [2400, 99.82], [2600, 99.95], [3000, 100],
    ] as const).map(([rating, below]) => ({ rating, below })),
  )

  static readonly lichess = new RatingDistribution(
    ([
      [100, 0], [600, 0.6], [800, 2.5], [1000, 7], [1100, 10.5], [1200, 15], [1300, 21],
      [1400, 28], [1500, 36], [1600, 45], [1700, 54], [1800, 63], [1900, 71], [2000, 78],
      [2100, 84], [2200, 89], [2300, 92.8], [2400, 95.6], [2500, 97.5], [2600, 98.7],
      [2800, 99.7], [3000, 100],
    ] as const).map(([rating, below]) => ({ rating, below })),
  )

  static forPlatform(platform?: ImportPlatform): RatingDistribution {
    return platform === 'lichess' ? RatingDistribution.lichess : RatingDistribution.chesscom
  }

  /** Percent of active players below `rating` (0…100), linear between anchors. */
  below(rating: number): number {
    const first = this.anchors[0]
    const last = this.anchors[this.anchors.length - 1]
    if (!first || !last) return 50
    if (rating <= first.rating) return first.below
    if (rating >= last.rating) return last.below
    const i = this.anchors.findIndex((a) => a.rating >= rating)
    const a = this.anchors[i - 1]
    const b = this.anchors[i]
    const tt = (rating - a.rating) / (b.rating - a.rating)
    return a.below + tt * (b.below - a.below)
  }

  /** "Top N %" for a rating: share of players at or above it, at least 0.1. */
  topPercent(rating: number): number {
    return Math.max(0.1, 100 - this.below(rating))
  }

  /** Share of players (percent) in each 50-point bucket starting at `range.lowerBound`. */
  get buckets(): { rating: number; share: number }[] {
    const out: { rating: number; share: number }[] = []
    const w = RatingDistribution.bucketWidth
    for (let r = RatingDistribution.range.lowerBound; r < RatingDistribution.range.upperBound; r += w) {
      out.push({ rating: r, share: this.below(r + w) - this.below(r) })
    }
    return out
  }
}

/** Error function (Swift Foundation `erf`): Taylor series near 0, continued fraction for erfc beyond. */
export function erf(x: number): number {
  if (Number.isNaN(x)) return NaN
  const ax = Math.abs(x)
  const sign = x < 0 ? -1 : 1
  if (ax < 3) {
    // erf(x) = 2/√π Σ (-1)^n x^(2n+1) / (n! (2n+1))
    let term = ax
    let sum = ax
    const x2 = ax * ax
    for (let n = 1; n < 200; n++) {
      term *= -x2 / n
      const add = term / (2 * n + 1)
      sum += add
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break
    }
    return sign * ((2 / Math.sqrt(Math.PI)) * sum)
  }
  if (ax > 27) return sign
  // erfc(x) = e^(−x²)/√π · 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + 2/(x + …)))))
  let f = ax
  for (let k = 80; k >= 1; k--) f = ax + k / 2 / f
  const erfc = Math.exp(-ax * ax) / Math.sqrt(Math.PI) / f
  return sign * (1 - erfc)
}

const roundDown = (rating: number) => idiv(rating, RatingDistribution.bucketWidth) * RatingDistribution.bucketWidth

/** Closed integer range. */
export interface ClosedIntRange {
  lowerBound: number
  upperBound: number
}

export interface GoalModelApi {
  readonly periods: readonly number[]
  /** Expected monthly gain with daily practice: ~70·e^(−(r−600)/1100), falling as rating rises. */
  monthlyGain(rating: number): number
  /** Expected total gain over `months`, month by month (the gain slows as the rating climbs). */
  expectedGain(rating: number, months: number): number
  /**
   * Estimated chance (percent, clamped 3…97) of reaching `target` from `current` in `months`:
   * Φ((expected − needed) / σ), σ = 40 % of expected.
   */
  chance(current: number, target: number, months: number): number
  /** Standard normal CDF. */
  phi(z: number): number
  /** A sensible default target: the rating expected after `months`, rounded up to 50. */
  suggestedTarget(current: number, months?: number): number
  /** Rating points the goal picker shows at once. */
  readonly pickerSpan: number
  /**
   * The goal picker's range: from 300 below `current`, kept inside the distribution
   * (`RatingDistribution.range`) unless the player is near or above its top, where it reaches
   * past `current` so a goal above today's rating can always be picked.
   */
  pickerWindow(current: number): ClosedIntRange
  /** The lowest goal the picker allows: the next 50 above today's rating. */
  minimumTarget(current: number): number
  /** A picked goal kept above today's rating and inside the picker. */
  clampTarget(target: number, current: number): number
  /** The honest line above "Practice daily with Chess Coach and you can do it." */
  verdict(chance: number, months: number): string
}

/** The goal-chance heuristic (plan4 spec, "Goal-rating picker"). */
export const GoalModel: GoalModelApi = {
  periods: [1, 3, 6, 12],

  monthlyGain(rating) {
    return 70 * Math.exp(-(rating - 600) / 1100)
  },

  expectedGain(rating, months) {
    let r = rating
    for (let i = 0; i < Math.max(0, months); i++) r += GoalModel.monthlyGain(r)
    return r - rating
  },

  chance(current, target, months) {
    const needed = target - current
    const expected = GoalModel.expectedGain(current, months)
    const sigma = Math.max(1, 0.4 * expected)
    const p = GoalModel.phi((expected - needed) / sigma) * 100
    return Math.trunc(Math.min(97, Math.max(3, roundHalfAway(p))))
  },

  phi(z) {
    return 0.5 * (1 + erf(z / Math.SQRT2))
  },

  suggestedTarget(current, months = 3) {
    const raw = current + GoalModel.expectedGain(current, months)
    return Math.trunc(Math.ceil(raw / 50)) * 50
  },

  pickerSpan: 1500,

  pickerWindow(current) {
    const base = roundDown(current)
    const range = RatingDistribution.range
    let lo = Math.max(range.lowerBound, base - 300)
    if (lo + GoalModel.pickerSpan > range.upperBound) {
      const hi = Math.max(range.upperBound, base + 150)
      lo = hi - GoalModel.pickerSpan
    }
    return { lowerBound: lo, upperBound: lo + GoalModel.pickerSpan }
  },

  minimumTarget(current) {
    return roundDown(current) + 50
  },

  clampTarget(target, current) {
    return Math.min(Math.max(target, GoalModel.minimumTarget(current)), GoalModel.pickerWindow(current).upperBound)
  },

  // One whole sentence per case and per "a month" / "N months" so translations can inflect.
  verdict(chance, months) {
    const one = months === 1
    if (chance < 25) {
      return one
        ? t('Ambitious. About %lld in 100 players who practise daily get there in a month.', chance)
        : t('Ambitious. About %lld in 100 players who practise daily get there in %lld months.', chance, months)
    }
    if (chance < 60) {
      return one
        ? t('A real stretch. About %lld in 100 who practise daily make it in a month.', chance)
        : t('A real stretch. About %lld in 100 who practise daily make it in %lld months.', chance, months)
    }
    return one
      ? t('Very doable. Most players who practise daily get there in a month.')
      : t('Very doable. Most players who practise daily get there in %lld months.', months)
  },
}
