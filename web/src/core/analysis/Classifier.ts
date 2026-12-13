// Port of ChessCore/Analysis/Classifier.swift (web-rules.md "Classification").
import type { AnalysisResult, Score } from '../engine/EngineTypes'
import { Rules, type Color } from '../rules/Rules'
import { toCp, winPercent } from './EvalMath'
import { isSacrifice } from './Material'
import { isMoveClass, isNegativeClass, type MoveClass } from './MoveClass'
import { detectMotifs, isMotif, type Motif } from './Motifs'

export interface PlayedMoveInput {
  fenBefore: string
  fenAfter: string
  playedUci: string
  playedSan: string
  mover: Color
  ply: number
  before: AnalysisResult
  after: AnalysisResult
}

export interface MoveFacts {
  fenBefore: string
  fenAfter: string
  playedUci: string
  playedSan: string
  bestUci: string
  bestPv: string[]
  bestReplyUci: string
  cpLoss: number
  evalAfterWhiteCp: number
  mateForMoverBefore?: number
  mateAgainstMoverAfter?: number
  moveNumber: number
  mover: Color
}

export interface Verdict {
  ply: number
  san: string
  uci: string
  mover: Color
  classification: MoveClass
  cpLoss: number
  winDrop: number
  evalWhiteCp: number
  mateBefore?: number
  mateAfter?: number
  bestMove: string
  bestSan: string
  bestLineSan: string[]
  motifs: Motif[]
  facts: MoveFacts
}

// MARK: Lenient decoding (stored inside saved games)

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isColor = (x: unknown): x is Color => x === 'w' || x === 'b'
const isStrArray = (x: unknown): x is string[] => Array.isArray(x) && x.every(isStr)

class DecodeError extends Error {}

function req<T>(o: Obj, key: string, guard: (x: unknown) => x is T): T {
  const v = o[key]
  if (!guard(v)) throw new DecodeError(`missing or bad ${key}`)
  return v
}

/** `decodeIfPresent`: undefined when absent/null, throws when present but the wrong type. */
function opt<T>(o: Obj, key: string, guard: (x: unknown) => x is T): T | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  if (!guard(v)) throw new DecodeError(`bad ${key}`)
  return v
}

/** Swift `Piece.Color` encodes as "white"/"black"; accept both spellings. */
function colorOf(x: unknown): Color | undefined {
  if (isColor(x)) return x
  if (x === 'white') return 'w'
  if (x === 'black') return 'b'
  return undefined
}
const isColorLike = (x: unknown): x is string => colorOf(x) !== undefined

export function decodeMoveFacts(json: unknown): MoveFacts {
  if (!isObj(json)) throw new DecodeError('facts')
  return {
    fenBefore: req(json, 'fenBefore', isStr),
    fenAfter: req(json, 'fenAfter', isStr),
    playedUci: req(json, 'playedUci', isStr),
    playedSan: req(json, 'playedSan', isStr),
    bestUci: req(json, 'bestUci', isStr),
    cpLoss: req(json, 'cpLoss', isInt),
    evalAfterWhiteCp: req(json, 'evalAfterWhiteCp', isInt),
    mover: colorOf(req(json, 'mover', isColorLike))!,
    bestPv: opt(json, 'bestPv', isStrArray) ?? [],
    bestReplyUci: opt(json, 'bestReplyUci', isStr) ?? '',
    mateForMoverBefore: opt(json, 'mateForMoverBefore', isInt),
    mateAgainstMoverAfter: opt(json, 'mateAgainstMoverAfter', isInt),
    moveNumber: opt(json, 'moveNumber', isInt) ?? 1,
  }
}

/** Throws when the verdict cannot be decoded (callers drop it). Unknown motifs are dropped. */
export function decodeVerdict(json: unknown): Verdict {
  if (!isObj(json)) throw new DecodeError('verdict')
  const bestMove = req(json, 'bestMove', isStr)
  const classification = req(json, 'classification', isStr)
  if (!isMoveClass(classification)) throw new DecodeError('classification')
  return {
    ply: req(json, 'ply', isInt),
    san: req(json, 'san', isStr),
    uci: req(json, 'uci', isStr),
    mover: colorOf(req(json, 'mover', isColorLike))!,
    classification,
    cpLoss: req(json, 'cpLoss', isInt),
    winDrop: req(json, 'winDrop', isNum),
    evalWhiteCp: req(json, 'evalWhiteCp', isInt),
    bestMove,
    facts: decodeMoveFacts(json.facts),
    mateBefore: opt(json, 'mateBefore', isInt),
    mateAfter: opt(json, 'mateAfter', isInt),
    bestSan: opt(json, 'bestSan', isStr) ?? bestMove,
    bestLineSan: opt(json, 'bestLineSan', isStrArray) ?? [],
    motifs: (opt(json, 'motifs', isStrArray) ?? []).filter(isMotif),
  }
}

// MARK: Classification

/** JS `Math.round` semantics: halves round toward +infinity. */
function jsRound(x: number): number {
  return Math.floor(x + 0.5)
}

function sideToMove(fen: string): Color {
  return fen.split(' ').filter((s) => s !== '')[1] === 'b' ? 'b' : 'w'
}

function moveNumber(fen: string): number {
  const fields = fen.split(' ').filter((s) => s !== '')
  if (fields.length < 6) return 1
  const n = Number(fields[5])
  return /^[+-]?\d+$/.test(fields[5]) && Number.isFinite(n) ? n : 1
}

export function classifyPlayed(input: PlayedMoveInput): Verdict {
  const mover = input.mover
  const sideAfter = sideToMove(input.fenAfter)
  const beforeTop: Score = input.before.lines[0]?.score ?? { cp: 0 }
  const afterTop: Score = input.after.lines[0]?.score ?? { cp: 0 }

  const s = toCp(beforeTop, mover)
  const c = toCp(afterTop, sideAfter)
  const u = mover === 'w' ? 1 : -1

  const cpLossRaw = Math.max(0, u * (s - c))
  const wasBest = input.before.bestMove === input.playedUci || cpLossRaw <= 5
  const gapToSecond =
    input.before.lines.length >= 2
      ? Math.max(0, u * (toCp(input.before.lines[0].score, mover) - toCp(input.before.lines[1].score, mover)))
      : 0

  const moverWin = (cp: number) => (mover === 'w' ? winPercent(cp) : 100 - winPercent(cp))
  const winBefore = moverWin(s)
  const winDropRaw = Math.max(0, winBefore - moverWin(c))
  const winAfter = winBefore - winDropRaw

  const hadMate = (beforeTop.mate ?? 0) > 0
  const mateBefore = hadMate ? beforeTop.mate : undefined
  const mateAfter = (afterTop.mate ?? 0) > 0 ? afterTop.mate : undefined

  const legalCount = Rules.legalMoveCount(input.fenBefore) ?? 30
  const isBook = input.ply <= 8 && cpLossRaw <= 35

  let cls: MoveClass
  if (legalCount <= 1) {
    cls = 'forced'
  } else if ((hadMate || winBefore >= 85) && winAfter < 70) {
    cls = 'miss'
  } else if (
    (wasBest || cpLossRaw <= 30) &&
    winBefore < 90 &&
    winAfter >= 50 &&
    isSacrifice(input.fenBefore, input.fenAfter, input.playedUci, mover)
  ) {
    cls = 'brilliant'
  } else if (isBook) {
    cls = 'book'
  } else if (wasBest && gapToSecond >= 150) {
    cls = 'great'
  } else if (wasBest) {
    cls = 'best'
  } else if (winDropRaw >= 20) {
    cls = 'blunder'
  } else if (winDropRaw >= 10) {
    cls = 'mistake'
  } else if (winDropRaw >= 5) {
    cls = 'inaccuracy'
  } else if (cpLossRaw <= 20) {
    cls = 'excellent'
  } else {
    cls = 'good'
  }

  const bestUci = input.before.bestMove === '' ? input.playedUci : input.before.bestMove
  const bestSan = Rules.apply(bestUci, input.fenBefore)?.san ?? bestUci
  const bestPv = input.before.lines[0]?.pv ?? []

  const bestLineSan: string[] = []
  let fen = input.fenAfter
  for (const uci of (input.after.lines[0]?.pv ?? []).slice(0, 6)) {
    const applied = Rules.apply(uci, fen)
    if (!applied) break
    bestLineSan.push(applied.san)
    fen = applied.fenAfter
  }

  const cpLoss = Math.trunc(jsRound(cpLossRaw))
  const facts: MoveFacts = {
    fenBefore: input.fenBefore,
    fenAfter: input.fenAfter,
    playedUci: input.playedUci,
    playedSan: input.playedSan,
    bestUci,
    bestPv,
    bestReplyUci: input.after.bestMove,
    cpLoss,
    evalAfterWhiteCp: Math.trunc(jsRound(c)),
    mateForMoverBefore: mateBefore,
    mateAgainstMoverAfter: mateAfter,
    moveNumber: moveNumber(input.fenBefore),
    mover,
  }

  return {
    ply: input.ply,
    san: input.playedSan,
    uci: input.playedUci,
    mover,
    classification: cls,
    cpLoss,
    winDrop: jsRound(10 * winDropRaw) / 10,
    evalWhiteCp: Math.trunc(jsRound(c)),
    mateBefore,
    mateAfter,
    bestMove: bestUci,
    bestSan,
    bestLineSan,
    motifs: isNegativeClass(cls) ? detectMotifs(facts) : [],
    facts,
  }
}
