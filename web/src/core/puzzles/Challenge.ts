// "Challenge a friend" without a server: the challenge travels in the link's hash as base64url
// JSON (/challenge#…): the mode, the Rush seed or the set's puzzle ids, the challenger's score
// and an optional name. Nothing is signed, so a link is untrusted input: it is size-capped,
// every field is checked, the name is cleaned and short, and anything off is no challenge.

export type ChallengeMode = 'rush' | 'set'

export interface Challenge {
  mode: ChallengeMode
  /** Rush: the seed of the run's queue. */
  seed?: number
  /** Set: the bundled puzzles, in order. */
  ids?: string[]
  /** The challenger's display name, as they typed it (cleaned). */
  name?: string
  score: number
}

export const CHALLENGE_LIMITS = {
  hash: 1200,
  name: 20,
  ids: 20,
  rushScore: 300,
} as const

const ID = /^[A-Za-z0-9]{5}$/

/** The name a challenger typed, safe to show: no control or markup characters, spaces collapsed, 20 characters at most. */
export function cleanName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const cleaned = raw
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[<>*[\]\\`{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = Array.from(cleaned).slice(0, CHALLENGE_LIMITS.name).join('').trim()
  return chars === '' ? undefined : chars
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): string | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return undefined
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

const isInt = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max

/** The payload for `c` (short keys keep the link short). */
export function encodeChallenge(c: Challenge): string {
  const o: Record<string, unknown> = { v: 1, m: c.mode, sc: c.score }
  if (c.mode === 'rush') o.s = c.seed
  else o.ids = c.ids
  const name = cleanName(c.name)
  if (name) o.n = name
  return toBase64Url(JSON.stringify(o))
}

/** The challenge in a link's hash (with or without the leading #); undefined when it isn't one. */
export function decodeChallenge(hash: string): Challenge | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw === '' || raw.length > CHALLENGE_LIMITS.hash) return undefined
  const text = fromBase64Url(raw)
  if (text === undefined) return undefined
  let o: unknown
  try {
    o = JSON.parse(text)
  } catch {
    return undefined
  }
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined
  const r = o as Record<string, unknown>
  if (r.v !== 1) return undefined
  const name = r.n === undefined ? undefined : cleanName(r.n)
  if (r.m === 'rush') {
    if (!isInt(r.s, 1, 4_294_967_295) || !isInt(r.sc, 0, CHALLENGE_LIMITS.rushScore)) return undefined
    const c: Challenge = { mode: 'rush', seed: r.s, score: r.sc }
    if (name) c.name = name
    return c
  }
  if (r.m === 'set') {
    const ids = r.ids
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > CHALLENGE_LIMITS.ids) return undefined
    if (!ids.every((id): id is string => typeof id === 'string' && ID.test(id))) return undefined
    if (new Set(ids).size !== ids.length) return undefined
    if (!isInt(r.sc, 0, ids.length)) return undefined
    const c: Challenge = { mode: 'set', ids: [...ids], score: r.sc }
    if (name) c.name = name
    return c
  }
  return undefined
}

/** The link to send: /challenge#<payload> on `origin`. */
export function challengeUrl(origin: string, c: Challenge): string {
  return `${origin.replace(/\/$/, '')}/challenge#${encodeChallenge(c)}`
}

/** Who won, from the player's side. */
export function challengeOutcome(mine: number, theirs: number): 'won' | 'lost' | 'tied' {
  return mine > theirs ? 'won' : mine < theirs ? 'lost' : 'tied'
}
