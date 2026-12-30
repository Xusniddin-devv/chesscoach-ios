// The wide board screens' left column card (desktop >= 1280): what this board is about, in the
// style of the bot ladder. Art, a name with its rating, one line about it, a quiet meta line and
// a few facts. The player bars around the board already name both sides; this card never repeats them.
import type { ReactNode } from 'react'
import { AvatarImage, Icon } from '../../ui/components'
import s from './InfoCard.module.css'

export interface InfoRow {
  label: string
  value: ReactNode
}

export function InfoCard({
  art,
  label,
  title,
  rating,
  blurb,
  meta,
  progress,
  rows,
  group,
  testId = 'info-card',
}: {
  /** Avatar image URL, or an icon name drawn on a tile. */
  art?: { src: string } | { icon: string; accent?: boolean }
  /** A small line above the title (the session or unit). */
  label?: string
  title: string
  rating?: string
  blurb?: string
  meta?: string
  /** done / total, drawn as a thin bar with the count. */
  progress?: { done: number; total: number }
  rows?: InfoRow[]
  /** Facts under a small title, after `rows`. */
  group?: { title: string; rows: InfoRow[] }
  testId?: string
}) {
  return (
    <section className={s.card} data-testid={testId}>
      {art && ('src' in art ? <AvatarImage src={art.src} size={112} className={s.avatar} /> : (
        <span className={`${s.tile} ${art.accent ? s.tileAccent : ''}`} aria-hidden>
          <Icon name={art.icon} size={34} />
        </span>
      ))}
      <div className={s.text}>
        {label && <span className={s.label}>{label}</span>}
        <span className={s.titleRow}>
          <span className={s.title}>{title}</span>
          {rating && <span className={s.rating}>{rating}</span>}
        </span>
        {blurb && <p className={s.blurb}>{blurb}</p>}
        {meta && <span className={s.meta}>{meta}</span>}
      </div>
      {progress && progress.total > 0 && (
        <div className={s.progress}>
          <span className={s.bar}>
            <span style={{ width: `${(Math.min(progress.done, progress.total) / progress.total) * 100}%` }} />
          </span>
          <span className={s.count}>
            {progress.done}/{progress.total}
          </span>
        </div>
      )}
      {rows && rows.length > 0 && (
        <dl className={s.rows}>
          {rows.map((r) => (
            <div key={r.label} className={s.row}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {group && group.rows.length > 0 && (
        <div className={s.group}>
          <span className={s.label}>{group.title}</span>
          <dl className={s.rows}>
            {group.rows.map((r) => (
              <div key={r.label} className={s.row}>
                <dt>{r.label}</dt>
                <dd className={s.mono}>{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  )
}
