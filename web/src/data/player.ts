// The player as EngineHub / ProfileModel see them, derived from the saved games: rating (Training
// thresholds, wording), rating tier (their avatar piece) and wins per bot (the ladder).
import { useEffect, useState } from 'react'
import { Bot } from '../core/play/Bots'
import { PlayerProfile } from '../core/play/PlayerProfile'
import { isFreeplay, platformAccuracyFor, userAccuracy, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { playerRating, RatingTier, type RatedGame, type RatedOutcome } from '../core/profile/ProfileStats'
import type { MoveWording } from '../core/analysis/Explainer'
import { userAccuracyFromVerdicts } from '../core/analysis/UserAccuracy'
import { getProfile, listGames } from './db'
import { readPref } from './prefsStore'
import { usePurchases } from '../purchases/store'

export interface PlayerContext {
  /** The rating once there is one (undefined until enough games). */
  rating: number | undefined
  /** Training thresholds and wording: the rating, else the default. */
  trainingRating: number
  tier: RatingTier
  /** Wins per bot id (games won against our bots). */
  wins: Record<string, number>
}

/** The game's outcome for the user; undefined while unfinished. */
export function outcomeOf(s: GameSnapshot): RatedOutcome | undefined {
  switch (s.result) {
    case '1/2-1/2':
      return 'draw'
    case '1-0':
      return s.userColor === 'w' ? 'win' : 'loss'
    case '0-1':
      return s.userColor === 'b' ? 'win' : 'loss'
    default:
      return undefined
  }
}

/** The user's accuracy in a game: platform or analysis, else the live user verdicts' average. */
export function accuracyOf(s: GameSnapshot): number | undefined {
  const platform = s.platformAccuracy ? platformAccuracyFor(s.platformAccuracy, s.userColor) : undefined
  if (platform !== undefined) return platform
  if (s.analysis) {
    if (!s.analysis.verdicts.some((v) => v.mover === s.userColor)) return undefined
    return userAccuracy(s)
  }
  return userAccuracyFromVerdicts(s.verdicts, s.userColor)
}

export async function loadPlayerContext(): Promise<PlayerContext> {
  let games: GameSnapshot[] = []
  let platform: number | undefined
  try {
    games = (await listGames({ excludeFreeplay: true })).filter((g) => !isFreeplay(g))
    const profile = await getProfile()
    if (profile && profile.platform && profile.currentRating > 0) platform = profile.currentRating
  } catch {
    // storage unavailable: a new player
  }
  const wins: Record<string, number> = {}
  const rated: RatedGame[] = []
  for (const g of games) {
    const outcome = outcomeOf(g)
    if (!outcome) continue
    if (outcome === 'win' && g.botId) wins[g.botId] = (wins[g.botId] ?? 0) + 1
    const elo = Bot.all.find((b) => b.id === g.botId)?.elo ?? g.opponentRating ?? PlayerProfile.defaultRating
    rated.push({ botElo: elo, outcome, accuracy: accuracyOf(g) })
  }
  const rating = playerRating(platform, rated)
  return {
    rating,
    trainingRating: rating ?? PlayerProfile.defaultRating,
    tier: rating !== undefined ? RatingTier.of(rating) : 'pawn',
    wins,
  }
}

/** Settings' "Show moves as" when picked; otherwise words below 1200, notation from there. */
export function wordingFor(rating: number): MoveWording {
  const explicit = readPref('pref.moveWording')
  if (explicit) return explicit
  return rating < 1200 ? 'words' : 'notation'
}

/** The player context, loaded once per mount (undefined while loading). */
export function usePlayerContext(): PlayerContext | undefined {
  const [ctx, setCtx] = useState<PlayerContext>()
  useEffect(() => {
    let live = true
    void loadPlayerContext().then((c) => {
      if (live) setCtx(c)
    })
    return () => {
      live = false
    }
  }, [])
  return ctx
}

/** Pro access: RevenueCat's `pro` entitlement (cached; `?debugPro=1` on localhost). */
export function useIsPro(): boolean {
  return usePurchases().isPro
}
