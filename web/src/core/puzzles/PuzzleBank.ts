// Port of ChessCore/Puzzles/PuzzleBank.swift: the bundled offline puzzle set, 6,000 Lichess
// puzzles (CC0), 300 per 100-point rating band from 400 to 2399, spread over themes.
//
// Web: puzzles.json (~870 KB) loads lazily. `await PuzzleBank.load()` before use; until then
// `all` is empty and every query returns nothing. `install(rows)` installs parsed data
// synchronously (tests, or data fetched elsewhere).
import { t } from '../../i18n'
import type { Motif } from '../analysis/Motifs'
import { currentCalendar, type DayCalendar } from '../calendar'
import { loadPuzzlesData } from '../data'
import { PlayerProfile } from '../play/PlayerProfile'
import type { Puzzle } from './Puzzle'

/** Half-open integer range `lowerBound..<upperBound` (Swift `Range<Int>`). */
export interface IntRange {
  lowerBound: number
  upperBound: number
}

export const inRange = (r: IntRange, x: number): boolean => x >= r.lowerBound && x < r.upperBound

let all: Puzzle[] = []
let byId = new Map<string, Puzzle>()
let loaded = false
let loading: Promise<void> | undefined

function stableHash(s: string): number {
  let h = 2_166_136_261
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 16_777_619) >>> 0
  return h >>> 0
}

const cmp = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0)

/** One row of puzzles.json: [id, fen, "uci uci …", rating, "theme theme …"]. */
function puzzleFromRow(row: unknown): Puzzle | undefined {
  if (!Array.isArray(row) || row.length < 5) return undefined
  const [id, fen, moves, rating, themes] = row
  if (typeof id !== 'string' || typeof fen !== 'string' || typeof moves !== 'string' || typeof rating !== 'number' || typeof themes !== 'string') {
    return undefined
  }
  const split = (s: string) => s.split(' ').filter((x) => x !== '')
  return { id, fen, moves: split(moves), rating, themes: split(themes), hasSetupMove: true, endsAfterKeyMove: false }
}

export interface PuzzleBankApi {
  readonly practiceThemes: readonly string[]
  /** Closed range 400...2400. */
  readonly ratingRange: { lowerBound: number; upperBound: number }
  readonly dailyBand: IntRange
  load(): Promise<void>
  install(rows: unknown): void
  readonly isLoaded: boolean
  /** Every bundled puzzle, sorted by rating then id. */
  readonly all: readonly Puzzle[]
  title(theme: string): string
  puzzle(id: string): Puzzle | undefined
  band(around: number): IntRange
  puzzles(band: IntRange, theme?: string, excluding?: ReadonlySet<string>): Puzzle[]
  themes(motif: Motif): string[]
  forWeakness(motif: Motif, rating?: number, excluding?: ReadonlySet<string>): Puzzle[]
  daily(date: Date, calendar?: DayCalendar): Puzzle | undefined
  dayKey(date: Date, calendar?: DayCalendar): string
  hashString(s: string): number
}

export const PuzzleBank: PuzzleBankApi = {
  /** Practice themes offered as chips, in display order (Lichess theme keys). */
  practiceThemes: [
    'mateIn1', 'mateIn2', 'mateIn3', 'fork', 'pin', 'skewer', 'hangingPiece', 'discoveredAttack', 'backRankMate', 'endgame', 'opening',
  ],
  ratingRange: { lowerBound: 400, upperBound: 2400 },
  /** Ratings the daily puzzle is drawn from: a beginner app's daily should be solvable. */
  dailyBand: { lowerBound: 600, upperBound: 1500 },

  load(): Promise<void> {
    if (loaded) return Promise.resolve()
    loading ??= loadPuzzlesData().then((rows) => PuzzleBank.install(rows))
    return loading
  },

  install(rows: unknown): void {
    const list = Array.isArray(rows) ? rows.map(puzzleFromRow).filter((p): p is Puzzle => p !== undefined) : []
    list.sort((a, b) => cmp(a.rating, b.rating) || cmp(a.id, b.id))
    all = list
    byId = new Map()
    for (const p of list) if (!byId.has(p.id)) byId.set(p.id, p)
    loaded = true
  },

  get isLoaded() {
    return loaded
  },

  get all() {
    return all
  },

  title(theme: string): string {
    switch (theme) {
      case 'mateIn1': return t('Mate in 1')
      case 'mateIn2': return t('Mate in 2')
      case 'mateIn3': return t('Mate in 3')
      case 'fork': return t('Fork')
      case 'pin': return t('Pin')
      case 'skewer': return t('Skewer')
      case 'hangingPiece': return t('Hanging piece')
      case 'discoveredAttack': return t('Discovered attack')
      case 'backRankMate': return t('Back rank')
      case 'capturingDefender': return t('Remove the defender')
      case 'endgame': return t('Endgame')
      case 'opening': return t('Opening')
      case 'middlegame': return t('Middlegame')
      default: return theme
    }
  },

  puzzle(id: string) {
    return byId.get(id)
  },

  /** Ratings within ±100 of `rating`, clamped to the bank's range. */
  band(around: number): IntRange {
    const r = PuzzleBank.ratingRange
    const center = Math.min(Math.max(around, r.lowerBound + 100), r.upperBound - 100)
    return { lowerBound: center - 100, upperBound: center + 100 }
  },

  /** Puzzles rated in `band`, optionally with `theme`, minus `excluding`; stable shuffle order. */
  puzzles(band, theme, excluding = new Set()) {
    return all
      .filter((p) => inRange(band, p.rating) && !excluding.has(p.id) && (theme === undefined || p.themes.includes(theme)))
      .sort((a, b) => cmp(stableHash(a.id), stableHash(b.id)))
  },

  /** Lichess themes that train a weakness found in the user's games. */
  themes(motif: Motif): string[] {
    switch (motif) {
      case 'hanging-piece': return ['hangingPiece']
      case 'allowed-fork': return ['fork']
      case 'missed-mate':
      case 'allowed-mate': return ['mateIn1', 'mateIn2']
      case 'missed-capture': return ['hangingPiece', 'capturingDefender']
      case 'opening-principle': return ['opening']
    }
  },

  /** Puzzles that train `motif`, near `rating`. */
  forWeakness(motif, rating = PlayerProfile.defaultRating, excluding = new Set()) {
    const themes = new Set(PuzzleBank.themes(motif))
    const near = PuzzleBank.band(rating)
    const wide: IntRange = { lowerBound: near.lowerBound - 200, upperBound: near.upperBound + 200 }
    return all
      .filter((p) => inRange(wide, p.rating) && !excluding.has(p.id) && p.themes.some((x) => themes.has(x)))
      .sort((a, b) => cmp(Math.abs(a.rating - rating), Math.abs(b.rating - rating)) || cmp(stableHash(a.id), stableHash(b.id)))
  },

  /** The puzzle of the day: 31-hash of "yyyy-MM-dd" modulo the pool, from `dailyBand`. */
  daily(date, calendar = currentCalendar()) {
    const pool = all.filter((p) => inRange(PuzzleBank.dailyBand, p.rating))
    if (pool.length === 0) return undefined
    return pool[PuzzleBank.hashString(PuzzleBank.dayKey(date, calendar)) % pool.length]
  },

  dayKey(date, calendar = currentCalendar()) {
    const [y, m, d] = calendar.ymd(date)
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  },

  /** Port of `hashStr` in daily.ts: h = h * 31 + code, wrapped to Int32, then abs. */
  hashString(s: string): number {
    let h = 0
    for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0
    return Math.abs(h)
  },
}
