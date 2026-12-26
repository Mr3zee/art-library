import { t } from '../../texts/texts.ts'

/** What the crate of a room calls its things. */
export interface CrateWords {
  /** For a text with a word for each kind of thing. `other` is a book. */
  readonly kind: { readonly wing: 'VIDEO' | 'GAMES' | 'other' }
  /** The number of the things with their noun, for example "4 cans". */
  readonly things: (count: number) => string
}

export const CRATE_WORDS = {
  books: { kind: { wing: 'other' }, things: (count) => t('crate.things.books', { count }) },
  cans: { kind: { wing: 'VIDEO' }, things: (count) => t('crate.things.cans', { count }) },
  games: { kind: { wing: 'GAMES' }, things: (count) => t('crate.things.games', { count }) },
} as const satisfies Record<string, CrateWords>
