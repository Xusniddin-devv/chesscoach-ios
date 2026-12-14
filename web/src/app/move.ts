import { db, type ChessDB } from '../data/db'

// ChessC moved from chessc.kalandarov.uz to chessc.uz. A browser keeps each address's data
// apart, so the old address hands its games, progress and settings to the new one: it opens
// chessc.uz/move in a new tab, which says it's ready; the old page posts everything to it
// (origins checked both ways); the new tab saves it, says done, and closes. Nothing passes
// through a server.

export const NEW_ORIGIN = 'https://chessc.uz'
export const OLD_HOSTS = ['chessc.kalandarov.uz']
export const MOVE_PATH = '/move'
const MOVED_KEY = 'chessc.moved'

/** Every table except the Pro games cache (refetched on the new address). */
const TABLES = ['games', 'puzzleProgress', 'lessonProgress', 'streak', 'profile', 'plans', 'prefs', 'ratingHistory'] as const
type TableName = (typeof TABLES)[number]

export interface MovePayload {
  v: 1
  tables: Partial<Record<TableName, unknown[]>>
  local: Record<string, string>
}

export type MoveMessage =
  | { type: 'chessc-move-ready' }
  | { type: 'chessc-move-data'; payload: MovePayload }
  | { type: 'chessc-move-done'; games: number }
  | { type: 'chessc-move-failed' }

export const isOldHost = (host: string = location.host): boolean => OLD_HOSTS.includes(host)

/** The same page on the new address. */
export const newAddress = (loc: Pick<Location, 'pathname' | 'search' | 'hash'> = location): string =>
  `${NEW_ORIGIN}${loc.pathname === MOVE_PATH ? '/' : loc.pathname}${loc.search}${loc.hash}`

export const alreadyMoved = (): boolean => localStorage.getItem(MOVED_KEY) === '1'
export const markMoved = (): void => localStorage.setItem(MOVED_KEY, '1')

/** Whether this address holds anything worth moving. */
export async function hasProgress(database: ChessDB = db): Promise<boolean> {
  if (localStorage.getItem('chessc.account')) return true
  const counts = await Promise.all([database.games.count(), database.profile.count(), database.puzzleProgress.count(), database.lessonProgress.count()])
  return counts.some((n) => n > 0)
}

const localEntries = (): Record<string, string> => {
  const out: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key || !key.startsWith('chessc.') || key === MOVED_KEY) continue
    const value = localStorage.getItem(key)
    if (value !== null) out[key] = value
  }
  return out
}

export async function exportProgress(database: ChessDB = db): Promise<MovePayload> {
  const tables: MovePayload['tables'] = {}
  for (const name of TABLES) tables[name] = await database.table(name).toArray()
  return { v: 1, tables, local: localEntries() }
}

export function isPayload(x: unknown): x is MovePayload {
  if (!x || typeof x !== 'object') return false
  const p = x as MovePayload
  if (p.v !== 1 || !p.tables || typeof p.tables !== 'object' || !p.local || typeof p.local !== 'object') return false
  return Object.entries(p.tables).every(([name, rows]) => (TABLES as readonly string[]).includes(name) && Array.isArray(rows))
}

/**
 * Saves a moved copy. Rows from the old address win on the same key (that's where the person
 * played until now); rows only the new address has stay. A local setting is only filled in
 * when the new address doesn't have one yet.
 */
export async function importProgress(payload: MovePayload, database: ChessDB = db): Promise<number> {
  await database.transaction('rw', TABLES.map((n) => database.table(n)), async () => {
    for (const name of TABLES) {
      const rows = payload.tables[name]
      if (rows?.length) await database.table(name).bulkPut(rows)
    }
  })
  for (const [key, value] of Object.entries(payload.local)) {
    if (key.startsWith('chessc.') && typeof value === 'string' && localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }
  return payload.tables.games?.length ?? 0
}

/** The new address's side: runs on chessc.uz/move when an old address opened it. */
export function receiveMove(onDone: (games: number) => void, onFail: () => void): () => void {
  const opener = window.opener as Window | null
  if (!opener) {
    onFail()
    return () => {}
  }
  const listener = (event: MessageEvent) => {
    if (!OLD_HOSTS.some((h) => event.origin === `https://${h}`)) return
    const msg = event.data as MoveMessage
    if (msg?.type !== 'chessc-move-data' || !isPayload(msg.payload)) return
    importProgress(msg.payload).then(
      (games) => {
        opener.postMessage({ type: 'chessc-move-done', games } satisfies MoveMessage, event.origin)
        onDone(games)
      },
      () => {
        opener.postMessage({ type: 'chessc-move-failed' } satisfies MoveMessage, event.origin)
        onFail()
      },
    )
  }
  window.addEventListener('message', listener)
  for (const h of OLD_HOSTS) opener.postMessage({ type: 'chessc-move-ready' } satisfies MoveMessage, `https://${h}`)
  return () => window.removeEventListener('message', listener)
}

/** The old address's side: opens the new address and hands everything over. */
export function sendMove(onDone: (games: number) => void, onFail: () => void): void {
  const target = window.open(`${NEW_ORIGIN}${MOVE_PATH}`, '_blank')
  if (!target) {
    onFail()
    return
  }
  const timer = setTimeout(() => {
    window.removeEventListener('message', listener)
    onFail()
  }, 30000)
  const listener = (event: MessageEvent) => {
    if (event.origin !== NEW_ORIGIN || event.source !== target) return
    const msg = event.data as MoveMessage
    if (msg?.type === 'chessc-move-ready') {
      exportProgress().then(
        (payload) => target.postMessage({ type: 'chessc-move-data', payload } satisfies MoveMessage, NEW_ORIGIN),
        () => target.postMessage({ type: 'chessc-move-failed' } satisfies MoveMessage, NEW_ORIGIN),
      )
    } else if (msg?.type === 'chessc-move-done') {
      clearTimeout(timer)
      window.removeEventListener('message', listener)
      markMoved()
      onDone(msg.games)
    } else if (msg?.type === 'chessc-move-failed') {
      clearTimeout(timer)
      window.removeEventListener('message', listener)
      onFail()
    }
  }
  window.addEventListener('message', listener)
}
