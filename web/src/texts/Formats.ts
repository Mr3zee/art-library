/** The order of the parts of a date. */
export type DateForm = 'day-first' | 'month-first' | 'year-first'
/** The order of the day and the month in a typed date such as `3/4/2015` (P-064). A region with the year first has the month before the day. */
export type DateOrder = 'DAY_FIRST' | 'MONTH_FIRST'

/** The digits are always 0 to 9, as on the stamp of the ratings. */
const DIGITS = { numberingSystem: 'latn' } as const
/** Some regions have another calendar, for example Thailand. The library writes the years of this one. */
const CALENDAR = { ...DIGITS, calendar: 'gregory' } as const

/** The region of a language tag: `US` for `en-US`, and the usual region `DE` for `de`. */
export function regionOf(tag: string): string {
  try {
    return new Intl.Locale(tag).maximize().region ?? 'US'
  } catch {
    return 'US'
  }
}

/** A region with two letters or three digits that the browser knows. */
export function isRegion(text: string): boolean {
  if (!/^(?:[A-Z]{2}|\d{3})$/.test(text)) return false
  try {
    return new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(text) !== undefined
  } catch {
    return false
  }
}

/**
 * All forms that depend on the language or on the region. No other code calls `Intl`, `toLocaleString`, or `localeCompare`.
 *
 * The words come from the language of the app, and the order of a date and the marks of a number come from the usual locale of the
 * region: `de` for Germany and `en-GB` for Great Britain. A tag with both, for example `en-RU`, gives another result in each browser, so nothing here makes one.
 */
export class Formats {
  readonly language: string
  readonly region: string
  /** The usual locale of the region. */
  readonly locale: string
  private readonly numbers: Intl.NumberFormat
  private readonly shortDates: Intl.DateTimeFormat
  private readonly times: Intl.DateTimeFormat
  private readonly plurals: Intl.PluralRules
  private readonly lists: Intl.ListFormat
  private readonly collator: Intl.Collator
  private readonly months: Record<'long' | 'short', Intl.DateTimeFormat>

  constructor(language: string, region: string) {
    this.language = language
    this.region = region
    // `en-Latn-GB` has the forms of the USA in some engines, so the tag has a script only when the region needs it.
    this.locale = new Intl.Locale(`und-${region}`).maximize().minimize().baseName
    this.numbers = new Intl.NumberFormat([this.locale, language], { ...DIGITS, maximumFractionDigits: 2 })
    this.shortDates = new Intl.DateTimeFormat([this.locale, language], { ...CALENDAR, year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' })
    this.times = new Intl.DateTimeFormat([this.locale, language], { ...DIGITS, hour: 'numeric', minute: '2-digit' })
    this.plurals = new Intl.PluralRules(language)
    this.lists = new Intl.ListFormat(language, { type: 'conjunction' })
    // Small and capital letters are equal, and accents too. "Book 9" is before "Book 10".
    this.collator = new Intl.Collator(language, { sensitivity: 'base', numeric: true })
    const month = (month: 'long' | 'short') => new Intl.DateTimeFormat(language, { ...CALENDAR, month, timeZone: 'UTC' })
    this.months = { long: month('long'), short: month('short') }
  }

  get dateForm(): DateForm {
    const first = this.shortDates.formatToParts(0).find(({ type }) => type === 'day' || type === 'month' || type === 'year')
    return first?.type === 'day' ? 'day-first' : first?.type === 'year' ? 'year-first' : 'month-first'
  }

  /** For `parseTypedDate` of `shared/domain`, which reads the typed dates. */
  get dateOrder(): DateOrder {
    return this.dateForm === 'day-first' ? 'DAY_FIRST' : 'MONTH_FIRST'
  }

  /** `12/24/2026` or `24.12.2026`. @param date `2026-12-24` */
  shortDate(date: string): string {
    return this.shortDates.format(Date.parse(`${date}T00:00:00Z`))
  }

  /** `15:40` or `3:40 PM`, in the time zone of the reader. */
  time(millis: number): string {
    return this.times.format(millis)
  }

  /** The name of a month in the language of the app. @param month from 1 to 12 */
  month(month: number, width: 'long' | 'short' = 'long'): string {
    return this.months[width].format(Date.UTC(2000, month - 1, 1))
  }

  /** `2,000` and `8.75`, or `2.000` and `8,75`. An ISBN, a year, or a port isn't a number. */
  readonly number = (value: number): string => this.numbers.format(value)

  readonly plural = (value: number): string => this.plurals.select(value)

  /** `Ann, Ben, and Cem`. */
  list(texts: readonly string[]): string {
    return this.lists.format(texts)
  }

  /** The alphabet of the language and not of the region: in Swedish, `Å` is after `Z`. */
  readonly compare = (one: string, other: string): number => this.collator.compare(one, other)
}

let segmenter: Intl.Segmenter | null = null

/** The letters as the reader sees them. An emoji of several characters is one letter. */
export function graphemes(text: string): string[] {
  segmenter ??= new Intl.Segmenter()
  return Array.from(segmenter.segment(text), ({ segment }) => segment)
}

const GREEK = /\p{Script=Greek}/u
/** A letter with an accent and then ι or υ: two sounds. */
const TWO_SOUNDS = /([άέόύ]ι|[άέήό]υ)(?!\u0308)/gu
const DIAERESIS = '\u0308'

/**
 * Writes a title in capitals. Greek capitals have no accents, and two dots show that two letters are two sounds: "Μάιος" is "ΜΑΪΟΣ".
 * `toLocaleUpperCase('el')` doesn't do it in Firefox.
 */
export function toCapitals(text: string): string {
  if (!GREEK.test(text)) return text.toUpperCase()
  const capitals = text.normalize('NFC').replace(TWO_SOUNDS, `$1${DIAERESIS}`).toUpperCase()
  const bare = capitals.normalize('NFD').replace(/(\p{Script=Greek})(\p{M}+)/gu, (_, letter: string, marks: string) => letter + (marks.includes(DIAERESIS) ? DIAERESIS : ''))
  return bare.normalize('NFC')
}
