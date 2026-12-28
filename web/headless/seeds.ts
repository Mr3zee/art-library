/**
 * Rounds that fail when one of the rules is gone. `seeds.test.ts` plays them again.
 *
 * The rounds before the last one belong to it, because each round starts with the room as the round before left it.
 */
export interface KnownRound {
  /** The rule, in the words of the code that has it. */
  rule: string
  books: number
  seed: number
  /** The number of the rounds, so the last one is the one that fails without the rule. */
  rounds: number
  haste?: number
}

export const KNOWN_ROUNDS: readonly KnownRound[] = [
  { rule: 'a book on its way holds the doors', books: 2000, seed: 7, rounds: 6 },
  { rule: 'the card of the catalog goes away before a book passes', books: 2000, seed: 1, rounds: 1 },
  { rule: 'the duster waits in front of a book in the hand', books: 2000, seed: 10, rounds: 1 },
  { rule: 'a new book flies in front of a hand that starts in the same change', books: 2000, seed: 15, rounds: 4, haste: 0 },
  { rule: 'a book lands only on a shelf in the window', books: 2000, seed: 9, rounds: 1, haste: 0 },
  { rule: 'only a book in the crate holds the old shelves', books: 0, seed: 13, rounds: 1, haste: 0 },
  { rule: 'a book goes back into the crate behind the hand', books: 0, seed: 1, rounds: 7, haste: 0 },
  { rule: 'a book from the crate lands with its group while the doors wait', books: 0, seed: 13, rounds: 3, haste: 0 },
  { rule: 'a book on its way into the crate comes into it before it falls', books: 0, seed: 17, rounds: 3, haste: 0 },
  { rule: 'a new book stays in its drawer while one from the lift goes to the board behind it', books: 2000, seed: 4, rounds: 3 },
  { rule: 'the boards open for the lean of a falling book', books: 2000, seed: 13, rounds: 7, haste: 0 },
  { rule: 'a book that the hand lets go beside the wheel comes in front of the trays first', books: 0, seed: 4, rounds: 4, haste: 0 },
  { rule: 'the wheel hides its trays for a new one only after the book from the drawer landed', books: 2000, seed: 2, rounds: 7 },
]
