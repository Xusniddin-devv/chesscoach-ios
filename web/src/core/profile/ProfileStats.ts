// Port of ChessCore/Profile/ProfileStats.swift: rating estimate, milestones, tiers, weakness
// aggregation and the Profile's names for each Motif.
import { t } from '../../i18n'
import type { Motif } from '../analysis/Motifs'
import type { PieceKind } from '../rules/Rules'

/** The result from the user's side. */
export type RatedOutcome = 'win' | 'draw' | 'loss'

/** One finished game as the rating estimate sees it. */
export interface RatedGame {
  botElo: number
  outcome: RatedOutcome
  /** The user's accuracy in the game, when known. */
  accuracy?: number
}

/**
 * The player's estimated rating (web `rating.ts`). `games` are newest first; the newest 15
 * count. Each game is worth its performance `elo + 400·(score − 0.5)·0.9`, blended 70 / 30 with
 * an accuracy rating `500 + (accuracy − 60) / 35 · 1400` (clamped to 300…2400) when the accuracy
 * is known. The average is clamped to 300…2400 and rounded to 10. Undefined with fewer than 3 games.
 */
export function estimateRating(games: readonly RatedGame[]): number | undefined {
  const recent = games.slice(0, 15)
  if (recent.length < 3) return undefined
  const values = recent.map((game) => {
    const score = game.outcome === 'win' ? 1 : game.outcome === 'draw' ? 0.5 : 0
    const performance = game.botElo + 400 * (score - 0.5) * 0.9
    if (game.accuracy === undefined) return performance
    const accuracyRating = Math.min(Math.max(500 + ((game.accuracy - 60) / 35) * 1400, 300), 2400)
    return 0.7 * performance + 0.3 * accuracyRating
  })
  const average = Math.min(Math.max(values.reduce((a, b) => a + b, 0) / values.length, 300), 2400)
  return Math.trunc(Math.floor(average / 10 + 0.5)) * 10 // JS Math.round
}

/**
 * The rating the app shows for the player. An imported player's platform rating (chess.com or
 * Lichess, the time control picked at onboarding) as it is: the app's own estimate is clamped to
 * 300…2400 and rates bot games at the bot's Elo, so it cannot stand for a platform-rated player.
 * Without a platform rating (new players): `estimateRating(games)`.
 */
export function playerRating(platform: number | undefined, games: readonly RatedGame[]): number | undefined {
  return platform ?? estimateRating(games)
}

export interface RatingMilestone {
  elo: number
  /** Localized on read. */
  readonly name: string
}

function milestone(elo: number, key: string): RatingMilestone {
  return {
    elo,
    get name() {
      return t(key)
    },
  }
}

/** Rating milestones (web levels, web-rules.md "Engine strength"). */
export const ratingMilestones: readonly RatingMilestone[] = [
  milestone(600, 'Beginner I'), milestone(800, 'Beginner II'), milestone(1000, 'Novice I'), milestone(1200, 'Novice II'),
  milestone(1320, 'Club I'), milestone(1500, 'Club II'), milestone(1700, 'Strong I'), milestone(1900, 'Strong II'),
  milestone(2100, 'Advanced'), milestone(2300, 'Expert'),
]

/** The first milestone above `estimate`; undefined from the top one up. */
export function nextMilestone(estimate: number): RatingMilestone | undefined {
  return ratingMilestones.find((m) => m.elo > estimate)
}

/** The highest milestone reached; undefined below the first. */
export function currentMilestone(estimate: number): RatingMilestone | undefined {
  let found: RatingMilestone | undefined
  for (const m of ratingMilestones) if (m.elo <= estimate) found = m
  return found
}

/**
 * The player's level as a chess piece: Pawn below 800, Knight 800-1199, Bishop 1200-1499,
 * Rook 1500-1799, Queen 1800-2099, King from 2100. Ordered (compare with `ratingTierIndex`).
 */
export type RatingTier = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king'
export const ALL_RATING_TIERS: readonly RatingTier[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king']

export interface RatingTierApi {
  /** Swift `RatingTier(rating:)`. */
  of(rating: number): RatingTier
  /** Swift `rawValue`: 0 for the Pawn … 5 for the King. */
  index(tier: RatingTier): number
  /** The lowest rating of the tier (the Pawn starts at the estimate's floor, 300). */
  lowerBound(tier: RatingTier): number
  next(tier: RatingTier): RatingTier | undefined
  name(tier: RatingTier): string
  pieceKind(tier: RatingTier): PieceKind
  /** Points still needed for the next tier after `tier`; undefined for the King. */
  pointsToNextTier(tier: RatingTier, rating: number): number | undefined
  /** Points from `rating` to the next tier above the one it is in; undefined at King. */
  pointsToNext(rating: number): number | undefined
  /** How far `rating` is through `tier` towards the next, 0…1 (1 for the King). */
  progress(tier: RatingTier, rating: number): number
}

const TIER_LOWER: Record<RatingTier, number> = { pawn: 300, knight: 800, bishop: 1200, rook: 1500, queen: 1800, king: 2100 }
const TIER_PIECE: Record<RatingTier, PieceKind> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' }

export const RatingTier: RatingTierApi = {
  of(rating) {
    let found: RatingTier = 'pawn'
    for (const tier of ALL_RATING_TIERS) if (TIER_LOWER[tier] <= rating) found = tier
    return found
  },
  index(tier) {
    return ALL_RATING_TIERS.indexOf(tier)
  },
  lowerBound(tier) {
    return TIER_LOWER[tier]
  },
  next(tier) {
    return ALL_RATING_TIERS[ALL_RATING_TIERS.indexOf(tier) + 1]
  },
  name(tier) {
    switch (tier) {
      case 'pawn': return t('Pawn')
      case 'knight': return t('Knight')
      case 'bishop': return t('Bishop')
      case 'rook': return t('Rook')
      case 'queen': return t('Queen')
      case 'king': return t('King')
    }
  },
  pieceKind(tier) {
    return TIER_PIECE[tier]
  },
  pointsToNextTier(tier, rating) {
    const next = RatingTier.next(tier)
    return next === undefined ? undefined : Math.max(0, TIER_LOWER[next] - rating)
  },
  pointsToNext(rating) {
    return RatingTier.pointsToNextTier(RatingTier.of(rating), rating)
  },
  progress(tier, rating) {
    const next = RatingTier.next(tier)
    if (next === undefined) return 1
    const span = TIER_LOWER[next] - TIER_LOWER[tier]
    return Math.min(Math.max((rating - TIER_LOWER[tier]) / span, 0), 1)
  },
}

/** How often one kind of mistake happened, and when last. */
export interface WeaknessSummary {
  motif: Motif
  count: number
  lastSeen: Date
}

/**
 * Counts every motif of the user's negative moves (one item per move), most frequent first;
 * ties go to the most recently seen.
 */
export function aggregateWeaknesses(items: readonly { motifs: readonly Motif[]; date: Date }[]): WeaknessSummary[] {
  const byMotif = new Map<Motif, WeaknessSummary>()
  for (const item of items) {
    for (const motif of item.motifs) {
      const summary = byMotif.get(motif)
      if (summary) {
        summary.count += 1
        if (item.date.getTime() > summary.lastSeen.getTime()) summary.lastSeen = item.date
      } else {
        byMotif.set(motif, { motif, count: 1, lastSeen: item.date })
      }
    }
  }
  return [...byMotif.values()].sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count
    if (a.lastSeen.getTime() !== b.lastSeen.getTime()) return b.lastSeen.getTime() - a.lastSeen.getTime()
    return a.motif < b.motif ? -1 : a.motif > b.motif ? 1 : 0
  })
}

/** A beginner's name for the habit. */
export function motifTitle(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('Leaving pieces undefended')
    case 'missed-mate': return t('Missing checkmates')
    case 'allowed-mate': return t('Allowing checkmate')
    case 'allowed-fork': return t('Walking into forks')
    case 'missed-capture': return t('Missing free captures')
    case 'opening-principle': return t('Queen out too early')
  }
}

/** The habit said to the player: "You leave pieces undefended". */
export function motifHeadline(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('You leave pieces undefended')
    case 'missed-mate': return t('You miss checkmates')
    case 'allowed-mate': return t('You allow checkmates')
    case 'allowed-fork': return t('You walk into forks')
    case 'missed-capture': return t('You miss free captures')
    case 'opening-principle': return t('You bring the queen out early')
  }
}

/** One sentence on what to do about it. */
export function motifAdvice(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('Before you let go of a piece, check that it is protected on its new square.')
    case 'missed-mate': return t('When the enemy king is short of squares, look at every check first.')
    case 'allowed-mate': return t('Before each move, ask which checks your opponent will have next.')
    case 'allowed-fork': return t('Watch for knight and queen moves that could attack two of your pieces at once.')
    case 'missed-capture': return t('Each turn, look at what you can take before anything else.')
    case 'opening-principle': return t('In the first moves, develop knights and bishops before the queen.')
  }
}
