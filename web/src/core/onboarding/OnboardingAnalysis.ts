// Port of ChessCore/Onboarding/OnboardingAnalysis.swift: one game's summary from the user's side,
// the weakness report over a set of games, and the Motif names the coach uses.
import { t } from '../../i18n'
import type { Verdict } from '../analysis/Classifier'
import type { MoveClass } from '../analysis/MoveClass'
import type { Motif } from '../analysis/Motifs'
import { userAccuracy, type GameSnapshot } from '../persistence/GameSnapshot'
import { BlunderPuzzles } from '../puzzles/BlunderPuzzles'

/** Swift `Motif.allCases` order (the tie-break order of reports). */
export const MOTIF_CASES: readonly Motif[] = [
  'hanging-piece', 'allowed-fork', 'missed-capture', 'allowed-mate', 'missed-mate', 'opening-principle',
]

/** How the coach names the habit, as a sentence subject: "You leave pieces undefended". */
export function motifHabit(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('You leave pieces undefended')
    case 'allowed-fork': return t('You walk into forks')
    case 'missed-capture': return t('You miss free material')
    case 'allowed-mate': return t('You let mates through')
    case 'missed-mate': return t('You miss checkmates')
    case 'opening-principle': return t('Your queen comes out too early')
  }
}

/** Short name for plan days and chips: "Undefended pieces". */
export function motifShortName(m: Motif): string {
  switch (m) {
    case 'hanging-piece': return t('Undefended pieces')
    case 'allowed-fork': return t('Forks')
    case 'missed-capture': return t('Free material')
    case 'allowed-mate': return t('Mate threats')
    case 'missed-mate': return t('Finding mate')
    case 'opening-principle': return t('Opening basics')
  }
}

/** The user's side of one analysed game. */
export interface GameSummary {
  accuracy?: number
  won?: boolean
  /** Worst user move (largest win drop among mistakes/blunders/misses), if any. */
  worst?: Verdict
  counts: Partial<Record<MoveClass, number>>
}

export function gameSummary(snapshot: GameSnapshot): GameSummary {
  const verdicts = (snapshot.analysis?.verdicts ?? snapshot.verdicts).filter((v) => v.mover === snapshot.userColor)
  let won: boolean | undefined
  if (snapshot.result === '1-0') won = snapshot.userColor === 'w'
  else if (snapshot.result === '0-1') won = snapshot.userColor === 'b'
  // Swift `max(by:)`: the first of equal maxima.
  let worst: Verdict | undefined
  for (const v of verdicts) {
    if (!BlunderPuzzles.classes.has(v.classification)) continue
    if (!worst || v.winDrop > worst.winDrop) worst = v
  }
  const counts: Partial<Record<MoveClass, number>> = {}
  for (const v of verdicts) counts[v.classification] = (counts[v.classification] ?? 0) + 1
  const s: GameSummary = { counts }
  const accuracy = userAccuracy(snapshot)
  if (accuracy !== undefined) s.accuracy = accuracy
  if (won !== undefined) s.won = won
  if (worst) s.worst = worst
  return s
}

export interface Weakness {
  motif: Motif
  /** Times it happened in the user's moves. */
  count: number
  /** Games it happened in. */
  games: number
  /** The costliest example: the game and the verdict. */
  exampleGameId?: string
  example?: Verdict
}

/** What a set of analysed games says about the player. */
export interface WeaknessReport {
  gamesAnalysed: number
  averageAccuracy?: number
  /** Most frequent first; ties by games affected, then by the motif's fixed order. */
  weaknesses: Weakness[]
  blunders: number
  mistakes: number
}

export function weaknessReportTop(r: WeaknessReport): Motif[] {
  return r.weaknesses.map((w) => w.motif)
}

export function makeWeaknessReport(games: readonly GameSnapshot[]): WeaknessReport {
  const analysed = games.filter((g) => g.analysis !== undefined)
  const accuracies = analysed.map((g) => gameSummary(g).accuracy).filter((a): a is number => a !== undefined)
  const byMotif = new Map<Motif, Weakness>()
  let blunders = 0
  let mistakes = 0
  for (const game of analysed) {
    const seen = new Set<Motif>()
    for (const v of game.analysis?.verdicts ?? []) {
      if (v.mover !== game.userColor) continue
      if (v.classification === 'blunder') blunders += 1
      if (v.classification === 'mistake' || v.classification === 'miss') mistakes += 1
      if (!BlunderPuzzles.classes.has(v.classification)) continue
      for (const motif of v.motifs) {
        const w = byMotif.get(motif) ?? { motif, count: 0, games: 0 }
        w.count += 1
        if (!seen.has(motif)) {
          w.games += 1
          seen.add(motif)
        }
        if ((w.example?.winDrop ?? -1) < v.winDrop) {
          w.example = v
          w.exampleGameId = game.id
        }
        byMotif.set(motif, w)
      }
    }
  }
  const order = (m: Motif) => MOTIF_CASES.indexOf(m)
  const weaknesses = [...byMotif.values()].sort(
    (a, b) => b.count - a.count || b.games - a.games || order(a.motif) - order(b.motif),
  )
  const report: WeaknessReport = { gamesAnalysed: analysed.length, weaknesses, blunders, mistakes }
  if (accuracies.length > 0) report.averageAccuracy = accuracies.reduce((x, y) => x + y, 0) / accuracies.length
  return report
}
