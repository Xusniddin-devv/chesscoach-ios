// Port of App/Features/Profile/ProfileModel.swift: everything the Profile tab (and Home) shows,
// computed from the saved games. Analysis-board games are never part of the rating or the
// stats; unfinished games appear in the filmstrip but not in the rating.
import { useEffect, useState } from 'react'
import type { Verdict } from '../core/analysis/Classifier'
import type { Motif } from '../core/analysis/Motifs'
import { isNegativeClass } from '../core/analysis/MoveClass'
import { isFreeplay, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { Bot } from '../core/play/Bots'
import { PlayerProfile } from '../core/play/PlayerProfile'
import { BlunderPuzzles } from '../core/puzzles/BlunderPuzzles'
import { aggregateWeaknesses, estimateRating, playerRating, RatingTier, type RatedGame, type RatedOutcome, type WeaknessSummary } from '../core/profile/ProfileStats'
import { Rules, START_FEN, type Color, type Square } from '../core/rules/Rules'
import { t } from '../i18n'
import { getProfile, listGames, type ProfileRow } from './db'
import { accuracyOf, outcomeOf } from './player'
import { loadRatingHistory, pointsFromGames, recordRatingSnapshot, type HistoryGame, type RatingPoint } from './ratingHistory'
import { useDataVersion } from './training'

export interface ProfileGame {
  snapshot: GameSnapshot
  accuracy: number | undefined
  bot: Bot | undefined
  /** The bot, or an imported game's human opponent. */
  botName: string
  outcome: RatedOutcome | undefined
}

export interface MoveQuality {
  id: string
  good: number
  inaccuracies: number
  mistakes: number
  blunders: number
}

export interface WeaknessExample {
  verdict: Verdict
  botName: string
  /** The opponent's next move went to the square the piece was left on. */
  opponentTookIt: boolean
  userColor: Color
  square: Square
}

export interface Weakness {
  summary: WeaknessSummary
  motif: Motif
  games: number
  example?: WeaknessExample
}

const finalFenCache = new Map<string, string>()
const puzzleCountCache = new Map<string, number>()

/** The game's last position. */
export function finalFen(s: GameSnapshot): string {
  const key = `${s.id}:${s.moves.length}`
  const hit = finalFenCache.get(key)
  if (hit) return hit
  let fen = s.startFen || START_FEN
  for (const uci of s.moves) {
    const applied = Rules.apply(uci, fen)
    if (!applied) break
    fen = applied.fenAfter
  }
  finalFenCache.set(key, fen)
  return fen
}

/** How many own-mistake puzzles the game gave. */
export function blunderPuzzleCount(s: GameSnapshot): number {
  const key = `${s.id}:${s.analysis ? 'a' : 'v'}:${s.verdicts.length}`
  const hit = puzzleCountCache.get(key)
  if (hit !== undefined) return hit
  const n = BlunderPuzzles.from(s).length
  puzzleCountCache.set(key, n)
  return n
}

/** The analysis' grades of the user's moves when the game was analysed, else the live ones. */
export function userVerdicts(s: GameSnapshot): Verdict[] {
  return (s.analysis?.verdicts ?? s.verdicts).filter((v) => v.mover === s.userColor)
}

export class ProfileModel {
  static readonly gamesForRating = 3
  /** Games in the "How you move" window (and the one before it, for the delta). */
  static readonly window = 10

  readonly games: ProfileGame[]
  readonly ratedGames: RatedGame[]
  readonly estimate: number | undefined
  readonly rating: number | undefined

  /** `snapshots` in any order; `platformRating`: an imported player's chess.com / Lichess rating, shown as it is. */
  constructor(snapshots: readonly GameSnapshot[], platformRating?: number) {
    this.games = snapshots
      .filter((s) => !isFreeplay(s))
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .map((snapshot) => {
        const bot = snapshot.source === 'chesscom' || snapshot.source === 'lichess' ? undefined : Bot.all.find((b) => b.id === snapshot.botId)
        return { snapshot, accuracy: accuracyOf(snapshot), bot, botName: bot?.name ?? snapshot.opponentName ?? snapshot.botId, outcome: outcomeOf(snapshot) }
      })
    this.ratedGames = this.games.flatMap((g) => {
      if (!g.outcome) return []
      const elo = g.bot?.elo ?? g.snapshot.opponentRating ?? PlayerProfile.defaultRating
      const rated: RatedGame = { botElo: elo, outcome: g.outcome, accuracy: g.accuracy }
      return [rated]
    })
    this.estimate = estimateRating(this.ratedGames)
    this.rating = playerRating(platformRating, this.ratedGames)
  }

  get trainingRating(): number {
    return this.rating ?? PlayerProfile.defaultRating
  }
  /** The player's piece; a Pawn until there is a rating. */
  get tier(): RatingTier {
    return this.rating !== undefined ? RatingTier.of(this.rating) : 'pawn'
  }
  get finishedCount(): number {
    return this.ratedGames.length
  }
  get gamesUntilRating(): number {
    return Math.max(0, ProfileModel.gamesForRating - this.ratedGames.length)
  }
  get winRate(): number | undefined {
    if (this.ratedGames.length === 0) return undefined
    return this.ratedGames.filter((g) => g.outcome === 'win').length / this.ratedGames.length
  }

  private get accuracies(): number[] {
    return this.games.map((g) => g.accuracy).filter((a): a is number => a !== undefined)
  }
  get recentAccuracy(): { value: number; games: number } | undefined {
    const recent = this.accuracies.slice(0, ProfileModel.window)
    if (recent.length === 0) return undefined
    return { value: recent.reduce((a, b) => a + b, 0) / recent.length, games: recent.length }
  }
  get accuracyDelta(): number | undefined {
    const earlier = this.accuracies.slice(ProfileModel.window, ProfileModel.window * 2)
    const recent = this.recentAccuracy
    if (!recent || earlier.length === 0) return undefined
    return recent.value - earlier.reduce((a, b) => a + b, 0) / earlier.length
  }

  /** One column per recent game with graded user moves, oldest first. */
  get moveQuality(): MoveQuality[] {
    return this.games
      .slice(0, ProfileModel.window)
      .reverse()
      .flatMap((g) => {
        const q: MoveQuality = { id: g.snapshot.id, good: 0, inaccuracies: 0, mistakes: 0, blunders: 0 }
        for (const v of userVerdicts(g.snapshot)) {
          switch (v.classification) {
            case 'inaccuracy': q.inaccuracies += 1; break
            case 'mistake':
            case 'miss': q.mistakes += 1; break
            case 'blunder': q.blunders += 1; break
            default: q.good += 1
          }
        }
        return q.good + q.inaccuracies + q.mistakes + q.blunders > 0 ? [q] : []
      })
  }

  /** Motifs of the user's negative moves across all games, most frequent first. */
  get weaknesses(): Weakness[] {
    const negative = this.games.map((game) => ({ game, verdicts: userVerdicts(game.snapshot).filter((v) => isNegativeClass(v.classification)) }))
    const summaries = aggregateWeaknesses(negative.flatMap((e) => e.verdicts.map((v) => ({ motifs: v.motifs, date: e.game.snapshot.date }))))
    return summaries.map((summary) => {
      const withMotif = negative.filter((e) => e.verdicts.some((v) => v.motifs.includes(summary.motif)))
      let example: WeaknessExample | undefined
      const first = withMotif[0]
      const verdict = first?.verdicts.find((v) => v.motifs.includes(summary.motif))
      if (first && verdict) {
        const moves = first.game.snapshot.moves
        const target = verdict.uci.slice(2, 4)
        const reply = verdict.ply < moves.length ? moves[verdict.ply] : undefined
        example = { verdict, botName: first.game.botName, opponentTookIt: reply ? reply.slice(2, 4) === target : false, userColor: first.game.snapshot.userColor, square: target }
      }
      const w: Weakness = { summary, motif: summary.motif, games: withMotif.length }
      if (example) w.example = example
      return w
    })
  }

  get gradedGames(): number {
    return this.games.filter((g) => userVerdicts(g.snapshot).length > 0).length
  }

  /** "Like Bc4 here - Pip took it for free." */
  static context(w: Weakness): string | undefined {
    const ex = w.example
    if (!ex) return undefined
    const san = ex.verdict.san
    const bot = ex.botName
    const best = ex.verdict.bestSan
    switch (w.motif) {
      case 'hanging-piece':
        return ex.opponentTookIt ? t('Like %@ here - %@ took it for free.', san, bot) : t('Like %@ here - %@ could take it for free.', san, bot)
      case 'allowed-fork': return t('Like %@ here - it let %@ attack two pieces at once.', san, bot)
      case 'allowed-mate': return t('Like %@ here - it let %@ force checkmate.', san, bot)
      case 'missed-mate': return t('Like %@ here - %@ was checkmate in a few moves.', san, best)
      case 'missed-capture': return t('Like %@ here - %@ won material instead.', san, best)
      case 'opening-principle': return t('Like %@ here - before the knights and bishops were out.', san)
    }
  }
}

/** The saved games, the linked profile and the model built from them; reloads after data changes. */
export interface ProfileData {
  snapshots: GameSnapshot[]
  profileRow: ProfileRow | undefined
  model: ProfileModel
  /** The rating over time, oldest first (You's chart). */
  history: RatingPoint[]
}

/** The finished games as the rating history reads them. */
export function historyGames(model: ProfileModel): HistoryGame[] {
  return model.games.flatMap((g) => {
    if (!g.outcome) return []
    const imported = g.snapshot.source === 'chesscom' || g.snapshot.source === 'lichess'
    const h: HistoryGame = { date: g.snapshot.date, rated: { botElo: g.bot?.elo ?? g.snapshot.opponentRating ?? PlayerProfile.defaultRating, outcome: g.outcome, accuracy: g.accuracy } }
    if (imported) h.platformRating = g.snapshot.playerRatingUsed
    return [h]
  })
}

/** `UserProfile.platformRating`: the linked account's rating, when there is one. */
export function platformRatingOf(row: ProfileRow | undefined): number | undefined {
  return row && row.platform && row.currentRating > 0 ? row.currentRating : undefined
}

export async function loadProfileData(): Promise<ProfileData> {
  const [snapshots, profileRow] = await Promise.all([listGames(), getProfile()])
  const platform = platformRatingOf(profileRow)
  const model = new ProfileModel(snapshots, platform)
  if (model.rating !== undefined) await recordRatingSnapshot(model.rating).catch(() => false)
  const history = await loadRatingHistory(pointsFromGames(historyGames(model), platform !== undefined))
  return { snapshots, profileRow, model, history }
}

export function useProfileData(): ProfileData | undefined {
  const version = useDataVersion()
  const [data, setData] = useState<ProfileData>()
  useEffect(() => {
    let live = true
    void loadProfileData().then((d) => {
      if (live) setData(d)
    })
    return () => {
      live = false
    }
  }, [version])
  return data
}
