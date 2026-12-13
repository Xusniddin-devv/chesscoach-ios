// Port of ChessCore/Rules/Rules.swift + Rules+Moves.swift. The Swift side wraps ChessKit;
// here chess.js generates legal moves and SAN, and `Position` mirrors the parts of ChessKit's
// Position the rest of ChessCore reads (pieces in ChessKit's order, side to move, clock).
//
// FEN parity with ChessKit: after a double pawn push ChessKit always writes the skipped square
// as the en-passant field (chess.js only writes it when a capture is possible). `apply` rewrites
// the field so FENs, cache keys and repetition keys match the iOS app byte for byte.
import { Chess, type Move as CjsMove, type Square as CjsSquare } from 'chess.js'

export type Color = 'w' | 'b'
export type PieceKind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
/** Algebraic square name, "a1"..."h8". */
export type Square = string

export interface Piece {
  kind: PieceKind
  color: Color
  square: Square
}

export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w')

const FILES = 'abcdefgh'

export function isSquare(s: string): boolean {
  return s.length === 2 && FILES.includes(s[0]) && s[1] >= '1' && s[1] <= '8'
}

/** File number 1...8 (a = 1). */
export function fileNumber(sq: Square): number {
  return FILES.indexOf(sq[0]) + 1
}

/** Rank value 1...8. */
export function rankValue(sq: Square): number {
  return Number(sq[1])
}

/** Square for file 1...8 and rank 1...8, or undefined off the board. */
export function squareAt(file: number, rank: number): Square | undefined {
  if (file < 1 || file > 8 || rank < 1 || rank > 8) return undefined
  return `${FILES[file - 1]}${rank}`
}

/** ChessKit bit index: a1 = 0, b1 = 1, ... h8 = 63. */
export function squareIndex(sq: Square): number {
  return (rankValue(sq) - 1) * 8 + (fileNumber(sq) - 1)
}

export function squareFromIndex(i: number): Square {
  return `${FILES[i % 8]}${Math.floor(i / 8) + 1}`
}

/** Light squares: a1 is dark. */
export function isLightSquare(sq: Square): boolean {
  return (fileNumber(sq) + rankValue(sq)) % 2 === 1
}

const KIND_ORDER: PieceKind[] = ['k', 'q', 'r', 'b', 'n', 'p']

/** A parsed FEN, mirroring what ChessCore reads from ChessKit's `Position`. */
export class Position {
  readonly board: (Piece | undefined)[]
  readonly sideToMove: Color
  readonly castling: string
  readonly enPassant: Square | undefined
  readonly halfmoves: number
  readonly fullmoves: number
  readonly fenString: string

  private constructor(
    board: (Piece | undefined)[],
    sideToMove: Color,
    castling: string,
    enPassant: Square | undefined,
    halfmoves: number,
    fullmoves: number,
    fen: string,
  ) {
    this.board = board
    this.sideToMove = sideToMove
    this.castling = castling
    this.enPassant = enPassant
    this.halfmoves = halfmoves
    this.fullmoves = fullmoves
    this.fenString = fen
  }

  /** Parses a FEN; undefined when it is not six well-formed fields (like `Position(fen:)`). */
  static parse(fen: string): Position | undefined {
    const parts = fen.split(' ')
    if (parts.length !== 6) return undefined
    const rows = parts[0].split('/')
    if (rows.length !== 8) return undefined
    const board: (Piece | undefined)[] = new Array(64).fill(undefined)
    for (let r = 0; r < 8; r++) {
      const rank = 8 - r
      let file = 0
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          file += Number(ch)
        } else {
          const lower = ch.toLowerCase()
          if (!'pnbrqk'.includes(lower)) return undefined
          file += 1
          if (file > 8) return undefined
          const square = squareAt(file, rank)!
          board[squareIndex(square)] = { kind: lower as PieceKind, color: ch === lower ? 'b' : 'w', square }
        }
      }
      if (file !== 8) return undefined
    }
    if (parts[1] !== 'w' && parts[1] !== 'b') return undefined
    if (!/^(-|K?Q?k?q?)$/.test(parts[2]) || parts[2] === '') return undefined
    const ep = parts[3] === '-' ? undefined : parts[3]
    if (ep !== undefined && !isSquare(ep)) return undefined
    const half = Number(parts[4])
    const full = Number(parts[5])
    if (!Number.isInteger(half) || half < 0 || !Number.isInteger(full) || full < 0) return undefined
    return new Position(board, parts[1] as Color, parts[2], ep, half, full, fen)
  }

  piece(at: Square): Piece | undefined {
    if (!isSquare(at)) return undefined
    return this.board[squareIndex(at)]
  }

  /** Every piece, in ChessKit's order: black k q r b n p, then white; squares ascending a1→h8. */
  get pieces(): Piece[] {
    const out: Piece[] = []
    for (const color of ['b', 'w'] as Color[]) {
      for (const kind of KIND_ORDER) {
        for (let i = 0; i < 64; i++) {
          const p = this.board[i]
          if (p && p.color === color && p.kind === kind) out.push(p)
        }
      }
    }
    return out
  }

  /** ChessKit's `hasInsufficientMaterial`. */
  get hasInsufficientMaterial(): boolean {
    const all = this.board.filter((p): p is Piece => p !== undefined)
    if (all.some((p) => p.kind === 'p' || p.kind === 'r' || p.kind === 'q')) return false
    if (all.length <= 3) return true
    const bishops = all.filter((p) => p.kind === 'b')
    const knights = all.filter((p) => p.kind === 'n')
    const allLight = bishops.every((b) => isLightSquare(b.square))
    const allDark = bishops.every((b) => !isLightSquare(b.square))
    return knights.length === 0 && (allLight || allDark)
  }
}

export interface AppliedMove {
  fenAfter: string
  san: string
  isCapture: boolean
  isEnPassant: boolean
  isCastle: boolean
  promotion?: PieceKind
}

export type GameState =
  | { kind: 'active' }
  | { kind: 'check' }
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'stalemate' }
  | { kind: 'insufficientMaterial' }
  | { kind: 'threefold' }
  | { kind: 'fiftyMove' }

const KNIGHT_OFFSETS: [number, number][] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]
const KING_OFFSETS: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]
const DIAGONALS: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const ORTHOGONALS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

function chessFor(fen: string): Chess | undefined {
  if (!Position.parse(fen)) return undefined
  try {
    return new Chess(fen, { skipValidation: true })
  } catch {
    return undefined
  }
}

/** chess.js FEN with ChessKit's en-passant convention (see file header). */
function chessKitFen(fen: string, move: CjsMove): string {
  const parts = fen.split(' ')
  if (move.isBigPawn()) {
    parts[3] = `${move.from[0]}${move.color === 'w' ? '3' : '6'}`
  } else {
    parts[3] = '-'
  }
  return parts.join(' ')
}

function normalizeSan(san: string): string {
  return [...san].filter((c) => !'+#!?'.includes(c)).join('').replaceAll('0-0', 'O-O')
}

function legalMoveCountOf(position: Position): number {
  const chess = chessFor(position.fenString)
  return chess ? chess.moves().length : 0
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function repetitionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ')
}

export interface RulesApi {
  readonly startFen: string
  attackers(square: Square, color: Color, position: Position): Square[]
  piece(square: Square, fen: string): Piece | undefined
  legalMoveCount(fen: string): number | undefined
  apply(uci: string, fen: string): AppliedMove | undefined
  fen(startFen: string, moves: string[]): string | undefined
  state(fen: string, history: string[], startFen?: string): GameState
  legalMoves(fen: string): string[]
  uci(san: string, fen: string): string | undefined
  isCheckmate(fen: string): boolean
  opponentInCheck(fen: string): boolean
}

export const Rules: RulesApi = {
  startFen: START_FEN,

  /** Squares of `color` pieces that attack `square` (pseudo-attacks: pins are ignored). */
  attackers(square: Square, color: Color, position: Position): Square[] {
    const f = fileNumber(square)
    const r = rankValue(square)
    const result: Square[] = []
    const look = (kind: PieceKind, offsets: [number, number][]) => {
      for (const [df, dr] of offsets) {
        const s = squareAt(f + df, r + dr)
        if (s === undefined) continue
        const p = position.piece(s)
        if (p && p.color === color && p.kind === kind) result.push(s)
      }
    }
    const slide = (dirs: [number, number][], kinds: PieceKind[]) => {
      for (const [df, dr] of dirs) {
        let cf = f + df
        let cr = r + dr
        for (let s = squareAt(cf, cr); s !== undefined; s = squareAt(cf, cr)) {
          const p = position.piece(s)
          if (p) {
            if (p.color === color && kinds.includes(p.kind)) result.push(s)
            break
          }
          cf += df
          cr += dr
        }
      }
    }
    // A white pawn attacks upward, so it sits one rank below the target.
    const pawnRankDelta = color === 'w' ? -1 : 1
    look('p', [[-1, pawnRankDelta], [1, pawnRankDelta]])
    look('n', KNIGHT_OFFSETS)
    look('k', KING_OFFSETS)
    slide(DIAGONALS, ['b', 'q'])
    slide(ORTHOGONALS, ['r', 'q'])
    return result
  },

  piece(square: Square, fen: string): Piece | undefined {
    return Position.parse(fen)?.piece(square)
  },

  legalMoveCount(fen: string): number | undefined {
    const position = Position.parse(fen)
    if (!position) return undefined
    return legalMoveCountOf(position)
  },

  apply(uci: string, fen: string): AppliedMove | undefined {
    if (uci.length !== 4 && uci.length !== 5) return undefined
    const from = uci.slice(0, 2)
    const to = uci.slice(2, 4)
    if (!isSquare(from) || !isSquare(to)) return undefined
    let promotion: PieceKind | undefined
    if (uci.length === 5) {
      const c = uci[4]
      if (c !== 'q' && c !== 'r' && c !== 'b' && c !== 'n') return undefined
      promotion = c
    }
    const position = Position.parse(fen)
    if (!position) return undefined
    const mover = position.piece(from)
    if (!mover || mover.color !== position.sideToMove) return undefined
    const chess = chessFor(fen)
    if (!chess) return undefined
    const candidates = chess.moves({ square: from as CjsSquare, verbose: true }).filter((m) => m.to === to)
    if (candidates.length === 0) return undefined
    const isPromotion = candidates.some((m) => m.promotion !== undefined)
    // Promotion without a suffix is not a valid UCI move, nor a suffix on a non-promotion.
    if (isPromotion !== (promotion !== undefined)) return undefined
    const move = candidates.find((m) => m.promotion === promotion)
    if (!move) return undefined
    chess.move(move)
    return {
      fenAfter: chessKitFen(chess.fen(), move),
      san: move.san,
      isCapture: move.isCapture() || move.isEnPassant(),
      isEnPassant: move.isEnPassant(),
      isCastle: move.isKingsideCastle() || move.isQueensideCastle(),
      promotion,
    }
  },

  fen(startFen: string, moves: string[]): string | undefined {
    let fen = startFen
    for (const m of moves) {
      const applied = Rules.apply(m, fen)
      if (!applied) return undefined
      fen = applied.fenAfter
    }
    return fen
  },

  state(fen: string, history: string[], startFen: string = START_FEN): GameState {
    const position = Position.parse(fen)
    if (!position) return { kind: 'active' }
    const king = position.pieces.find((p) => p.kind === 'k' && p.color === position.sideToMove)
    const inCheck = king ? Rules.attackers(king.square, opposite(position.sideToMove), position).length > 0 : false
    if (legalMoveCountOf(position) === 0) {
      return inCheck ? { kind: 'checkmate', winner: opposite(position.sideToMove) } : { kind: 'stalemate' }
    }
    if (position.hasInsufficientMaterial) return { kind: 'insufficientMaterial' }
    if (isThreefold(fen, history, startFen)) return { kind: 'threefold' }
    if (position.halfmoves >= 100) return { kind: 'fiftyMove' }
    return inCheck ? { kind: 'check' } : { kind: 'active' }
  },

  /** Every legal move in `fen` as UCI (promotions spelled out for all four pieces), sorted. */
  legalMoves(fen: string): string[] {
    const chess = chessFor(fen)
    if (!chess) return []
    return chess
      .moves({ verbose: true })
      .map((m) => m.from + m.to + (m.promotion ?? ''))
      .sort()
  },

  /** The UCI of the legal move written `san` in `fen` ("+", "#", "!" and "?" ignored). */
  uci(san: string, fen: string): string | undefined {
    const wanted = normalizeSan(san)
    return Rules.legalMoves(fen).find((u) => {
      const applied = Rules.apply(u, fen)
      return applied ? normalizeSan(applied.san) === wanted : false
    })
  },

  /** True when the side to move is checkmated. */
  isCheckmate(fen: string): boolean {
    return Rules.state(fen, [], fen).kind === 'checkmate'
  },

  /** True when the side NOT to move is in check: such a position cannot arise in a game. */
  opponentInCheck(fen: string): boolean {
    const position = Position.parse(fen)
    if (!position) return false
    const king = position.pieces.find((p) => p.kind === 'k' && p.color === opposite(position.sideToMove))
    if (!king) return false
    return Rules.attackers(king.square, position.sideToMove, position).length > 0
  },
}

function isThreefold(fen: string, history: string[], startFen: string): boolean {
  const target = repetitionKey(fen)
  let current = startFen
  let count = repetitionKey(current) === target ? 1 : 0
  for (const m of history) {
    const applied = Rules.apply(m, current)
    if (!applied) return false
    current = applied.fenAfter
    if (repetitionKey(current) === target) count += 1
  }
  return count >= 3
}
