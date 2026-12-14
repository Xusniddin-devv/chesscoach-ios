// The weekly summary a browser posts for the weekly email (POST /api/email/summary): a handful
// of numbers about the last 7 days, never games, moves or names. Anything else in the body is
// dropped; a field of the wrong kind or out of range refuses the whole summary.
// The client builds it in src/email/summary.ts.

export const LANGS = ['en', 'uz', 'ru', 'es', 'hi']
/** The mistake themes (src/core/analysis/Motifs.ts). */
export const THEMES = ['allowed-mate', 'missed-mate', 'hanging-piece', 'allowed-fork', 'missed-capture', 'opening-principle']
export const MAX_SUMMARY_BYTES = 2048
const MAX_LINE = 80

/**
 * @typedef {{
 *   v: 1, games: number, wins: number, losses: number, draws: number,
 *   accuracy: number | null, theme: string | null, puzzles: number, rushBest: number | null,
 *   rating: number | null, ratingChange: number | null, streak: number, line: string | null,
 *   lang: string
 * }} WeeklySummary
 */

/** @param {unknown} v @param {number} min @param {number} max */
const int = (v, min, max) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined)

/**
 * The summary, normalised, or undefined when it isn't one.
 * @param {unknown} raw
 * @returns {WeeklySummary | undefined}
 */
export function validateSummary(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = /** @type {Record<string, unknown>} */ (raw)
  if (o.v !== 1) return undefined
  const games = int(o.games, 0, 10_000)
  const wins = int(o.wins, 0, 10_000)
  const losses = int(o.losses, 0, 10_000)
  const draws = int(o.draws, 0, 10_000)
  const puzzles = int(o.puzzles, 0, 100_000)
  const streak = int(o.streak, 0, 100_000)
  if (games === undefined || wins === undefined || losses === undefined || draws === undefined || puzzles === undefined || streak === undefined) return undefined
  if (wins + losses + draws > games) return undefined
  /** @param {unknown} v @param {(v: unknown) => unknown} check */
  const opt = (v, check) => (v === null || v === undefined ? null : check(v))
  const accuracy = opt(o.accuracy, (v) => (typeof v === 'number' && v >= 0 && v <= 100 ? Math.round(v) : undefined))
  const theme = opt(o.theme, (v) => (typeof v === 'string' && THEMES.includes(v) ? v : undefined))
  const rushBest = opt(o.rushBest, (v) => int(v, 0, 10_000))
  const rating = opt(o.rating, (v) => int(v, 0, 4000))
  const ratingChange = opt(o.ratingChange, (v) => int(v, -4000, 4000))
  const line = opt(o.line, (v) => {
    if (typeof v !== 'string') return undefined
    // An opening's name: one line of text, no control characters.
    const clean = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
    return clean.length > 0 && clean.length <= MAX_LINE ? clean : undefined
  })
  if ([accuracy, theme, rushBest, rating, ratingChange, line].includes(undefined)) return undefined
  const lang = typeof o.lang === 'string' && LANGS.includes(o.lang) ? o.lang : 'en'
  return /** @type {WeeklySummary} */ ({ v: 1, games, wins, losses, draws, accuracy, theme, puzzles, rushBest, rating, ratingChange, streak, line, lang })
}
