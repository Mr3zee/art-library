/** The day of the user, not the day in UTC: `2026-12-24`. */
export function localDay(now: Date): string {
  const pad = (value: number, length: number) => String(value).padStart(length, '0')
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`
}
