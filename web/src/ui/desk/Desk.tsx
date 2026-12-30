// The desktop page system (≥ 900 px): a content area beside the sidebar with a main column and a
// right rail of cards (chess.com / Duolingo web). The rail sits beside the main column when the
// content area is wide enough (container query) and drops below it otherwise. Cards are filled
// surfaces, no borders. Phones never render these: each screen keeps its phone layout as it was.
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import s from './Desk.module.css'

export function DeskPage({
  title,
  trailing,
  header,
  rail,
  children,
  testId,
}: {
  /** A large page title, left-aligned. */
  title?: string
  /** Beside the title (e.g. the settings gear). */
  trailing?: ReactNode
  /** A custom header row instead of the title. */
  header?: ReactNode
  rail?: ReactNode
  children: ReactNode
  testId?: string
}) {
  return (
    <div className={s.page} data-testid={testId}>
      <div className={s.inner}>
        {(title || header) && (
          <header className={s.header}>
            {header ?? <h1 className={s.title}>{title}</h1>}
            {trailing}
          </header>
        )}
        <div className={`${s.grid} ${rail ? s.withRail : ''}`}>
          <div className={s.main}>{children}</div>
          {rail && (
            <aside className={s.rail} data-testid="desk-rail">
              {rail}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}

/** A filled surface card with an optional title row. */
export function DeskCard({
  title,
  trailing,
  children,
  className,
  testId,
}: {
  title?: ReactNode
  trailing?: ReactNode
  children: ReactNode
  className?: string
  testId?: string
}) {
  return (
    <section className={`${s.card} ${className ?? ''}`} data-testid={testId}>
      {(title || trailing) && (
        <div className={s.cardHead}>
          {title && <h2 className={s.cardTitle}>{title}</h2>}
          {trailing && <span className={s.cardTrailing}>{trailing}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

/** A section title in the main column (outside cards). */
export function DeskSectionTitle({ text, trailing }: { text: string; trailing?: ReactNode }) {
  return (
    <div className={s.sectionHead}>
      <h2 className={s.sectionTitle}>{text}</h2>
      {trailing && <span className={s.cardTrailing}>{trailing}</span>}
    </div>
  )
}

/** The width of an element, kept current. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(Math.floor(el.getBoundingClientRect().width))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

/** Columns and tile size for a grid of square tiles `min`..`max` px wide in `width`. */
export function tileGrid(width: number, gap: number, min: number, columns?: number): { columns: number; size: number } {
  const n = columns ?? Math.max(1, Math.floor((width + gap) / (min + gap)))
  return { columns: n, size: Math.max(0, Math.floor((width - gap * (n - 1)) / n)) }
}
