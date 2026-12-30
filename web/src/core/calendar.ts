// Calendar-day arithmetic standing in for Swift's `Calendar` (startOfDay, isDate(_:inSameDayAs:),
// day differences). `calendarFor()` = the user's local calendar (Calendar.current);
// `calendarFor('UTC')` or any IANA zone for a fixed one (tests, Swift's injected calendars).

export interface DayCalendar {
  readonly timeZone: string | undefined
  /** The instant the day containing `date` starts. */
  startOfDay(date: Date): Date
  isSameDay(a: Date, b: Date): boolean
  /** Whole calendar days from the day of `a` to the day of `b` (negative when b is earlier). */
  days(a: Date, b: Date): number
  /** [year, month 1-12, day 1-31] of `date` in this calendar. */
  ymd(date: Date): [number, number, number]
  /** The start of the given calendar day. */
  date(year: number, month: number, day: number, hour?: number): Date
  /** Adds whole calendar days. */
  addingDays(date: Date, n: number): Date
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function partsIn(timeZone: string, date: Date): [number, number, number, number, number, number] {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    })
    formatters.set(timeZone, f)
  }
  const get = (type: string) => Number(f!.formatToParts(date).find((p) => p.type === type)?.value ?? 0)
  return [get('year'), get('month'), get('day'), get('hour'), get('minute'), get('second')]
}

/** Offset (ms) of `timeZone` from UTC at `date`. */
function offsetAt(timeZone: string, date: Date): number {
  const [y, mo, d, h, mi, s] = partsIn(timeZone, date)
  const asUTC = Date.UTC(y, mo - 1, d, h, mi, s)
  return asUTC - (date.getTime() - date.getMilliseconds())
}

export function calendarFor(timeZone?: string): DayCalendar {
  const ymd = (date: Date): [number, number, number] => {
    if (timeZone === undefined) return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    const [y, m, d] = partsIn(timeZone, date)
    return [y, m, d]
  }
  const make = (year: number, month: number, day: number, hour = 0): Date => {
    if (timeZone === undefined) return new Date(year, month - 1, day, hour)
    const guess = Date.UTC(year, month - 1, day, hour)
    let t = guess - offsetAt(timeZone, new Date(guess))
    // Second pass settles DST edges.
    t = guess - offsetAt(timeZone, new Date(t))
    return new Date(t)
  }
  const dayNumber = (date: Date) => {
    const [y, m, d] = ymd(date)
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
  }
  const cal: DayCalendar = {
    timeZone,
    ymd,
    date: make,
    startOfDay(date) {
      const [y, m, d] = ymd(date)
      return make(y, m, d)
    },
    isSameDay(a, b) {
      return dayNumber(a) === dayNumber(b)
    },
    days(a, b) {
      return dayNumber(b) - dayNumber(a)
    },
    addingDays(date, n) {
      const [y, m, d] = ymd(date)
      const shifted = new Date(Date.UTC(y, m - 1, d + n))
      const base = make(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
      // keep the time of day
      return new Date(base.getTime() + (date.getTime() - cal.startOfDay(date).getTime()))
    },
  }
  return cal
}

/** Swift `Calendar.current`. */
export const currentCalendar = (): DayCalendar => calendarFor(undefined)
