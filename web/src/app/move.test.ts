import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test } from 'vitest'
import { ChessDB } from '../data/db'
import { exportProgress, hasProgress, importProgress, isOldHost, isPayload, newAddress, type MovePayload } from './move'

class MemoryStorage {
  private data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.data.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.data.set(k, v)
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
  clear() {
    this.data.clear()
  }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true })

const row = (id: string, day: number, tag: string) => ({ id, date: new Date(day), botId: 'b', source: '', revision: 1, snapshot: { tag } })

let n = 0
const fresh = () => new ChessDB(`move-${++n}`)

beforeEach(() => localStorage.clear())

describe('addresses', () => {
  test('only the old host sends', () => {
    expect(isOldHost('chessc.kalandarov.uz')).toBe(true)
    expect(isOldHost('chessc.uz')).toBe(false)
  })
  test('keeps the page, query and hash; /move lands on home', () => {
    expect(newAddress({ pathname: '/challenge', search: '?a=1', hash: '#x' })).toBe('https://chessc.uz/challenge?a=1#x')
    expect(newAddress({ pathname: '/move', search: '', hash: '' })).toBe('https://chessc.uz/')
  })
})

describe('payload', () => {
  test('rejects anything that is not a move payload', () => {
    expect(isPayload(null)).toBe(false)
    expect(isPayload({ v: 2, tables: {}, local: {} })).toBe(false)
    expect(isPayload({ v: 1, tables: { proCache: [] }, local: {} })).toBe(false)
    expect(isPayload({ v: 1, tables: { games: 'x' }, local: {} })).toBe(false)
    expect(isPayload({ v: 1, tables: { games: [] }, local: {} })).toBe(true)
  })
})

describe('export and import', () => {
  test('an empty device has nothing to move', async () => {
    expect(await hasProgress(fresh())).toBe(false)
  })

  test('moves games and settings; old rows win, new-only rows and settings stay', async () => {
    const old = fresh()
    await old.games.bulkPut([
      row('g1', 1, 'old-1'),
      row('g2', 2, 'old-2'),
    ])
    await old.prefs.put({ key: 'theme', value: 'walnut' } as never)
    await old.proCache.put({ key: 'top', body: '{}', fetched: 1 })
    localStorage.setItem('chessc.account', '{"userId":"acct_1"}')
    localStorage.setItem('chessc.language', 'uz')
    localStorage.setItem('other.key', 'skip')
    expect(await hasProgress(old)).toBe(true)
    const payload: MovePayload = await exportProgress(old)
    expect(payload.tables.games).toHaveLength(2)
    expect('proCache' in payload.tables).toBe(false)
    expect(payload.local).toEqual({ 'chessc.account': '{"userId":"acct_1"}', 'chessc.language': 'uz' })

    localStorage.clear()
    localStorage.setItem('chessc.language', 'ru')
    const next = fresh()
    await next.games.bulkPut([
      row('g1', 1, 'new-1'),
      row('g3', 3, 'new-3'),
    ])
    expect(await importProgress(payload, next)).toBe(2)
    const games = await next.games.orderBy('id').toArray()
    expect(games.map((g) => [g.id, (g.snapshot as { tag: string }).tag])).toEqual([
      ['g1', 'old-1'],
      ['g2', 'old-2'],
      ['g3', 'new-3'],
    ])
    expect(await next.prefs.get('theme')).toBeTruthy()
    expect(localStorage.getItem('chessc.account')).toBe('{"userId":"acct_1"}')
    expect(localStorage.getItem('chessc.language')).toBe('ru')
  })
})
