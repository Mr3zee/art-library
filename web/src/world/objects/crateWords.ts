import type { CrateBookView } from 'art-library-client'

/** What the crate of a room calls its things. */
export interface CrateWords {
  /** For a text about the whole crate of a room. `other` is the room of the books. */
  readonly kind: { readonly wing: 'VIDEO' | 'other' }
  /** The tag has a picture for each number of things up to this one. It prints a larger number when it needs it. */
  readonly most: number
  /** The crate can also have travel cases. */
  readonly hasCases: boolean
  /** The number of the things with their nouns, for example "4 cans", or "2 cans and 1 case" for three things with one case. */
  readonly things: (count: number, cases: number) => string
}

/** For a text about one thing. `other` is a book. */
export interface ThingWord {
  readonly thing: 'can' | 'case' | 'other'
}

export const wordOf = ({ kind }: CrateWords, isCase: boolean): ThingWord => ({ thing: kind.wing !== 'VIDEO' ? 'other' : isCase ? 'case' : 'can' })

/** The words for some things of the crate. */
export const thingsOf = (words: CrateWords, itemIds: readonly string[], books: readonly CrateBookView[]): string =>
  words.things(itemIds.length, books.filter(({ book }) => book.case && itemIds.includes(book.itemId)).length)
