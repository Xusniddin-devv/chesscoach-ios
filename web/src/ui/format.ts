// Number formatting in the current language (iOS `.formatted(...)`): "98,4" in ru/es/uz.
import { getLanguage } from '../i18n'

const cache = new Map<string, Intl.NumberFormat>()

function formatter(digits: number): Intl.NumberFormat {
  const key = `${getLanguage()}|${digits}`
  let f = cache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(getLanguage(), { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
    cache.set(key, f)
  }
  return f
}

/** One decimal: accuracy ("98.4"). */
export function oneDecimal(x: number): string {
  return formatter(1).format(x)
}

/** A whole number without grouping (Elo "1300"). */
export function integer(x: number): string {
  return formatter(0).format(x)
}

export function percent(fraction: number): string {
  return new Intl.NumberFormat(getLanguage(), { style: 'percent', maximumFractionDigits: 0 }).format(fraction)
}

/** iOS `.relative(presentation: .named)`: "tomorrow", "in 3 days", "in 10 minutes", "yesterday". */
export function relativeDate(date: Date, now: Date = new Date()): string {
  const f = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' })
  const seconds = (date.getTime() - now.getTime()) / 1000
  const abs = Math.abs(seconds)
  if (abs < 60) return f.format(Math.round(seconds), 'second')
  if (abs < 3600) return f.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return f.format(Math.round(seconds / 3600), 'hour')
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(date) - start(now)) / 86_400_000)
  if (Math.abs(days) < 7) return f.format(days, 'day')
  if (Math.abs(days) < 30) return f.format(Math.round(days / 7), 'week')
  if (Math.abs(days) < 365) return f.format(Math.round(days / 30), 'month')
  return f.format(Math.round(days / 365), 'year')
}
