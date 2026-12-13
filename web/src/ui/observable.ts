// Swift's @Observable for the screen models: a model calls `changed()` after every state change
// and a component re-renders through `useObserved(model)`.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { onLanguageChange, getLanguage } from '../i18n'

export class Observable {
  private version = 0
  private listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getVersion = (): number => this.version

  protected changed(): void {
    this.version += 1
    for (const l of this.listeners) l()
  }
}

/** Re-renders the caller whenever `model` changes; returns the model's version. */
export function useObserved(model: { subscribe: (l: () => void) => () => void; getVersion: () => number }): number {
  return useSyncExternalStore(model.subscribe, model.getVersion)
}

/** Re-renders when a plain `subscribe(listener)` source fires (GameSession, LineGrader). */
export function useSubscription(source: { subscribe: (l: () => void) => () => void } | undefined): void {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!source) return
    return source.subscribe(() => bump((n) => n + 1))
  }, [source])
}

/** The current language; re-renders on a change so every `t()` call is redone. */
export function useLanguage(): string {
  const [lang, setLang] = useState(getLanguage())
  useEffect(() => onLanguageChange((l) => setLang(l)), [])
  return lang
}

/** `matchMedia` as state. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatches(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return matches
}

/** Phone layout below 900 px, desktop from there (spec → Layout). */
export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 900px)')
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
