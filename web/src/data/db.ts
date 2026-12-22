// IndexedDB storage (Dexie), the web counterpart of the iOS SwiftData models:
// GameRecord (App/Persistence/GameRecord.swift), PuzzleProgress / LessonProgress / StreakState
// (TrainingModels.swift), UserProfile / TrainingPlanRecord (ProfileModels.swift) and the
// UserDefaults preferences (Features/Settings/Preferences.swift). Data stays on this device.
//
// Games are stored as `GameSnapshot`s (core/persistence/GameSnapshot.ts) and read back through
// `decodeSnapshot`, so the stored format gets the same lenient decoding as on iOS: a broken
// analysis block or verdict is dropped rather than the game.
import Dexie, { type EntityTable } from 'dexie'
import { decodeSnapshot, encodeSnapshot, isFreeplay, isProGame, type GameSnapshot, type PlayMode } from '../core/persistence/GameSnapshot'
import type { TrainingPlan } from '../core/onboarding/TrainingPlan'

/** One saved game. `revision` grows on every in-place update (analysis added, etc.). */
export interface GameRow {
  id: string
  date: Date
  botId: string
  /** `GameSnapshot.source`; '' for bot games so it can be indexed. */
  source: string
  revision: number
  snapshot: Record<string, unknown>
}

/** Spaced-repetition state of one puzzle, bundled ("bank") or made from a mistake ("blunder"). */
export interface PuzzleProgressRow {
  puzzleId: string
  source: 'bank' | 'blunder'
  intervalDays: number
  ease: number
  reps: number
  lapses: number
  due: Date
  solvedCount: number
  failedCount: number
  lastSolved?: Date
  lastAttempt?: Date
}

/** A finished lesson. */
export interface LessonProgressRow {
  lessonId: string
  completed: Date
}

/** The day streak (one row, id 1). */
export interface StreakRow {
  id: 1
  count: number
  lastDay?: Date
}

/** The linked account and goal (one row, id 'me'). */
export interface ProfileRow {
  id: 'me'
  /** "chesscom" / "lichess", '' for a new player without a linked account. */
  platform: string
  username: string
  avatarURL?: string
  currentRating: number
  goalRating?: number
  goalDate?: Date
  updated: Date
}

export interface PlanRow {
  id?: number
  created: Date
  plan: TrainingPlan
}

export interface PrefRow {
  key: string
  value: unknown
}

/** The last good answer of a Pro games request (offline and between refreshes). */
export interface ProCacheRow {
  key: string
  fetched: number
  body: string
}

/** The rating shown on a day (one row per local day, the last value of the day). */
export interface RatingSnapshotRow {
  /** Local day, YYYY-MM-DD. */
  day: string
  rating: number
  at: Date
}

export class ChessDB extends Dexie {
  games!: EntityTable<GameRow, 'id'>
  puzzleProgress!: EntityTable<PuzzleProgressRow, 'puzzleId'>
  lessonProgress!: EntityTable<LessonProgressRow, 'lessonId'>
  streak!: EntityTable<StreakRow, 'id'>
  profile!: EntityTable<ProfileRow, 'id'>
  plans!: EntityTable<PlanRow, 'id'>
  prefs!: EntityTable<PrefRow, 'key'>
  proCache!: EntityTable<ProCacheRow, 'key'>
  ratingHistory!: EntityTable<RatingSnapshotRow, 'day'>

  constructor(name = 'chessc') {
    super(name)
    this.version(1).stores({
      games: 'id, date, botId, source',
      puzzleProgress: 'puzzleId, source, due',
      lessonProgress: 'lessonId, completed',
      streak: 'id',
      profile: 'id',
      plans: '++id, created',
      prefs: 'key',
    })
    this.version(2).stores({ proCache: 'key, fetched' })
    this.version(3).stores({ ratingHistory: 'day' })
  }
}

export const db = new ChessDB()

// MARK: Games

function rowFor(snapshot: GameSnapshot, revision: number): GameRow {
  return {
    id: snapshot.id,
    date: snapshot.date,
    botId: snapshot.botId,
    source: snapshot.source ?? '',
    revision,
    snapshot: encodeSnapshot(snapshot),
  }
}

function decodeRow(row: GameRow): GameSnapshot | undefined {
  try {
    return decodeSnapshot(row.snapshot)
  } catch {
    return undefined
  }
}

/** Inserts the game, or replaces it in place (same id) with `revision` + 1. */
export async function saveGame(snapshot: GameSnapshot, database: ChessDB = db): Promise<void> {
  await database.transaction('rw', database.games, async () => {
    const existing = await database.games.get(snapshot.id)
    await database.games.put(rowFor(snapshot, existing ? existing.revision + 1 : 0))
  })
}

export async function getGame(id: string, database: ChessDB = db): Promise<GameSnapshot | undefined> {
  const row = await database.games.get(id)
  return row ? decodeRow(row) : undefined
}

export interface ListGamesOptions {
  /** Leave out analysis-board games (Home's recent games, Profile, the ladder). */
  excludeFreeplay?: boolean
  /** Pro games (Pro games tab) are left out unless asked for: they are no part of the user's record. */
  includePro?: boolean
  limit?: number
}

/** Saved games, newest first; records that no longer decode are skipped. Pro games only on request. */
export async function listGames(options: ListGamesOptions = {}, database: ChessDB = db): Promise<GameSnapshot[]> {
  const rows = await database.games.orderBy('date').reverse().toArray()
  const out: GameSnapshot[] = []
  for (const row of rows) {
    const s = decodeRow(row)
    if (!s) continue
    if (options.excludeFreeplay && isFreeplay(s)) continue
    if (!options.includePro && isProGame(s)) continue
    out.push(s)
    if (options.limit !== undefined && out.length >= options.limit) break
  }
  return out
}

export async function deleteGame(id: string, database: ChessDB = db): Promise<void> {
  await database.games.delete(id)
}

// MARK: Pro games cache

export async function getProCache(key: string, database: ChessDB = db): Promise<ProCacheRow | undefined> {
  return database.proCache.get(key)
}

/** Stores an answer; past 300 rows the oldest go. */
export async function putProCache(key: string, body: string, fetched: number = Date.now(), database: ChessDB = db): Promise<void> {
  await database.proCache.put({ key, body, fetched })
  const count = await database.proCache.count()
  if (count > 300) {
    const old = await database.proCache.orderBy('fetched').limit(count - 300).primaryKeys()
    await database.proCache.bulkDelete(old)
  }
}

// MARK: Rating history

export async function ratingSnapshots(database: ChessDB = db): Promise<RatingSnapshotRow[]> {
  return database.ratingHistory.orderBy('day').toArray()
}

export async function putRatingSnapshot(row: RatingSnapshotRow, database: ChessDB = db): Promise<void> {
  await database.ratingHistory.put(row)
}

// MARK: Puzzles

export function newPuzzleProgress(puzzleId: string, source: PuzzleProgressRow['source']): PuzzleProgressRow {
  return {
    puzzleId,
    source,
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    due: new Date(-8640000000000000), // Date.distantPast
    solvedCount: 0,
    failedCount: 0,
  }
}

export async function getPuzzleProgress(puzzleId: string, database: ChessDB = db): Promise<PuzzleProgressRow | undefined> {
  return database.puzzleProgress.get(puzzleId)
}

export async function putPuzzleProgress(row: PuzzleProgressRow, database: ChessDB = db): Promise<void> {
  await database.puzzleProgress.put(row)
}

/** Every progress row (the puzzle screens filter by source / due date in memory, like iOS). */
export async function allPuzzleProgress(database: ChessDB = db): Promise<PuzzleProgressRow[]> {
  return database.puzzleProgress.toArray()
}

/** Puzzles due for review at `now`, earliest first. */
export async function duePuzzles(now: Date = new Date(), database: ChessDB = db): Promise<PuzzleProgressRow[]> {
  return database.puzzleProgress.where('due').belowOrEqual(now).sortBy('due')
}

// MARK: Lessons

export async function markLessonCompleted(lessonId: string, when: Date = new Date(), database: ChessDB = db): Promise<void> {
  await database.lessonProgress.put({ lessonId, completed: when })
}

export async function completedLessonIds(database: ChessDB = db): Promise<Set<string>> {
  return new Set((await database.lessonProgress.toArray()).map((r) => r.lessonId))
}

// MARK: Streak

export async function getStreak(database: ChessDB = db): Promise<{ count: number; lastDay?: Date }> {
  const row = await database.streak.get(1)
  return { count: row?.count ?? 0, lastDay: row?.lastDay }
}

export async function setStreak(streak: { count: number; lastDay?: Date }, database: ChessDB = db): Promise<void> {
  await database.streak.put({ id: 1, count: streak.count, lastDay: streak.lastDay })
}

// MARK: Profile

export async function getProfile(database: ChessDB = db): Promise<ProfileRow | undefined> {
  return database.profile.get('me')
}

export async function saveProfile(profile: Omit<ProfileRow, 'id' | 'updated'> & { updated?: Date }, database: ChessDB = db): Promise<void> {
  await database.profile.put({ ...profile, id: 'me', updated: profile.updated ?? new Date() })
}

// MARK: Training plan

export async function latestPlan(database: ChessDB = db): Promise<PlanRow | undefined> {
  return database.plans.orderBy('created').last()
}

/** Stores a new plan; older plans are removed (iOS keeps the newest one only). */
export async function savePlan(plan: TrainingPlan, created: Date = new Date(), database: ChessDB = db): Promise<void> {
  await database.transaction('rw', database.plans, async () => {
    await database.plans.clear()
    await database.plans.add({ created, plan })
  })
}

// MARK: Preferences (iOS `Pref` keys and defaults)

export type BoardWording = 'words' | 'notation'

export interface Prefs {
  'pref.sound': boolean
  'pref.haptics': boolean
  'pref.boardCoordinates': boolean
  /** Undefined until the player picks one in Settings; then the level decides (EngineHub.wording). */
  'pref.moveWording': BoardWording | undefined
  'pref.defaultMode': PlayMode
  /** BoardTheme raw value: stone, walnut, marble, ice. */
  'pref.boardTheme': 'stone' | 'walnut' | 'marble' | 'ice'
  /** PieceSet raw value = folder under /assets/pieces/. */
  'pref.pieceSet': 'classic' | 'wood' | 'marble' | 'glass' | 'metal'
  'pref.characterPieces': boolean
  /** PieceCharacters raw value = folder under /assets/characters/. */
  'pref.characterSet': 'family' | 'heroes'
  hasOnboarded: boolean
  /** Puzzle rating (Elo from first outcomes); undefined until the first rated puzzle. */
  'puzzles.elo': number | undefined
  /** The practice level (Puzzles tab ruler, seeded by onboarding); undefined = the default. */
  'puzzles.rating': number | undefined
  /** Onboarding's "how often do you play?" answer (PlayFrequency raw value). */
  'onboarding.frequency': 'daily' | 'fewTimesAWeek' | 'weekends' | undefined
  /** RevenueCat anonymous app user id. */
  'rc.appUserId': string
  /** Guess the GM's move: the local day (YYYY-MM-DD) and pro game of the last free guess. */
  'pro.guessDay': string | undefined
  'pro.guessGameId': string | undefined
  /** Puzzle Rush: the best score, and the local day (YYYY-MM-DD) of the last free run. */
  'rush.best': number | undefined
  'rush.freeDay': string | undefined
  /** The name put on challenge links (optional, typed by the player). */
  'challenge.name': string | undefined
}

export const PREF_DEFAULTS: Prefs = {
  'pref.sound': true,
  'pref.haptics': true,
  'pref.boardCoordinates': true,
  'pref.moveWording': undefined,
  'pref.defaultMode': 'training',
  'pref.boardTheme': 'stone',
  'pref.pieceSet': 'classic',
  'pref.characterPieces': true,
  'pref.characterSet': 'family',
  hasOnboarded: false,
  'puzzles.elo': undefined,
  'puzzles.rating': undefined,
  'onboarding.frequency': undefined,
  'rc.appUserId': '',
  'pro.guessDay': undefined,
  'pro.guessGameId': undefined,
  'rush.best': undefined,
  'rush.freeDay': undefined,
  'challenge.name': undefined,
}

export async function getPref<K extends keyof Prefs>(key: K, database: ChessDB = db): Promise<Prefs[K]> {
  const row = await database.prefs.get(key)
  return row === undefined ? PREF_DEFAULTS[key] : (row.value as Prefs[K])
}

export async function setPref<K extends keyof Prefs>(key: K, value: Prefs[K], database: ChessDB = db): Promise<void> {
  await database.prefs.put({ key, value })
}

/** Settings › Reset: removes every game, progress row, plan, profile and preference. */
export async function resetAll(database: ChessDB = db): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((t) => t.clear()))
  })
}
