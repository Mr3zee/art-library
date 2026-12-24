import { english, type Messages } from './english.gen.ts'
import { Formats, isRegion, regionOf } from './Formats.ts'
import { formatPattern, type Pattern, type Values } from './pattern.ts'

export type MessageName = keyof Messages
/** The names of the messages without parameters. */
export type PlainName = { [Name in MessageName]: Messages[Name] extends null ? Name : never }[MessageName]

const LANGUAGE = 'en-US'

let patterns: Readonly<Record<MessageName, Pattern>> = english
let current = new Formats(LANGUAGE, regionOf(typeof navigator === 'undefined' ? LANGUAGE : navigator.language))

/** The text of a message of `shared/messages`. Call it while a component renders or an object paints, and not in each frame. */
export function t<Name extends MessageName>(name: Name, ...[values]: Messages[Name] extends null ? [] : [values: Messages[Name]]): string {
  return formatPattern(patterns[name], values ?? {}, current)
}

/** A message that a view model of `shared/client` returns. */
export interface ClientMessage {
  id: string
  args: unknown
}

/** The text of a message from a view model. */
export function say(message: ClientMessage): string
export function say(message: ClientMessage | null | undefined): string | null
export function say(message: ClientMessage | null | undefined): string | null {
  if (!message) return null
  const values = message.args as Values
  // A text that isn't in the catalog yet has no name (D-I18N-1).
  if (message.id === '') return String(values['text'])
  return formatPattern(patterns[message.id as MessageName], values, current)
}

/** The forms of the current region. */
export const formats = (): Formats => current

/** Replaces the texts, for the test language. */
export function setPatterns(next: Readonly<Record<MessageName, Pattern>>) {
  patterns = next
}

/**
 * Chooses the region for the dates and the numbers. The caller renders and paints again.
 *
 * @param region two letters, for example `DE`. `null` or an unknown region is the region of the browser.
 */
export function setRegion(region: string | null) {
  current = new Formats(LANGUAGE, region !== null && isRegion(region) ? region : regionOf(navigator.language))
}

/** `2015-03-14` becomes `March 14, 2015` or `14 March 2015`, `2015-03` becomes `March 2015`, and `2015` stays. */
export function writeDate(date: string, width: 'long' | 'short' = 'long'): string {
  const [year = '', monthNumber, dayNumber] = date.split('-')
  if (!monthNumber) return year
  const month = current.month(Number(monthNumber), width)
  if (!dayNumber) return t('date.month', { month, year })
  return t(`date.full.${current.dateForm}`, { day: String(Number(dayNumber)), month, year })
}

/** `2026-12-31` becomes `December 31` or `31 December`. */
export function writeDay(date: string): string {
  const [, month, day] = date.split('-').map(Number)
  const parts = { day: String(day), month: current.month(month ?? 1) }
  return current.dateForm === 'day-first' ? t('date.day.day-first', parts) : t('date.day.month-first', parts)
}
