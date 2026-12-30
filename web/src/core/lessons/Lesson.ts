// Port of ChessCore/Lessons/Lesson.swift.
import { getLanguage, t } from '../../i18n'
import { lessonsData } from '../data'
import { Rules, type Color } from '../rules/Rules'

export type LessonTrack = 'openings' | 'endgames' | 'checkmates'
export const ALL_LESSON_TRACKS: readonly LessonTrack[] = ['openings', 'endgames', 'checkmates']

export function lessonTrackTitle(track: LessonTrack): string {
  switch (track) {
    case 'openings':
      return t('Openings')
    case 'endgames':
      return t('Endgames')
    case 'checkmates':
      return t('Checkmate patterns')
  }
}

/** What finishing a lesson means. */
export type LessonGoal =
  /** Play the scripted line (openings): the user's moves are checked, the other side's are played. */
  | 'line'
  /** Find the mating move (checkmate patterns): any checkmate counts. */
  | 'mate'
  /** Free play against the engine until checkmate (endgames). */
  | 'win'
  /** Free play against the engine until the game is drawn (endgames). */
  | 'draw'

export type LessonSide = 'user' | 'auto'

export interface LessonStep {
  uci: string
  san: string
  side: LessonSide
  explanation: string
}

/** A Learn lesson: 12 openings, 12 endgames, 10 checkmate patterns (lessons.json). */
export interface Lesson {
  id: string
  track: LessonTrack
  title: string
  summary: string
  startFen: string
  userColor: Color
  goal: LessonGoal
  /** Scripted moves in order; empty for free-play endgames. */
  steps: LessonStep[]
}

interface Row {
  id: string
  track: LessonTrack
  title: string
  summary: string
  startFen: string
  userColor: string
  goal: LessonGoal
  steps: { san?: string; uci?: string; note: string }[]
}

/**
 * lessons.json text stays English; the English is the catalog key, looked up at load (falls
 * back to the English when there is no translation).
 */
function localized(english: string): string {
  return english.length === 0 ? english : t(english)
}

/** Resolves SAN to UCI move by move; undefined if any step is illegal. */
function resolve(row: Row): Lesson | undefined {
  const user: Color = row.userColor === 'b' ? 'b' : 'w'
  let fen = row.startFen
  const resolved: LessonStep[] = []
  for (const step of row.steps) {
    const uci = step.uci ?? (step.san !== undefined ? Rules.uci(step.san, fen) : undefined)
    if (uci === undefined) return undefined
    const applied = Rules.apply(uci, fen)
    if (!applied) return undefined
    const mover: Color = fen.split(' ')[1] === 'b' ? 'b' : 'w'
    resolved.push({ uci, san: applied.san, side: mover === user ? 'user' : 'auto', explanation: localized(step.note) })
    fen = applied.fenAfter
  }
  return {
    id: row.id,
    track: row.track,
    title: localized(row.title),
    summary: localized(row.summary),
    startFen: row.startFen,
    userColor: user,
    goal: row.goal,
    steps: resolved,
  }
}

const rows = lessonsData as Row[]
let cache: { language: string; lessons: Lesson[] } | undefined

export const LessonLibrary = {
  /** Every lesson that resolves, in the current language (rebuilt when the language changes). */
  get all(): Lesson[] {
    const language = getLanguage()
    if (cache?.language !== language) {
      cache = { language, lessons: rows.map(resolve).filter((l): l is Lesson => l !== undefined) }
    }
    return cache.lessons
  },

  lessons(track: LessonTrack): Lesson[] {
    return LessonLibrary.all.filter((l) => l.track === track)
  },

  lesson(id: string): Lesson | undefined {
    return LessonLibrary.all.find((l) => l.id === id)
  },

  /** Number of rows in lessons.json, resolvable or not (tests compare it with `all`). */
  get rowCount(): number {
    return rows.length
  },
}
