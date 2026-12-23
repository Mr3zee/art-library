export type DateOrder = 'DAY_FIRST' | 'MONTH_FIRST'

/** The order of the day and the month in a date such as `3/4/2015`. A language with the year first has the month before the day. */
export function dateOrderOf(language: string): DateOrder {
  const first = new Intl.DateTimeFormat(language).formatToParts().find(({ type }) => type === 'day' || type === 'month')
  return first?.type === 'day' ? 'DAY_FIRST' : 'MONTH_FIRST'
}

/** The day of the user, not the day in UTC: `2026-12-24`. */
export function localDay(now: Date): string {
  const pad = (value: number, length: number) => String(value).padStart(length, '0')
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`
}
