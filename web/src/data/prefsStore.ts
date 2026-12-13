// In-memory mirror of the preferences in Dexie (`db.prefs`), so views read them synchronously
// and re-render the moment Settings changes one (iOS `@AppStorage`). `loadPrefs()` once before
// rendering; `usePref(key)` in components; `writePref(key, value)` to change one.
import { useSyncExternalStore } from 'react'
import { PREF_DEFAULTS, db, getPref, setPref, type Prefs } from './db'

let cache: Prefs = { ...PREF_DEFAULTS }
const listeners = new Set<() => void>()

/** Loads every stored preference into the cache. Missing keys keep their defaults. */
export async function loadPrefs(): Promise<void> {
  try {
    const rows = await db.prefs.toArray()
    const next = { ...PREF_DEFAULTS } as Record<string, unknown>
    for (const row of rows) next[row.key] = row.value
    cache = next as unknown as Prefs
  } catch {
    // IndexedDB unavailable (private mode on some browsers): defaults
  }
  listeners.forEach((l) => l())
}

export function readPref<K extends keyof Prefs>(key: K): Prefs[K] {
  return cache[key]
}

/** Updates the cache now and stores the value. */
export async function writePref<K extends keyof Prefs>(key: K, value: Prefs[K]): Promise<void> {
  cache = { ...cache, [key]: value }
  listeners.forEach((l) => l())
  try {
    await setPref(key, value)
  } catch {
    // storage blocked: the choice lasts for this visit
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePref<K extends keyof Prefs>(key: K): Prefs[K] {
  return useSyncExternalStore(subscribe, () => cache[key])
}

export { getPref }
