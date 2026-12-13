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
