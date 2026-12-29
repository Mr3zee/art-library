import { LEDGER, placeStrip, TAB } from './ledgerPlan.ts'

/** The name of the tab for the slips of the open invites. */
export const INVITES = 'invites'
/** All user names that start with a digit or a sign have one tab. */
export const NO_LETTER = '#'
/** A tab isn't lower than this, so its letter has a size for reading. The word on the tab of the invites needs its own length. */
const LEAST_PX = { letter: 14, invites: 62 }
const INVITES_MM = 24

/** A thumb tab. It is pasted on the leaf of its first strip. */
export interface LedgerTab {
  /** A capital letter, `NO_LETTER`, or `INVITES`. */
  name: string
  /** The place of its first strip in the list. */
  index: number
  page: number
  /** In millimeters from the upper edge of the page. */
  top: number
  height: number
}

/** A user name has only `a` to `z`, digits, `_`, and `-`, see `validateUserName`. */
export const letterOf = (userName: string): string => (/^[a-z]/.test(userName) ? userName.charAt(0).toUpperCase() : NO_LETTER)

/**
 * The tabs of an open ledger, from the upper edge of the page to the lower one. Only a letter with a reader has a tab. In a low window with many letters, a
 * tab stands for the letters up to the next one.
 *
 * @param names the user names in the order of the strips. @param slips the open invites after them. @param unit CSS pixels for one millimeter
 */
export function tabsOf(names: readonly string[], slips: number, unit: number): LedgerTab[] {
  const letters = names.flatMap((name, index) => (index > 0 && letterOf(names[index - 1] ?? '') === letterOf(name) ? [] : [{ name: letterOf(name), index }]))
  const low = slips > 0 ? Math.max(INVITES_MM, LEAST_PX.invites / unit) : 0
  const space = LEDGER.height - 2 * TAB.inset - low
  const each = Math.ceil(letters.length / Math.floor(space / (LEAST_PX.letter / unit)))
  const shown = letters.filter((_, at) => at % each === 0)
  const step = Math.min(Math.max(TAB.most, LEAST_PX.letter / unit), space / Math.max(1, shown.length))
  const placed = shown.map(({ name, index }, at) => ({ name, index, page: placeStrip(index).page, top: TAB.inset + at * step, height: step - TAB.gap }))
  return low === 0 ? placed : [...placed, { name: INVITES, index: names.length, page: placeStrip(names.length).page, top: LEDGER.height - TAB.inset - low, height: low }]
}
