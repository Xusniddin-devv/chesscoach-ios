// Port of ChessCore/Play/Levels.swift.
import type { PVLine } from '../engine/EngineTypes'
import { toCp } from '../analysis/EvalMath'
import { clamp, roundHalfAway } from '../util'

export interface HumanlikeStyle {
  /**
   * How far the bot looks: the depth of the search that scores its candidate moves. Shallow on
   * purpose: Stockfish's quiescence search still sees a hanging piece, a recapture or a mate in
   * one, but deeper tactics (a fork two moves away, a pin that wins later) go unseen, which is
   * how people at these ratings actually lose material.
   */
  depth: number
  /** Candidate moves the bot weighs (MultiPV of that search). */
  multiPV: number
  /** Softmax temperature over how much worse each candidate looks: higher plays looser moves. */
  temperatureCp: number
  /**
   * Chance of playing another of the candidates instead of weighing them (a careless move it
   * didn't check). Always a move the search put on its list, never a random legal move.
   */
  blunderChance: number
}

/** How the engine picks a bot's move for a target rating. */
export type BotStyle =
  /** Full strength to a fixed depth (lesson opponents, ratings above the ladder). */
  | { kind: 'full'; depth: number }
  /** Stockfish's own calibrated limit (`UCI_LimitStrength` + `UCI_Elo`, CCRL Blitz scale). */
  | { kind: 'limited'; uciElo: number; movetimeMs: number }
  /** Below Stockfish's lowest `UCI_Elo` (1320): a shallow search the app picks from. */
  | { kind: 'humanlike'; style: HumanlikeStyle }

export interface BotSightAnchor {
  elo: number
  /** Search depth (rounded when interpolated). */
  depth: number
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
  /** Candidate moves a humanlike bot weighs. */
  sightMultiPV: number
  /** Depth, temperature and blunder chance by rating, interpolated linearly between anchors. */
  sight: BotSightAnchor[]
}

const builtIn: BotTuning = {
  humanlikeBelow: 1500,
  uciEloOffset: 200,
  limitedMovetimeMs: 800,
  fullFrom: 2500,
  fullDepth: 15,
  sightMultiPV: 16,
  // Calibrated 2026-12-20 on Stockfish 18 lite: self-play from 18 openings plus hung-piece and
  // mate-in-1 probes (docs/reference/engine-measurements.md). Keep in step with gh-pages config/bots.json.
  sight: [
    { elo: 600, depth: 1, temperatureCp: 90, blunderChance: 0.38 },
    { elo: 800, depth: 1, temperatureCp: 75, blunderChance: 0.28 },
    { elo: 1000, depth: 2, temperatureCp: 55, blunderChance: 0.18 },
    { elo: 1300, depth: 2, temperatureCp: 40, blunderChance: 0.09 },
    { elo: 1500, depth: 3, temperatureCp: 32, blunderChance: 0.05 },
  ],
}

/** Every value inside safe bounds, anchors sorted; no anchors falls back to the built-in ones. */
export function sanitizedTuning(t: BotTuning): BotTuning {
  const cleanAnchors = t.sight
    .filter((a) => Number.isFinite(a.depth) && Number.isFinite(a.temperatureCp) && Number.isFinite(a.blunderChance))
    .map((a) => ({
      elo: clamp(a.elo, 0, 4000),
      depth: clamp(a.depth, 1, 12),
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
    sightMultiPV: clamp(t.sightMultiPV, 2, 20),
    sight: cleanAnchors.length === 0 ? builtIn.sight.map((a) => ({ ...a })) : cleanAnchors,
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
  const anchors = tuning.sight
  let depth: number
  let temperature: number
  let blunder: number
  const first = anchors[0]
  const last = anchors[anchors.length - 1]
  const i = anchors.findIndex((a) => a.elo >= elo)
  if (first && elo <= first.elo) {
    ;({ depth, temperatureCp: temperature, blunderChance: blunder } = first)
  } else if (last && elo >= last.elo) {
    ;({ depth, temperatureCp: temperature, blunderChance: blunder } = last)
  } else if (i > 0) {
    const a = anchors[i - 1]
    const b = anchors[i]
    const t = (elo - a.elo) / Math.max(b.elo - a.elo, 1)
    depth = a.depth + (b.depth - a.depth) * t
    temperature = a.temperatureCp + (b.temperatureCp - a.temperatureCp) * t
    blunder = a.blunderChance + (b.blunderChance - a.blunderChance) * t
  } else {
    depth = 2 // unreachable: sanitized tunings have anchors
    temperature = 80
    blunder = 0.05
  }
  return {
    kind: 'humanlike',
    style: { depth: Math.max(1, roundHalfAway(depth)), multiPV: tuning.sightMultiPV, temperatureCp: temperature, blunderChance: blunder },
  }
}

/** A random source in [0, 1), like `Double.random(in: 0..<1, using:)`. */
export type RandomSource = () => number

function randomElement<T>(items: readonly T[], rng: RandomSource): T | undefined {
  if (items.length === 0) return undefined
  return items[Math.min(Math.floor(rng() * items.length), items.length - 1)]
}

/**
 * When the best line beats the next by this much (a free piece, a mate), the bot has seen it and
 * never makes a careless move instead: people at every rating notice those far more reliably
 * than they avoid quiet mistakes.
 */
export const OBVIOUS_GAIN_CP = 250

/**
 * A humanlike bot's move from its shallow search's lines (scored from the side to move):
 * usually weighted by `exp(-(best - cp) / temperature)`, sometimes (`blunderChance`, never when
 * the best line is obvious) another of the lines at random. Falls back to a random legal move
 * only when no line is usable.
 */
export function pickHumanlikeMove(lines: PVLine[], legalMoves: string[], style: HumanlikeStyle, rng: RandomSource = Math.random): string {
  const candidates: { move: string; cp: number }[] = []
  for (const line of lines) {
    const move = line.pv[0]
    if (move === undefined || !legalMoves.includes(move) || candidates.some((c) => c.move === move)) continue
    candidates.push({ move, cp: toCp(line.score, 'w') })
  }
  if (candidates.length === 0) return randomElement(legalMoves, rng) ?? ''
  // Swift `max(by:)` keeps the first of equal maxima.
  let best = candidates[0]
  for (const c of candidates) if (c.cp > best.cp) best = c
  const others = candidates.filter((c) => c.move !== best.move)
  const obvious = others.every((c) => best.cp - c.cp >= OBVIOUS_GAIN_CP)
  if (others.length > 0 && !obvious && rng() < style.blunderChance) {
    return randomElement(others, rng)?.move ?? best.move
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
