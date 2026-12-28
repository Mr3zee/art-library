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
/** The first can sends the forms of all its parts at once. */
const FIRST_CAN = buffers('D-LIGHTTABLE-5', 5_680_000)
/** The points of the leader, in each frame of its way. */
const LEADER = buffers('D-LIGHTTABLE-5', 1_250_000)
const TROLLEY = buffers('D-LIFT-1', 2_380_000)

/**
 * The motions that are over a budget of a frame today, by the test that finds them. Each value is the highest one of Firefox and WebKit, and about 20 kB more: a small
 * change of another thing can come in the same frame.
 */
export const KNOWN = {
  room: {
    'to the films': { ...buffers('D-FIRSTCAN-1', 11_320_000), textureBytes: { debt: 'D-FIRSTCAN-2', most: 13_600_000 }, compiles: { debt: 'D-FIRSTCAN-2', most: 4 } },
    'back to the books': { ...buffers('D-FIRSTCAN-1', 7_950_000), textureBytes: { debt: 'D-FIRSTCAN-2', most: 16_100_000 }, compiles: { debt: 'D-FIRSTCAN-2', most: 4 } },
  },
  visit: { 'to a friend with 2,105 books': { ...buffers('D-FIRSTCAN-3', 1_270_000), compiles: { debt: 'D-FIRSTCAN-4', most: 2 } } },
  figures: { 'the first room opens': { compiles: { debt: 'D-FIRSTCAN-4', most: 1 } }, 'the second room opens': buffers('D-FIRSTROOM-1', 2_200_000) },
  lamp: { 'the lamp goes off at 0': FIRST_CAN, 'the lamp goes on at 0': LEADER, 'the lamp goes off at 1': LEADER, 'the lamp goes on at 1': LEADER },
  waySign: {
    'the way sign of the books goes up': buffers('D-FIRSTCAN-5', 1_310_000),
    'the way sign of the books comes down': buffers('D-FIRSTCAN-5', 2_210_000),
    'the way sign of the films goes up': buffers('D-FIRSTCAN-5', 1_800_000),
    'the way sign of the films comes down': buffers('D-FIRSTCAN-5', 3_550_000),
  },
  drawers: {
    'it turns back, and it is one of a film': { textureBytes: { debt: 'D-FIRSTCAN-6', most: 11_500_000 } },
    'a new case folds and goes to the trolley': TROLLEY,
  },
  openCan: {
    'the can opens': FIRST_CAN,
    'the line is written': LEADER,
    'the statuses come': LEADER,
    'the leader changes': LEADER,
    'the can closes': LEADER,
    'the can at the end of a row opens': LEADER,
    'it closes': LEADER,
    'a can of the trolley opens': LEADER,
    'it closes on the trolley': LEADER,
  },
  openCase: { 'the can opens': FIRST_CAN },
  cans: {
    'a can comes to the reader': FIRST_CAN,
    'the can goes back': LEADER,
    'the can at the end of a row comes out': LEADER,
    'it goes back to the end': LEADER,
    'a can goes to the trolley': TROLLEY,
    'a can of the trolley comes to the reader': LEADER,
    'it goes back to the trolley': LEADER,
    'the can looks at the reader from the crate': LEADER,
    'it goes back into the crate': LEADER,
  },
  filmCan: { 'a can out that shows its front': buffers('D-LIGHTTABLE-5', 1_910_000), 'its way back': LEADER },
} satisfies Record<string, Record<string, Excesses>>

/** @returns the known excesses of a motion */
export const knownOf = (test: keyof typeof KNOWN, motion: string): Excesses => (KNOWN[test] as Partial<Record<string, Excesses>>)[motion] ?? {}
