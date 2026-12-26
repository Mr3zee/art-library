/** What the crate of a room calls its things. */
export interface CrateWords {
  /** For a text with a word for each kind of thing. `other` is a book. */
  readonly kind: { readonly wing: 'VIDEO' | 'other' }
  /** The number of the things with their noun, for example "4 cans". */
  readonly things: (count: number) => string
}
