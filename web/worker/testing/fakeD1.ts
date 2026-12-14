// A stand-in for the D1 binding in tests: Node's built-in SQLite with the real migrations, so the
// worker's SQL runs as written (D1 is SQLite too).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const MIGRATIONS = join(import.meta.dirname, '../../migrations')

export interface FakeD1 {
  sqlite: DatabaseSync
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>
      first<T>(): Promise<T | null>
      all<T>(): Promise<{ results: T[] }>
    }
  }
}

type Bindable = null | number | bigint | string

export function fakeD1(): FakeD1 {
  const sqlite = new DatabaseSync(':memory:')
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))
  }
  return {
    sqlite,
    prepare(sql) {
      return {
        bind(...values) {
          const args = values as Bindable[]
          const plain = <T>(row: unknown) => (row ? ({ ...(row as object) } as T) : null)
          return {
            run: async () => sqlite.prepare(sql).run(...args),
            first: async <T>() => plain<T>(sqlite.prepare(sql).get(...args)),
            all: async <T>() => ({ results: sqlite.prepare(sql).all(...args).map((r) => plain<T>(r) as T) }),
          }
        },
      }
    },
  }
}
