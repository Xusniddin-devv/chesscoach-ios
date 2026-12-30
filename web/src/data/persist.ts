// Asks the browser to keep this site's storage (games, progress, the coach's setup) instead of
// clearing it when the disk runs low. Chromium decides by itself, without a prompt; Firefox asks
// the player, so it is only asked right after onboarding (never on a plain app open). Safari's
// 7-day cap on sites not visited isn't lifted by this; the account's copy (profileSync) covers that.

/** Already persistent, or granted now. False when the browser can't or won't. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = globalThis.navigator?.storage
    if (!storage?.persist) return false
    if (await storage.persisted?.()) return true
    return await storage.persist()
  } catch {
    return false
  }
}

/** On app open: only where asking shows no prompt (not Firefox). */
export function persistOnOpen(userAgent: string = globalThis.navigator?.userAgent ?? ''): Promise<boolean> {
  if (/Firefox\//.test(userAgent)) return Promise.resolve(false)
  return requestPersistentStorage()
}
