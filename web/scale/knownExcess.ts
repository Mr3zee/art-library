import { expect } from '@playwright/test'

/** A budget that the room goes over today. `most` is the highest value that the tests found. The budget itself stays as it is. */
export interface KnownExcess {
  /** The row in `docs/tech-debt.md` that names the repair. */
  debt: string
  most: number
}

/**
 * Compares the highest value of each motion with a budget. A known excess doesn't fail, but a higher value does. When the repair works, the test fails until
 * its mark is gone, so no mark stays after its repair.
 *
 * @param found the name of each motion with its highest value
 */
export function expectInBudget(what: string, found: ReadonlyMap<string, number>, budget: number, known?: KnownExcess) {
  for (const [name, value] of found) expect.soft(value, `${name}: ${what}${known ? `, also over the known excess of ${known.debt}` : ''}`).toBeLessThanOrEqual(known?.most ?? budget)
  if (known) expect.soft(Math.max(...found.values()), `The budget "${what}" is kept again. Take the mark ${known.debt} out of this test, and close its row in docs/tech-debt.md.`).toBeGreaterThan(budget)
}

/** The pictures of the television set are there also while a can or a series is open. */
export const TEXTURES_OF_OPEN_THINGS: KnownExcess = { debt: 'D-LIGHTTABLE-2', most: 50 }
