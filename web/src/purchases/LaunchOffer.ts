// Port of App/Features/Paywall/LaunchOffer.swift for the web's one plan: Coach Pro Lifetime at its
// launch price ($6.79 until 2027-02-01, then $29.99; the Paddle price is set by hand on that day).
//
// RevenueCat only reports today's price, so the crossed-out regular price comes from this table.
// Paddle sells in USD; a currency or amount that isn't in the table (price changed, a localized
// Paddle price, after the launch) shows no crossed-out price and no deadline, so a stale table
// never shows a wrong discount.

/** 2027-02-01 00:00 in California (08:00 UTC), the same moment as the App Store's change. */
export const LAUNCH_ENDS = Date.UTC(2027, 1, 1, 8, 0, 0)

/** Currency → [launch price, regular price] in micro-units (6.79 → 6_790_000). */
const TABLE: Record<string, readonly (readonly [number, number])[]> = {
  USD: [[6_790_000, 29_990_000]],
}

export function isLaunchRunning(now: number = Date.now()): boolean {
  return now < LAUNCH_ENDS
}

/** The regular lifetime price (micros) while `amountMicros` is the launch price, else undefined. */
export function regularLifetimeMicros(amountMicros: number, currency: string, now: number = Date.now()): number | undefined {
  if (!isLaunchRunning(now)) return undefined
  const pair = TABLE[currency.toUpperCase()]?.find(([launch]) => launch === amountMicros)
  return pair?.[1]
}

/** Whole percent saved, rounded down (6.79 of 29.99: 77). */
export function percentOff(amountMicros: number, regularMicros: number): number | undefined {
  if (regularMicros <= 0 || amountMicros <= 0 || amountMicros >= regularMicros) return undefined
  return Math.floor(((regularMicros - amountMicros) / regularMicros) * 100)
}

/** "$29.99" in the reader's language. */
export function formatMicros(micros: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(micros / 1_000_000)
  } catch {
    return `${(micros / 1_000_000).toFixed(2)} ${currency}`
  }
}

/** "Feb 1" in the reader's language: the day the launch price ends (California's date). */
export function launchEndLabel(locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' }).format(new Date(LAUNCH_ENDS))
}
