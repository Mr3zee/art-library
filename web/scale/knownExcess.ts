import { expect } from '@playwright/test'

export const RAISE = 'Make it cheaper, or raise the budget on purpose: see "Performance budgets" in docs/architecture.md.'

/** A number of a frame that has a budget. */
type Excesses = Partial<Record<'drawCalls' | 'triangles' | 'shadows' | 'bufferBytes' | 'textureBytes' | 'compiles', KnownExcess>>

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
  for (const [name, value] of found) expect.soft(value, `${name}: ${what}${known ? `, also over the known excess of ${known.debt}` : ''}. ${RAISE}`).toBeLessThanOrEqual(known?.most ?? budget)
  if (known) expect.soft(Math.max(...found.values()), `${[...found.keys()].join(', ')}: the budget "${what}" is kept again. Take the mark ${known.debt} out of this test, and close its row in docs/tech-debt.md.`).toBeGreaterThan(budget)
}

const buffers = (debt: string, most: number): Excesses => ({ bufferBytes: { debt, most } })

/**
 * The motions that are over a budget of a frame today, by the test that finds them. Each value is the highest one of Firefox and WebKit, and about 20 kB more: a small
 * change of another thing can come in the same frame.
 */
export const KNOWN = {
  room: {
    'to the films': { ...buffers('D-FIRSTCAN-1', 6_340_000), textureBytes: { debt: 'D-FIRSTCAN-2', most: 13_600_000 }, compiles: { debt: 'D-FIRSTCAN-2', most: 4 } },
    'back to the books': { ...buffers('D-FIRSTCAN-1', 2_870_000), textureBytes: { debt: 'D-FIRSTCAN-2', most: 16_100_000 }, compiles: { debt: 'D-FIRSTCAN-2', most: 4 } },
  },
  visit: { 'to a friend with 2,105 books': { compiles: { debt: 'D-FIRSTCAN-4', most: 2 } } },
  drawers: {
    'it turns back, and it is one of a film': { textureBytes: { debt: 'D-FIRSTCAN-6', most: 11_500_000 } },
  },
} satisfies Record<string, Record<string, Excesses>>

/** @returns the known excesses of a motion */
export const knownOf = (test: keyof typeof KNOWN, motion: string): Excesses => (KNOWN[test] as Partial<Record<string, Excesses>>)[motion] ?? {}
