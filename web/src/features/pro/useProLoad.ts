// Loading Pro games data on a screen: the copy kept on this device first (instant, offline), then
// the network; live data refreshes on an interval while the page is visible. A failure keeps
// what's shown and says so (`failed`); never throws.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProAnswer } from '../../pro/api'

export interface ProLoad<T> {
  data: T | undefined
  /** When the shown copy came from the network. */
  fetched: number | undefined
  /** The shown copy is old: the network failed. */
  stale: boolean
  /** Nothing to show: offline with nothing kept, or Lichess unreachable. */
  failed: boolean
  loading: boolean
  reload: () => void
}

export function useProLoad<T>(
  load: (() => Promise<ProAnswer<T>>) | undefined,
  deps: readonly unknown[],
  o: { kept?: () => Promise<ProAnswer<T> | undefined>; refreshMs?: number } = {},
): ProLoad<T> {
  const [state, setState] = useState<{ data?: T; fetched?: number; stale: boolean; failed: boolean; loading: boolean }>({ stale: false, failed: false, loading: true })
  const [tick, setTick] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load
  const keptRef = useRef(o.kept)
  keptRef.current = o.kept

  useEffect(() => {
    let live = true
    setState({ stale: false, failed: false, loading: true })
    void (async () => {
      const kept = await keptRef.current?.().catch(() => undefined)
      if (live && kept) setState((s) => (s.data !== undefined ? s : { data: kept.data, fetched: kept.fetched, stale: true, failed: false, loading: s.loading }))
    })()
    return () => {
      live = false
    }
  }, deps)

  useEffect(() => {
    let live = true
    const run = loadRef.current
    if (!run) {
      setState((s) => ({ ...s, loading: false }))
      return
    }
    run().then(
      (a) => live && setState({ data: a.data, fetched: a.fetched, stale: a.stale, failed: false, loading: false }),
      () => live && setState((s) => ({ ...s, stale: s.data !== undefined, failed: s.data === undefined, loading: false })),
    )
    return () => {
      live = false
    }
  }, [...deps, tick])

  useEffect(() => {
    if (!o.refreshMs) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1)
    }, o.refreshMs)
    return () => clearInterval(id)
  }, [o.refreshMs])

  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { data: state.data, fetched: state.fetched, stale: state.stale, failed: state.failed, loading: state.loading, reload }
}
