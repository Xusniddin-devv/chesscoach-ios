// Installing the PWA: Chrome's `beforeinstallprompt` (Android, desktop Chrome / Edge) is kept and
// replayed from Settings › About or the Home card. iPhone and iPad get the App Store link instead
// (the native app), never Safari's Add to Home Screen steps.
import { useSyncExternalStore } from 'react'

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISSED_KEY = 'chessc.installCard.dismissed'

let deferred: InstallPromptEvent | undefined
let installed = false
let version = 0
const listeners = new Set<() => void>()
const bump = () => {
  version += 1
  listeners.forEach((l) => l())
}

/** Call once, as early as possible: Chrome fires the event soon after load. */
export function listenForInstallPrompt(): void {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    bump()
  })
  window.addEventListener('appinstalled', () => {
    deferred = undefined
    installed = true
    bump()
  })
}

/** iPhone, iPod or iPad (iPadOS reports a Mac with touch). */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

export type InstallOffer = 'prompt' | 'appStore' | 'none'

function offer(): InstallOffer {
  if (installed || isStandalone()) return 'none'
  if (isAppleMobile()) return 'appStore'
  return deferred ? 'prompt' : 'none'
}

export async function promptInstall(): Promise<boolean> {
  const e = deferred
  if (!e) return false
  deferred = undefined
  bump()
  await e.prompt()
  const { outcome } = await e.userChoice
  if (outcome === 'accepted') installed = true
  bump()
  return outcome === 'accepted'
}

export function useInstallOffer(): InstallOffer {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version,
  )
  return offer()
}

export function installCardDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissInstallCard(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // storage blocked: hidden for this visit
  }
  bump()
}
