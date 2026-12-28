import type { Page } from '@playwright/test'
import { expectInBudget, type KnownExcess } from './knownExcess.ts'
import { press, rest } from './room.ts'

const AT_KEEPER = 'the keeper’s side'
/** The signal box has three pictures, and the other things there have four. */
const KNOWN_AT_KEEPER: KnownExcess = { debt: 'D-LIGHTTABLE-6', most: 49 }

/** Compares each state of `visitDesk` with the budget of the textures. */
export function expectDeskInBudget(textures: ReadonlyMap<string, number>, budget: number) {
  for (const [name, value] of textures) expectInBudget('textures', new Map([[name, value]]), budget, name === AT_KEEPER ? KNOWN_AT_KEEPER : undefined)
}

/** The desk is below the window, and so are its pictures. */
const isAway = (page: Page) => page.evaluate(() => window.room.engine.objects.desk.edge === null)

/**
 * The reader goes to the card, to the keeper's side, to the figures of the rooms, and into the drawer, and then the card is home again. After it, the desk must have no picture on
 * the graphics card: it has several, and an open can or an open book needs their place.
 *
 * @returns the textures in each state
 */
export async function visitDesk(page: Page): Promise<Map<string, number>> {
  const textures = new Map<string, number>()
  const steps: [name: string, run: () => Promise<void>][] = [
    ['the card of the desk', () => press(page, 'desk-call')],
    [AT_KEEPER, () => press(page, 'keeper-key')],
    ['the card again', () => press(page, 'keeper-key')],
    ['the figures of the rooms', () => press(page, 'rooms-sign')],
    ['the card after the figures', () => page.keyboard.press('Escape')],
    ['the open drawer', () => press(page, 'desk-drawer')],
    ['the card is home', async () => {
      for (let count = 0; count < 3 && !(await isAway(page)); count++) {
        await page.keyboard.press('Escape')
        await rest(page)
      }
    }],
  ]
  for (const [name, run] of steps) {
    await run()
    await rest(page)
    textures.set(name, await page.evaluate(() => window.room.stats.textures))
  }
  if (!(await isAway(page))) throw new Error('The desk doesn’t go away.')
  return textures
}
