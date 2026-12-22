// Stand-in for iOS sensory feedback (App/Services/Haptics.swift): short vibrations where the
// browser has `navigator.vibrate` (Android Chrome). iOS Safari has none; then nothing happens.
// Honours `pref.haptics`.
import { readPref } from '../data/prefsStore'

export type Haptic = 'light' | 'medium' | 'warning' | 'success' | 'error' | 'tick'

const PATTERNS: Record<Haptic, number | number[]> = {
  tick: 5,
  light: 10,
  medium: 18,
  warning: [20, 60, 20],
  success: [12, 50, 24],
  error: [30, 40, 30, 40, 30],
}

export function vibrate(kind: Haptic): void {
  if (!readPref('pref.haptics')) return
  const nav = globalThis.navigator as Navigator | undefined
  if (!nav || typeof nav.vibrate !== 'function') return
  try {
    nav.vibrate(PATTERNS[kind])
  } catch {
    // not allowed before a user gesture
  }
}
