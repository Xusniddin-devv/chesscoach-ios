// Port of App/Features/Shared/BoardMaterial.swift: what each side has captured, for the player bars.
import { pieceValue } from '../../core/analysis/Material'
import { Position, type Color, type Piece, type PieceKind } from '../../core/rules/Rules'

const START_COUNTS: Partial<Record<PieceKind, number>> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const TRAY_ORDER: PieceKind[] = ['p', 'n', 'b', 'r', 'q']

let last: { fen: string; pieces: readonly Piece[] } | undefined

function pieces(fen: string): readonly Piece[] {
  if (last?.fen === fen) return last.pieces
  const p = Position.parse(fen)?.pieces ?? []
  last = { fen, pieces: p }
  return p
}

/** A player bar's tray for `color` in `fen`: captured piece codes (cheapest first) and the lead in pawns. */
export function tray(color: Color, fen: string): { captured: string[]; lead: number } {
  const all = pieces(fen)
  const other: Color = color === 'w' ? 'b' : 'w'
  const captured: string[] = []
  for (const kind of TRAY_ORDER) {
    const left = all.filter((p) => p.color === other && p.kind === kind).length
    const missing = Math.max(0, (START_COUNTS[kind] ?? 0) - left)
    for (let i = 0; i < missing; i++) captured.push(`${other}${kind}`)
  }
  const nonKings = all.filter((p) => p.kind !== 'k')
  const own = nonKings.filter((p) => p.color === color).reduce((s, p) => s + pieceValue(p.kind), 0)
  const theirs = nonKings.filter((p) => p.color !== color).reduce((s, p) => s + pieceValue(p.kind), 0)
  return { captured, lead: Math.max(0, own - theirs) }
}
