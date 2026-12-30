// Port of Tests/ChessCoreTests/ProfileStatsTests.swift.
import { expect, test } from 'vitest'
import type { Motif } from '../analysis/Motifs'
import {
  aggregateWeaknesses,
  currentMilestone,
  estimateRating,
  motifAdvice,
  motifHeadline,
  motifTitle,
  nextMilestone,
  RatingTier,
  type RatedGame,
  type RatedOutcome,
} from './ProfileStats'

function games(count: number, elo: number, outcome: RatedOutcome, accuracy?: number): RatedGame[] {
  return Array.from({ length: count }, () => ({ botElo: elo, outcome, accuracy }))
}

const pair = (m: { elo: number; name: string } | undefined) => (m ? [m.elo, m.name] : undefined)

// MARK: Rating estimate (web rating.ts)

test('ratingNeedsThreeGames', () => {
  expect(estimateRating([])).toBeUndefined()
  expect(estimateRating(games(2, 800, 'win'))).toBeUndefined()
  expect(estimateRating(games(3, 800, 'win'))).toBeDefined()
})

test('ratingFromResultsOnly', () => {
  // perf = 600 + 400 * 0.5 * 0.9 = 780
  expect(estimateRating(games(3, 600, 'win'))).toBe(780)
  expect(estimateRating(games(3, 1000, 'draw'))).toBe(1000)
  // (780 + 780 + 420) / 3 = 660
  expect(estimateRating([...games(2, 600, 'win'), ...games(1, 600, 'loss')])).toBe(660)
})

test('ratingBlendsAccuracy', () => {
  // perf 620, accRating 500 + 0 = 500 → 0.7·620 + 0.3·500 = 584 → 580
  expect(estimateRating(games(3, 800, 'loss', 60))).toBe(580)
  // perf 2480, accRating 500 + 40/35·1400 = 2100 → 1736 + 630 = 2366 → 2370
  expect(estimateRating(games(3, 2300, 'win', 100))).toBe(2370)
  // A game without accuracy uses its performance alone: (584 + 620 + 620) / 3 = 608 → 610
  expect(estimateRating([...games(1, 800, 'loss', 60), ...games(2, 800, 'loss')])).toBe(610)
})

test('ratingClampsAndRoundsToTen', () => {
  expect(estimateRating(games(3, 3000, 'win'))).toBe(2400)
  // accRating clamps to 300 before blending: 0.7·120 + 0.3·300 = 174 → clamp 300
  expect(estimateRating(games(3, 300, 'loss', 0))).toBe(300)
  // perf 785 → rounds half up to 790
  expect(estimateRating(games(3, 605, 'win'))).toBe(790)
})

test('ratingUsesTheNewestFifteen', () => {
  // Newest first: 15 wins at 600 (780 each), then older losses that must be ignored.
  expect(estimateRating([...games(15, 600, 'win'), ...games(10, 600, 'loss')])).toBe(780)
})

// MARK: Milestones

test('nextMilestoneIsTheFirstLevelAbove', () => {
  expect(pair(nextMilestone(300))).toEqual([600, 'Beginner I'])
  expect(pair(nextMilestone(780))).toEqual([800, 'Beginner II'])
  expect(pair(nextMilestone(800))).toEqual([1000, 'Novice I'])
  expect(pair(nextMilestone(1250))).toEqual([1320, 'Club I'])
  expect(pair(nextMilestone(2200))).toEqual([2300, 'Expert'])
  expect(nextMilestone(2300)).toBeUndefined()
  expect(currentMilestone(500)).toBeUndefined()
  expect(pair(currentMilestone(780))).toEqual([600, 'Beginner I'])
  expect(pair(currentMilestone(1250))).toEqual([1200, 'Novice II'])
  expect(pair(currentMilestone(2400))).toEqual([2300, 'Expert'])
})

// MARK: Weaknesses

test('weaknessesCountEachMotifAndSortByCount', () => {
  const d1 = new Date(1_000_000)
  const d2 = new Date(2_000_000)
  const d3 = new Date(3_000_000)
  const result = aggregateWeaknesses([
    { motifs: ['hanging-piece'], date: d1 },
    { motifs: ['hanging-piece', 'allowed-fork'], date: d3 },
    { motifs: ['missed-capture'], date: d2 },
    { motifs: ['missed-capture'], date: d1 },
    { motifs: ['hanging-piece'], date: d2 },
    { motifs: [], date: d3 },
  ])
  expect(result.map((r) => r.motif)).toEqual(['hanging-piece', 'missed-capture', 'allowed-fork'])
  expect(result.map((r) => r.count)).toEqual([3, 2, 1])
  expect(result[0].lastSeen).toEqual(d3)
  expect(result[1].lastSeen).toEqual(d2)
})

test('weaknessTiesGoToTheMostRecent', () => {
  const old = new Date(1_000_000)
  const recent = new Date(2_000_000)
  const result = aggregateWeaknesses([
    { motifs: ['missed-mate'], date: old },
    { motifs: ['allowed-mate'], date: recent },
  ])
  expect(result.map((r) => r.motif)).toEqual(['allowed-mate', 'missed-mate'])
})

test('everyMotifHasBeginnerWording', () => {
  const all: Motif[] = ['allowed-mate', 'missed-mate', 'hanging-piece', 'allowed-fork', 'missed-capture', 'opening-principle']
  expect(motifTitle('hanging-piece')).toBe('Leaving pieces undefended')
  for (const motif of all) {
    expect(motifTitle(motif)).not.toBe('')
    expect(motifAdvice(motif).endsWith('.')).toBe(true)
    expect(motifHeadline(motif).startsWith('You ')).toBe(true)
  }
  expect(new Set(all.map(motifTitle)).size).toBe(all.length)
})

// MARK: Tiers

test('ratingTiersArePieces', () => {
  expect(RatingTier.of(300)).toBe('pawn')
  expect(RatingTier.of(799)).toBe('pawn')
  expect(RatingTier.of(800)).toBe('knight')
  expect(RatingTier.of(1199)).toBe('knight')
  expect(RatingTier.of(1200)).toBe('bishop')
  expect(RatingTier.of(1500)).toBe('rook')
  expect(RatingTier.of(1800)).toBe('queen')
  expect(RatingTier.of(2099)).toBe('queen')
  expect(RatingTier.of(2100)).toBe('king')
  expect(RatingTier.of(2400)).toBe('king')
  expect(RatingTier.of(100)).toBe('pawn')
  expect(RatingTier.next('knight')).toBe('bishop')
  expect(RatingTier.next('king')).toBeUndefined()
  expect(RatingTier.pieceKind('knight')).toBe('n')
})

test('tierProgressAndPointsToGo', () => {
  expect(RatingTier.pointsToNextTier('knight', 940)).toBe(260)
  expect(RatingTier.progress('knight', 940)).toBe(0.35)
  expect(RatingTier.progress('pawn', 550)).toBe(0.5)
  expect(RatingTier.pointsToNextTier('king', 2200)).toBeUndefined()
  expect(RatingTier.progress('king', 2200)).toBe(1)
})
