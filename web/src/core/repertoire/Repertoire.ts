// The player's opening repertoire, built from their own games (bot games and imports; never pro
// games or the analysis board): for each colour a move tree with games and score, the openings
// they play (named by the opening book), where they leave the book, and the weak spots: the
// position where their first big mistake of the opening / middlegame happened (stored review
// verdicts: mistake, miss or blunder, i.e. a drop of 10+ points of win chance), or, for lost
// games nobody has reviewed yet, the move where they left the book (when that keeps happening).
import type { Verdict } from '../analysis/Classifier'
import type { MoveClass } from '../analysis/MoveClass'
import type { Opening } from '../analysis/OpeningBook'
import type { GameSnapshot } from '../persistence/GameSnapshot'
import { Rules, START_FEN, type Color } from '../rules/Rules'

/** Plies the move tree keeps (ten moves each side). */
export const TREE_PLIES = 20
/** A big mistake counts as "the first" within the first twenty moves (Review's masters card). */
export const WEAK_MAX_PLY = 40
/**
 * The repertoire's lines to fix stop at move 12: past that a position is a one-off of one game,
 * not part of a line the player keeps playing (and a drill from move 1 would be too long).
 */
export const SPOT_MAX_PLY = 24
/** "Big" mistakes, the existing classification (win chance down by 10 points or more). */
export const BIG_MISTAKES: readonly MoveClass[] = ['mistake', 'miss', 'blunder']
/** An opening needs this many games before an insight names it. */
export const MIN_GAMES_FOR_INSIGHT = 2

export interface Tally {
  games: number
  wins: number
  draws: number
  losses: number
}

/** Points per game from the player's side, 0...100. */
export function scoreOf(t: Tally): number {
  return t.games === 0 ? 0 : Math.round(((t.wins + t.draws / 2) / t.games) * 100)
}

export interface RepNode extends Tally {
  /** UCI moves from the start position to here. */
  path: string[]
  /** The move into this node ('' at the root). */
  uci: string
  san: string
  fen: string
  /** The deepest named opening on the way here. */
  opening?: Opening
  /** Most played first. */
  children: RepNode[]
}

/** An opening family ("Sicilian Defense") the player plays with one colour. */
export interface OpeningLine extends Tally {
  name: string
  eco: string
  color: Color
}

export interface WeakSpot {
  /** Stable while the games don't change: colour and the path. */
  id: string
  color: Color
  /** UCI moves before the player's move. */
  path: string[]
  sans: string[]
  /** The position, the player to move. */
  fen: string
  /** The move the player made here most often. */
  played: { uci: string; san: string }
  /** The engine's line from `fen` (the fix first), when a review stored it. */
  fix?: { uci: string; san: string; line: string[] }
  /** `mistake`: a reviewed big mistake; `book`: left the book here in a lost, unreviewed game. */
  kind: 'mistake' | 'book'
  /** Games where this happened, and how many of them were lost. */
  games: number
  losses: number
  /** Average drop in win chance (mistakes). */
  drop?: number
  opening?: Opening
  moveNumber: number
  gameIds: string[]
}

export interface Repertoire {
  color: Color
  tally: Tally
  root: RepNode
  openings: OpeningLine[]
  weakSpots: WeakSpot[]
  /** Median move number where the player made the first move out of the book. */
  bookExit?: number
}

export interface OpeningLookup {
  lookup(fen: string): Opening | undefined
}

export type Outcome = 'win' | 'draw' | 'loss'

export function outcomeFor(s: GameSnapshot): Outcome | undefined {
  if (s.result === '1/2-1/2') return 'draw'
  if (s.result === '1-0') return s.userColor === 'w' ? 'win' : 'loss'
  if (s.result === '0-1') return s.userColor === 'b' ? 'win' : 'loss'
  return undefined
}

const tallyAdd = (t: Tally, o: Outcome) => {
  t.games += 1
  if (o === 'win') t.wins += 1
  else if (o === 'draw') t.draws += 1
  else t.losses += 1
}

const emptyTally = (): Tally => ({ games: 0, wins: 0, draws: 0, losses: 0 })

const sameStart = (fen: string) => fen.split(' ').slice(0, 4).join(' ') === START_FEN.split(' ').slice(0, 4).join(' ')

/** The opening family: "Sicilian Defense: Najdorf Variation" → "Sicilian Defense". */
export function familyOf(name: string): string {
  return name.split(':')[0].trim()
}

/** The game's verdicts: the stored review, else the ones Training graded live. */
function verdictsOf(s: GameSnapshot): Verdict[] {
  return s.analysis?.verdicts ?? s.verdicts
}

const reviewed = (s: GameSnapshot) => s.analysis !== undefined

interface Replay {
  fens: string[]
  sans: string[]
}

function replay(s: GameSnapshot): Replay | undefined {
  const fens = [START_FEN]
  const sans: string[] = []
  let fen = START_FEN
  for (const uci of s.moves) {
    const applied = Rules.apply(uci, fen)
    if (!applied) return undefined
    fen = applied.fenAfter
    fens.push(fen)
    sans.push(applied.san)
  }
  return { fens, sans }
}

const moverAt = (ply: number): Color => (ply % 2 === 0 ? 'w' : 'b')
const moveNumberAt = (ply: number) => Math.floor(ply / 2) + 1
const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** The player's first big mistake within the first 20 moves (index into moves), if reviewed. */
export function firstBigMistake(s: GameSnapshot): Verdict | undefined {
  return verdictsOf(s)
    .filter((v) => v.mover === s.userColor && v.ply <= WEAK_MAX_PLY && BIG_MISTAKES.includes(v.classification))
    .sort((a, b) => a.ply - b.ply)[0]
}

/**
 * Plies from the start up to the last named position of the first 30 (the book's table names
 * positions, not every move on the way: 1.d4 Nf6 2.c4 e6 has no name but 3.Nc3 Bb4 does, so
 * the deepest name, not the first gap, is where the book ends).
 */
function bookPlies(fens: string[], book: OpeningLookup): number {
  let n = 0
  for (let i = 1; i < Math.min(fens.length, 31); i++) if (book.lookup(fens[i]) !== undefined) n = i
  return n
}

function median(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined
  const sorted = [...xs].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}

/** The engine line of a verdict as UCI moves from its position, the best move first. */
function fixOf(v: Verdict): WeakSpot['fix'] {
  if (!v.bestMove) return undefined
  const pv = v.facts.bestPv[0] === v.bestMove ? v.facts.bestPv : [v.bestMove]
  return { uci: v.bestMove, san: v.bestSan || v.bestMove, line: [...pv] }
}

/** Builds one colour's repertoire from the player's games (others and unfinished ones are skipped). */
export function buildRepertoire(games: readonly GameSnapshot[], color: Color, book: OpeningLookup): Repertoire {
  const root: RepNode = { ...emptyTally(), path: [], uci: '', san: '', fen: START_FEN, children: [] }
  const tally = emptyTally()
  const families = new Map<string, OpeningLine>()
  const spots = new Map<string, { spot: WeakSpot; played: Map<string, { uci: string; san: string; n: number }>; drops: number[] }>()
  const exits: number[] = []

  for (const s of games) {
    if (s.userColor !== color || s.source === 'pro' || s.source === 'freeplay' || !sameStart(s.startFen)) continue
    const outcome = outcomeFor(s)
    if (!outcome || s.moves.length < 2) continue
    const r = replay(s)
    if (!r) continue
    tallyAdd(tally, outcome)
    tallyAdd(root, outcome)

    // The tree.
    let node = root
    let opening: Opening | undefined = book.lookup(START_FEN)
    for (let i = 0; i < Math.min(TREE_PLIES, s.moves.length); i++) {
      const uci = s.moves[i]
      opening = book.lookup(r.fens[i + 1]) ?? opening
      let child = node.children.find((c) => c.uci === uci)
      if (!child) {
        child = { ...emptyTally(), path: s.moves.slice(0, i + 1), uci, san: r.sans[i], fen: r.fens[i + 1], opening, children: [] }
        node.children.push(child)
      }
      tallyAdd(child, outcome)
      node = child
    }

    // The opening family (deepest name in the first 30 plies).
    let named: Opening | undefined
    for (let i = 1; i < Math.min(r.fens.length, 31); i++) named = book.lookup(r.fens[i]) ?? named
    if (named) {
      const name = familyOf(named.name)
      const line = families.get(name) ?? { ...emptyTally(), name, eco: named.eco, color }
      tallyAdd(line, outcome)
      families.set(name, line)
    }

    // Leaving the book.
    const inBook = bookPlies(r.fens, book)
    const leftByPlayer = inBook < s.moves.length && moverAt(inBook) === color
    if (leftByPlayer) exits.push(moveNumberAt(inBook))

    // The weak spot of this game.
    let at: number | undefined
    let kind: WeakSpot['kind'] = 'mistake'
    let verdict: Verdict | undefined
    if (reviewed(s) || verdictsOf(s).length > 0) {
      verdict = firstBigMistake(s)
      if (verdict && verdict.ply - 1 < s.moves.length && verdict.ply <= SPOT_MAX_PLY) at = verdict.ply - 1
    }
    if (!reviewed(s) && at === undefined && outcome === 'loss' && leftByPlayer && inBook < SPOT_MAX_PLY) {
      at = inBook
      kind = 'book'
    }
    if (at === undefined) continue
    const key = `${color}:${positionKey(r.fens[at])}`
    let entry = spots.get(key)
    if (!entry) {
      entry = {
        spot: {
          id: `${color}:${s.moves.slice(0, at).join('-')}`,
          color,
          path: s.moves.slice(0, at),
          sans: r.sans.slice(0, at),
          fen: r.fens[at],
          played: { uci: s.moves[at], san: r.sans[at] },
          kind,
          games: 0,
          losses: 0,
          opening: undefined,
          moveNumber: moveNumberAt(at),
          gameIds: [],
        },
        played: new Map(),
        drops: [],
      }
      let o: Opening | undefined
      for (let i = 0; i <= at; i++) o = book.lookup(r.fens[i]) ?? o
      entry.spot.opening = o
      spots.set(key, entry)
    }
    const spot = entry.spot
    spot.games += 1
    if (outcome === 'loss') spot.losses += 1
    spot.gameIds.push(s.id)
    const p = entry.played.get(s.moves[at]) ?? { uci: s.moves[at], san: r.sans[at], n: 0 }
    p.n += 1
    entry.played.set(s.moves[at], p)
    if (kind === 'mistake' && verdict) {
      // A reviewed mistake outranks a book exit found at the same position.
      spot.kind = 'mistake'
      entry.drops.push(verdict.winDrop)
      spot.fix ??= fixOf(verdict)
    }
  }

  const sortTree = (n: RepNode) => {
    n.children.sort((a, b) => b.games - a.games || a.san.localeCompare(b.san))
    n.children.forEach(sortTree)
  }
  sortTree(root)

  const weakSpots = [...spots.values()]
    // One lost game that left the book is noise (the book names positions, not every sound move).
    .filter(({ spot }) => spot.kind === 'mistake' || spot.games >= 2)
    .map(({ spot, played, drops }) => {
      const top = [...played.values()].sort((a, b) => b.n - a.n)[0]
      spot.played = { uci: top.uci, san: top.san }
      if (drops.length > 0) spot.drop = Math.round((drops.reduce((a, b) => a + b, 0) / drops.length) * 10) / 10
      if (spot.fix && spot.fix.uci === spot.played.uci) spot.fix = undefined
      return spot
    })
    .sort((a, b) => b.games - a.games || b.losses - a.losses || (a.kind === b.kind ? 0 : a.kind === 'mistake' ? -1 : 1) || (b.drop ?? 0) - (a.drop ?? 0) || a.path.length - b.path.length)

  const openings = [...families.values()].sort((a, b) => b.games - a.games || scoreOf(b) - scoreOf(a) || a.name.localeCompare(b.name))
  return { color, tally, root, openings, weakSpots, bookExit: median(exits) }
}

/** The node at `path`, or undefined when the player never played it. */
export function nodeAt(root: RepNode, path: readonly string[]): RepNode | undefined {
  let node: RepNode | undefined = root
  for (const uci of path) {
    node = node?.children.find((c) => c.uci === uci)
    if (!node) return undefined
  }
  return node
}

/** The most played line from `node` down (the "top line"), as nodes. */
export function mainLine(node: RepNode, plies = TREE_PLIES): RepNode[] {
  const out: RepNode[] = []
  let n = node
  while (out.length < plies && n.children.length > 0) {
    n = n.children[0]
    out.push(n)
  }
  return out
}

export type Insight =
  | { kind: 'losesMost'; color: Color; opening: OpeningLine }
  | { kind: 'bestIn'; color: Color; opening: OpeningLine }
  | { kind: 'costsMost'; color: Color; spot: WeakSpot }
  | { kind: 'leavesBook'; color: Color; moveNumber: number }

/**
 * The few things worth saying, most useful first: the opening that loses most (either colour),
 * the spot that costs most often, where the book ends, the best opening. At most `limit`.
 */
export function insightsOf(reps: readonly Repertoire[], limit = 3): Insight[] {
  const out: Insight[] = []
  const candidates = reps.flatMap((r) => r.openings.filter((o) => o.games >= MIN_GAMES_FOR_INSIGHT))
  const worst = [...candidates].filter((o) => scoreOf(o) < 50).sort((a, b) => scoreOf(a) - scoreOf(b) || b.losses - a.losses)[0]
  if (worst) out.push({ kind: 'losesMost', color: worst.color, opening: worst })
  const spot = reps
    .flatMap((r) => r.weakSpots)
    .filter((w) => w.games >= MIN_GAMES_FOR_INSIGHT)
    .sort((a, b) => b.games - a.games || b.losses - a.losses)[0]
  if (spot) out.push({ kind: 'costsMost', color: spot.color, spot })
  const exit = [...reps].filter((r) => r.bookExit !== undefined).sort((a, b) => (a.bookExit ?? 0) - (b.bookExit ?? 0))[0]
  if (exit?.bookExit !== undefined) out.push({ kind: 'leavesBook', color: exit.color, moveNumber: exit.bookExit })
  const best = [...candidates].filter((o) => scoreOf(o) >= 60 && o !== worst).sort((a, b) => scoreOf(b) - scoreOf(a) || b.games - a.games)[0]
  if (best) out.push({ kind: 'bestIn', color: best.color, opening: best })
  return out.slice(0, limit)
}
