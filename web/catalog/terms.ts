import { MOTIONS } from './terms/motions.ts'
import type { Group, Term } from './terms/term.ts'
import { THINGS } from './terms/things.ts'
import { WORK } from './terms/work.ts'

export type Terms = Readonly<Record<Group, readonly Term[]>>

/** The dictionary of the names in the reports. A new element, a new part with a name, and a new word of the reports need an entry here. */
export const TERMS: Terms = { things: THINGS, motions: MOTIONS, work: WORK }

/** The ID of an entry on the page. */
export const anchorOf = ({ name }: Pick<Term, 'name'>) => `term-${name.toLowerCase().replaceAll(/['’]/g, '').replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '')}`

/**
 * How well an entry answers the words in the search field: 1 is the best, and 0 is no answer. Each word can be a part of a longer one.
 * The page has the source of this function in its script, so it uses nothing from outside.
 */
export function rankOf(query: string, names: readonly string[], text: string): number {
  // A phone writes another apostrophe than the entries have.
  const plain = (words: string) => words.toLowerCase().replace(/['’‘]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the (?=.)/, '')
  const wanted = plain(query)
  const own = names.map(plain)
  const parts = wanted.split(' ')
  const hasAll = (words: string) => parts.every((part) => words.includes(part))
  if (wanted === '' || own.includes(wanted)) return 1
  if (own.some((name) => ` ${name}`.includes(` ${wanted}`))) return 2
  if (own.some(hasAll)) return 3
  return hasAll([...own, plain(text)].join(' ')) ? 4 : 0
}
