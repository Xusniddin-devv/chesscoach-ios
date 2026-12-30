// Port of ChessCore/Analysis/OpeningBook.swift. Opening names keyed by FEN placement, side and
// castling (en passant ignored). Data: lichess-org/chess-openings (CC0).
//
// Web: the table (openings.json, ~540 KB) loads lazily. Call `await OpeningBook.load()` before
// using `lookup` / `deepest` (and before building a quick AnalysisPlan); until then lookups
// return undefined.
import { loadOpeningsData } from '../data'
import { Rules } from '../rules/Rules'

export interface Opening {
  eco: string
  name: string
}

let table: Map<string, Opening> | undefined
let loading: Promise<void> | undefined

/** Fields 1-3 plus "-": the en-passant square is ignored so transpositions match. */
function key(fen: string): string {
  return fen.split(' ').filter((s) => s !== '').slice(0, 3).join(' ') + ' -'
}

export interface OpeningBookApi {
  /** Loads openings.json once. */
  load(): Promise<void>
  /** Installs parsed openings.json rows synchronously. */
  install(rows: unknown): void
  readonly isLoaded: boolean
  lookup(fen: string): Opening | undefined
  /** The last book opening seen while replaying `moves` (UCI) from `startFen`. */
  deepest(startFen: string, moves: string[]): Opening | undefined
}

export const OpeningBook: OpeningBookApi = {
  load(): Promise<void> {
    if (table) return Promise.resolve()
    loading ??= loadOpeningsData().then((rows) => OpeningBook.install(rows))
    return loading
  },

  install(rows: unknown): void {
    const map = new Map<string, Opening>()
    if (Array.isArray(rows)) {
      for (const r of rows as { key?: unknown; eco?: unknown; name?: unknown }[]) {
        if (typeof r?.key !== 'string' || typeof r.eco !== 'string' || typeof r.name !== 'string') continue
        // uniquingKeysWith: first wins
        if (!map.has(r.key)) map.set(r.key, { eco: r.eco, name: r.name })
      }
    }
    table = map
  },

  get isLoaded(): boolean {
    return table !== undefined
  },

  lookup(fen: string): Opening | undefined {
    return table?.get(key(fen))
  },

  deepest(startFen: string, moves: string[]): Opening | undefined {
    let fen = startFen
    let found = OpeningBook.lookup(fen)
    for (const move of moves) {
      const applied = Rules.apply(move, fen)
      if (!applied) break
      fen = applied.fenAfter
      const opening = OpeningBook.lookup(fen)
      if (opening) found = opening
    }
    return found
  },
}
