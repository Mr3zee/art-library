/**
 * Rounds that fail when one of the rules is gone. `stress.test.ts` plays them again.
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
]
