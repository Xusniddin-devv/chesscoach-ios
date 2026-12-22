// The rating over time on You: one accent line in plain SVG, the current rating and the change in
// the range above it, 1M / 3M / All. Hover (or touch) shows the day's rating on a crosshair.
// Under two points: one line saying when it appears.
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { pointsInRange, type RatingPoint, type RatingRange } from '../../data/ratingHistory'
import { getLanguage, t } from '../../i18n'
import { Segmented } from '../../ui/components'
import { useWidth } from '../../ui/desk/Desk'
import s from './RatingChart.module.css'

const HEIGHT = 156
const PAD = { top: 12, right: 44, bottom: 22, left: 4 }

/** Even y gridlines that cover `min`…`max`: the finest step (10, 25, 50, 100 …) with at most five lines. */
export function yTicks(min: number, max: number): number[] {
  const hi = Math.max(max, min + 20)
  for (const step of [10, 25, 50, 100, 200, 250, 500, 1000]) {
    const low = Math.floor(min / step) * step
    const top = Math.max(Math.ceil(hi / step) * step, low + 2 * step)
    if ((top - low) / step + 1 <= 5) return Array.from({ length: (top - low) / step + 1 }, (_, i) => low + i * step)
  }
  const low = Math.floor(min / 1000) * 1000
  return [low, low + 1000, low + 2000]
}

export function RatingChart({ points, compact = false }: { points: readonly RatingPoint[]; compact?: boolean }) {
  const [range, setRange] = useState<RatingRange>('3M')
  const shown = useMemo(() => pointsInRange(points, range), [points, range])
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number>()

  if (points.length < 2) {
    return (
      <div className={s.chart} data-testid="rating-chart">
        <p className={s.empty} data-testid="rating-chart-empty">
          {t('Your rating line starts after two days of games.')}
        </p>
      </div>
    )
  }

  const last = shown.at(-1) ?? points[points.length - 1]
  const first = shown[0] ?? last
  const change = last.rating - first.rating
  const ratings = shown.map((p) => p.rating)
  const ticks = yTicks(Math.min(...ratings), Math.max(...ratings))
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  const t0 = first.date.getTime()
  const t1 = Math.max(last.date.getTime(), t0 + 86_400_000)
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const x = (p: RatingPoint) => PAD.left + ((p.date.getTime() - t0) / (t1 - t0)) * plotW
  const y = (r: number) => PAD.top + (1 - (r - lo) / (hi - lo)) * plotH
  const path = shown.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p).toFixed(1)},${y(p.rating).toFixed(1)}`).join(' ')
  const day = new Intl.DateTimeFormat(getLanguage(), { day: 'numeric', month: 'short' })
  const active = hover !== undefined ? shown[hover] : undefined

  const pick = (e: ReactPointerEvent<SVGSVGElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left
    const px = e.clientX - left
    let best = 0
    for (let i = 1; i < shown.length; i++) if (Math.abs(x(shown[i]) - px) < Math.abs(x(shown[best]) - px)) best = i
    setHover(best)
  }

  return (
    <div className={`${s.chart} ${compact ? s.compact : ''}`} data-testid="rating-chart">
      <div className={s.head}>
        <span className={s.value}>{active?.rating ?? last.rating}</span>
        {active ? (
          <span className={s.change}>{day.format(active.date)}</span>
        ) : (
          change !== 0 && (
            <span className={s.change} style={{ color: change > 0 ? 'var(--color-accent)' : undefined }}>
              {change > 0 ? `+${change}` : `−${Math.abs(change)}`}
            </span>
          )
        )}
        <span className={s.flex} />
        <div className={s.ranges}>
          <Segmented
            value={range}
            label={t('Range')}
            onChange={(v) => {
              setHover(undefined)
              setRange(v)
            }}
            options={[
              { value: '1M', title: t('1M') },
              { value: '3M', title: t('3M') },
              { value: 'All', title: t('All') },
            ]}
          />
        </div>
      </div>
      <div ref={ref} className={s.plot}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={t('Rating from %lld to %lld', first.rating, last.rating)}
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setHover(undefined)}
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className={s.grid} />
                <text x={width} y={y(v) + 4} className={s.tick} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            <text x={PAD.left} y={HEIGHT - 4} className={s.tick}>
              {day.format(first.date)}
            </text>
            <text x={width - PAD.right} y={HEIGHT - 4} className={s.tick} textAnchor="end">
              {day.format(last.date)}
            </text>
            <path d={path} className={s.line} />
            {active && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} className={s.cross} />}
            <circle cx={x(active ?? last)} cy={y((active ?? last).rating)} r={5} className={s.dot} />
          </svg>
        )}
      </div>
    </div>
  )
}
