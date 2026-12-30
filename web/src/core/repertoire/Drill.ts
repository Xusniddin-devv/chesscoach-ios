// A weak spot as a drill: a `line` lesson from the start position. The player plays their own
// side of the line as they played it (the other side's moves come from the same games), then at
// the weak spot the fix (the engine's move), then a short way down the engine's line. Every move
// must be the right one to go on (LessonPlayer: a wrong move isn't played, it raises the hint).
import { t } from '../../i18n'
import type { Lesson, LessonStep } from '../lessons/Lesson'
import { Rules, START_FEN, type Color } from '../rules/Rules'

/** Plies of the engine line played after the fix (reply, your next move). */
export const FIX_TAIL = 2

export interface DrillSpec {
  color: Color
  /** UCI moves before the weak spot. */
  path: string[]
  /** The engine's line from the weak spot, the fix first. */
  fix: string[]
  /** The move the player made there (said before the fix is asked). */
  played?: string
  /** The opening's name (the lesson title). */
  title?: string
}

/** The drill's lesson; undefined when a move doesn't apply or the fix isn't the player's move. */
export function drillLesson(spec: DrillSpec): Lesson | undefined {
  const steps: LessonStep[] = []
  let fen = START_FEN
  const sideOf = (f: string): Color => (f.split(' ')[1] === 'b' ? 'b' : 'w')
  for (const uci of spec.path) {
    const applied = Rules.apply(uci, fen)
    if (!applied) return undefined
    steps.push({ uci, san: applied.san, side: sideOf(fen) === spec.color ? 'user' : 'auto', explanation: '' })
    fen = applied.fenAfter
  }
  if (sideOf(fen) !== spec.color || spec.fix.length === 0) return undefined
  const playedSan = spec.played ? Rules.apply(spec.played, fen)?.san : undefined
  const tail = spec.fix.slice(0, 1 + FIX_TAIL)
  for (let i = 0; i < tail.length; i++) {
    const uci = tail[i]
    const applied = Rules.apply(uci, fen)
    if (!applied) break
    const user = sideOf(fen) === spec.color
    let explanation = ''
    if (i === 0) explanation = playedSan ? t('You played %@ here. Find better.', playedSan) : t('Here you left the book. Find the best move.')
    steps.push({ uci, san: applied.san, side: user ? 'user' : 'auto', explanation })
    fen = applied.fenAfter
  }
  // End on the player's move: a trailing reply teaches nothing.
  while (steps.length > 0 && steps[steps.length - 1].side === 'auto') steps.pop()
  if (steps.length <= spec.path.length) return undefined
  return {
    id: `drill:${spec.color}:${spec.path.join('-')}`,
    track: 'openings',
    title: spec.title ?? t('Your line'),
    summary: spec.color === 'w' ? t('Play your White moves. Then fix the spot.') : t('Play your Black moves. Then fix the spot.'),
    startFen: START_FEN,
    userColor: spec.color,
    goal: 'line',
    steps,
  }
}

/** The ply index (into the lesson's steps) of the fix. */
export function fixStepIndex(spec: Pick<DrillSpec, 'path'>): number {
  return spec.path.length
}

// MARK: Route

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/

const list = (raw: string | null): string[] | undefined => {
  if (raw === null || raw === '') return []
  const moves = raw.split('-')
  return moves.length <= 80 && moves.every((m) => UCI.test(m)) ? moves : undefined
}

/** `/you/openings/drill?c=w&line=e2e4-e7e5&fix=g1f3-b8c6&played=h2h4` */
export function drillHref(spec: Omit<DrillSpec, 'title'>): string {
  const q = new URLSearchParams({ c: spec.color, line: spec.path.join('-') })
  if (spec.fix.length > 0) q.set('fix', spec.fix.join('-'))
  if (spec.played) q.set('played', spec.played)
  return `/you/openings/drill?${q.toString()}`
}

/** The drill a URL asks for (untrusted: a shared or edited link). Fix may be empty (the engine finds it). */
export function parseDrillQuery(search: string): Omit<DrillSpec, 'title'> | undefined {
  const q = new URLSearchParams(search)
  const color = q.get('c')
  if (color !== 'w' && color !== 'b') return undefined
  const path = list(q.get('line'))
  const fix = list(q.get('fix'))
  const played = q.get('played') ?? undefined
  if (!path || !fix || (played !== undefined && !UCI.test(played))) return undefined
  if (Rules.fen(START_FEN, path) === undefined) return undefined
  return { color, path, fix, played }
}
