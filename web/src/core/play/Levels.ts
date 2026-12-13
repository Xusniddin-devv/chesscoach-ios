// Port of ChessCore/Play/Levels.swift.
import type { PVLine } from '../engine/EngineTypes'
import { toCp } from '../analysis/EvalMath'
import { clamp, roundHalfAway } from '../util'

export interface HumanlikeStyle {
  /** Search depth of the full-strength pass that scores the candidate moves. */
  depth: number
  /** Candidate moves scored by that pass. */
  multiPV: number
  /** Softmax temperature over the candidates' centipawn loss: higher plays worse moves. */
  temperatureCp: number
  /** Chance of a random legal move instead (a hung piece, a missed threat). */
  blunderChance: number
}

/** How the engine picks a bot's move for a target rating. */
export type BotStyle =
  /** Full strength to a fixed depth (lesson opponents, ratings above the ladder). */
  | { kind: 'full'; depth: number }
  /** Stockfish's own calibrated limit (`UCI_LimitStrength` + `UCI_Elo`, CCRL Blitz scale). */
  | { kind: 'limited'; uciElo: number; movetimeMs: number }
  /** Below Stockfish's lowest `UCI_Elo` (1320): the app picks among the engine's top lines. */
  | { kind: 'humanlike'; style: HumanlikeStyle }

export interface BotTuningAnchor {
  elo: number
  temperatureCp: number
  blunderChance: number
}

/**
 * The numbers behind `botStyle`. Every value is clamped by `sanitizedTuning()` before use.
 * (The iOS app downloads replacements; the web app ships the built-in values only.)
 */
export interface BotTuning {
  /** Ratings below this use the humanlike picker; from it up, Stockfish's own limit. */
  humanlikeBelow: number
  /** Subtracted from a bot's rating to get `UCI_Elo`. */
  uciEloOffset: number
  limitedMovetimeMs: number
  /** Ratings from this up play at full strength (lesson opponents use 3000). */
  fullFrom: number
  fullDepth: number
  humanlikeDepth: number
  humanlikeMultiPV: number
  /** Temperature and blunder chance by rating, interpolated linearly between anchors. */
  anchors: BotTuningAnchor[]
}

const builtIn: BotTuning = {
  humanlikeBelow: 1500,
  uciEloOffset: 200,
  limitedMovetimeMs: 800,
  fullFrom: 2500,
  fullDepth: 15,
  humanlikeDepth: 8,
  humanlikeMultiPV: 12,
  // From two BotCalibration runs, aimed at human ACPL for each rating.
  anchors: [
    { elo: 600, temperatureCp: 250, blunderChance: 0.21 },
    { elo: 800, temperatureCp: 190, blunderChance: 0.14 },
    { elo: 1000, temperatureCp: 135, blunderChance: 0.08 },
    { elo: 1300, temperatureCp: 80, blunderChance: 0.035 },
    { elo: 1500, temperatureCp: 60, blunderChance: 0.02 },
  ],
}

/** Every value inside safe bounds, anchors sorted; no anchors falls back to the built-in ones. */
export function sanitizedTuning(t: BotTuning): BotTuning {
  const cleanAnchors = t.anchors
    .filter((a) => Number.isFinite(a.temperatureCp) && Number.isFinite(a.blunderChance))
    .map((a) => ({
      elo: clamp(a.elo, 0, 4000),
      temperatureCp: clamp(a.temperatureCp, 1, 1000),
      blunderChance: clamp(a.blunderChance, 0, 0.5),
    }))
    .sort((a, b) => a.elo - b.elo)
  return {
    humanlikeBelow: clamp(t.humanlikeBelow, 0, 4000),
    uciEloOffset: clamp(t.uciEloOffset, -500, 1000),
    limitedMovetimeMs: clamp(t.limitedMovetimeMs, 100, 5000),
    fullFrom: clamp(t.fullFrom, 1500, 4000),
    fullDepth: clamp(t.fullDepth, 4, 22),
    humanlikeDepth: clamp(t.humanlikeDepth, 1, 16),
    humanlikeMultiPV: clamp(t.humanlikeMultiPV, 2, 20),
    anchors: cleanAnchors.length === 0 ? builtIn.anchors.map((a) => ({ ...a })) : cleanAnchors,
  }
}

let current: BotTuning = builtIn

export const BotTuning = {
  builtIn: builtIn as Readonly<BotTuning>,
  /** The tuning bots use now. */
  get current(): BotTuning {
    return current
  },
  set current(value: BotTuning) {
    current = sanitizedTuning(value)
  },
}

/** The style a bot of `elo` plays with under `tuning`. */
export function botStyle(elo: number, tuning: BotTuning = BotTuning.current): BotStyle {
  if (elo >= tuning.fullFrom) return { kind: 'full', depth: tuning.fullDepth }
  if (elo >= tuning.humanlikeBelow) {
    const lowest = 1320
    const highest = 3190 // Stockfish's UCI_Elo range
    return {
      kind: 'limited',
      uciElo: Math.min(Math.max(elo - tuning.uciEloOffset, lowest), highest),
      movetimeMs: tuning.limitedMovetimeMs,
    }
  }
  const anchors = tuning.anchors
  let temperature: number
  let blunder: number
  const first = anchors[0]
  const last = anchors[anchors.length - 1]
  const i = anchors.findIndex((a) => a.elo >= elo)
  if (first && elo <= first.elo) {
    temperature = first.temperatureCp
    blunder = first.blunderChance
  } else if (last && elo >= last.elo) {
    temperature = last.temperatureCp
    blunder = last.blunderChance
  } else if (i > 0) {
    const a = anchors[i - 1]
    const b = anchors[i]
    const t = (elo - a.elo) / Math.max(b.elo - a.elo, 1)
    temperature = a.temperatureCp + (b.temperatureCp - a.temperatureCp) * t
    blunder = a.blunderChance + (b.blunderChance - a.blunderChance) * t
  } else {
    temperature = 100 // unreachable: sanitized tunings have anchors
    blunder = 0.05
  }
  return {
    kind: 'humanlike',
    style: { depth: tuning.humanlikeDepth, multiPV: tuning.humanlikeMultiPV, temperatureCp: temperature, blunderChance: blunder },
  }
}

/** A random source in [0, 1), like `Double.random(in: 0..<1, using:)`. */
export type RandomSource = () => number

function randomElement<T>(items: readonly T[], rng: RandomSource): T | undefined {
  if (items.length === 0) return undefined
  return items[Math.min(Math.floor(rng() * items.length), items.length - 1)]
}

/**
 * A humanlike bot's move: usually one of the engine's top lines, weighted by
 * `exp(-cpLoss / temperature)`, sometimes (`blunderChance`) a random legal move. `lines` are
 * scored from the side to move. Falls back to a random legal move when no line is usable.
 */
export function pickHumanlikeMove(lines: PVLine[], legalMoves: string[], style: HumanlikeStyle, rng: RandomSource = Math.random): string {
  const candidates: { move: string; cp: number }[] = []
  for (const line of lines) {
    const move = line.pv[0]
    if (move === undefined || !legalMoves.includes(move)) continue
    candidates.push({ move, cp: toCp(line.score, 'w') })
  }
  if (candidates.length === 0) return randomElement(legalMoves, rng) ?? ''
  // Swift `max(by:)` keeps the first of equal maxima.
  let best = candidates[0]
  for (const c of candidates) if (c.cp > best.cp) best = c
  if (legalMoves.length > 1 && rng() < style.blunderChance) {
    return randomElement(legalMoves.filter((m) => m !== best.move), rng) ?? best.move
  }
  const temperature = Math.max(style.temperatureCp, 1)
  const weights = candidates.map((c) => Math.exp(-(best.cp - c.cp) / temperature))
  let roll = rng() * weights.reduce((a, b) => a + b, 0)
  for (let k = 0; k < candidates.length; k++) {
    if (roll < weights[k]) return candidates[k].move
    roll -= weights[k]
  }
  return best.move
}

function strengthFraction(elo: number): number {
  return Math.min(Math.max((elo - 600) / 1700, 0), 1)
}

/** Bot move pacing in milliseconds. `jitter` is expected in [0, 1). */
export function thinkTimeMs(elo: number, jitter: number): number {
  const t = strengthFraction(elo)
  return roundHalfAway((450 + 1250 * t) * (0.7 + 0.6 * jitter))
}

/** How bad a played move looks in Training mode, from least to most severe. */
export type TrainingSeverity = 'good' | 'inaccuracy' | 'mistake' | 'blunder'

const SEVERITY_RANK: Record<TrainingSeverity, number> = { good: 0, inaccuracy: 1, mistake: 2, blunder: 3 }

/** `TrainingSeverity` ordering (Swift `Comparable`): negative when a < b. */
export function compareSeverity(a: TrainingSeverity, b: TrainingSeverity): number {
  return SEVERITY_RANK[a] - SEVERITY_RANK[b]
}

/** Classifies a centipawn loss against thresholds that tighten as the player's level rises. */
export function trainingSeverity(cpLoss: number, level: number): TrainingSeverity {
  let thresholds: { inaccuracy: number; mistake: number; blunder: number }
  if (level < 1000) {
    thresholds = { inaccuracy: 120, mistake: 250, blunder: 450 }
  } else if (level < 1600) {
    thresholds = { inaccuracy: 80, mistake: 180, blunder: 350 }
  } else {
    thresholds = { inaccuracy: 50, mistake: 120, blunder: 250 }
  }
  if (cpLoss >= thresholds.blunder) return 'blunder'
  if (cpLoss >= thresholds.mistake) return 'mistake'
  if (cpLoss >= thresholds.inaccuracy) return 'inaccuracy'
  return 'good'
}
