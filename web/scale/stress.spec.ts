import { expect, type Page } from '@playwright/test'
import { IS_FULL, NIGHTLY, open, pass, rest, test, wheel } from './room.ts'
import { createRandom, describe, newIsbns, playRound, seedsFrom, type Player, type Point } from './stress.ts'

/**
 * Random actions of a user, one after the other and most of them before the earlier ones are over. Nothing may pass
 * through another thing, and the room must come to rest after each round.
 *
 * Each line of a failure has the library, the seed, and the round. To play them again:
 * `STRESS_SEEDS=7 STRESS_ROUNDS=4 pnpm test:quick stress -g "2000 books"`. The frames of a browser have other times in each
 * run, so a contact can need more than one try. `node headless/run.ts 2000 7 4` plays the same seed without a browser, and
 * its result is the same each time.
 */
const ASKED = process.env['STRESS_SEEDS']
const SEEDS = seedsFrom(ASKED, IS_FULL ? [1, 2, 3, 4] : [1, 2])
const ROUNDS = Number(process.env['STRESS_ROUNDS'] ?? (IS_FULL ? 8 : 2))
/** The time that a user waits for a card before they give up, in milliseconds. */
const PATIENCE = 4000

function createPlayer(page: Page, books: number): Player {
  let count = 0
  let at: Point = { x: 0, y: 0 }
  const object = (name: string): Promise<Point | null> => page.evaluate((name) => window.room.object(name), name)
  const isThere = async (action: Promise<void>) => action.then(() => true, () => false)
  return {
    book: (share) =>
      page.evaluate((share) => {
        const books = window.room.books.filter(({ mode, isAway, top, bottom, left, right }) => mode === 'shelf' && !isAway && top > 0 && bottom < innerHeight && left > 4 && right < innerWidth - 4)
        const book = books[Math.floor(share * books.length)]
        return book ? { x: (book.left + book.right) / 2, y: (book.top + book.bottom) / 2 } : null
      }, share),
    crated: (share) =>
      page.evaluate((share) => {
        const books = window.room.books.filter(({ mode, isAway }) => mode === 'crate' && !isAway)
        const book = books[Math.floor(share * books.length)]
        return book ? { x: (book.left + book.right) / 2, y: book.top + 12 } : null
      }, share),
    strip: async (word) => {
      const button = page.locator('.crate-strip').getByRole('button', { name: word === 'open' ? 'Open it' : /^Put it back on/ })
      if (await button.isVisible()) await isThere(button.click({ timeout: PATIENCE }))
    },
    object,
    move: async (to) => {
      at = to
      await page.mouse.move(to.x, to.y)
    },
    press: () => page.mouse.down(),
    release: () => page.mouse.up(),
    wheel: (pixels) => wheel(page, pixels),
    escape: () => page.keyboard.press('Escape'),
    turn: () => page.mouse.click(at.x, at.y, { button: 'right' }),
    failNextChange: () => page.evaluate(() => { window.room.failNextChange() }),
    add: async (number, to) => {
      const drawer = await object('drawer-2')
      if (!drawer) return
      await page.mouse.click(drawer.x, drawer.y)
      const card = page.locator('.catalog-card:not([inert])')
      const isbns = newIsbns(books, count, number)
      count += number
      const isPlaced = await isThere((async () => {
        if (number > 1) {
          await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: 'A list' }).click({ timeout: PATIENCE })
          await card.getByRole('textbox').first().fill(isbns.join('\n'), { timeout: PATIENCE })
        } else await card.getByLabel('ISBN, title, or author').fill(isbns[0] ?? '', { timeout: PATIENCE })
        if (number > 1) await card.getByRole('button', { name: 'Order them' }).click({ timeout: PATIENCE })
        else await card.getByRole('button', { name: to === 'cart' ? /^On the wishlist wheel/ : /^On a shelf, unread/ }).click({ timeout: PATIENCE })
      })())
      // The library can have the book already, and another action can take the card away.
      if (!isPlaced) await page.keyboard.press('Escape')
    },
    ring: async () => {
      const bell = await object('desk-call')
      if (bell) await page.mouse.click(bell.x, bell.y)
    },
    changeReader: async (isFast) => {
      await page.evaluate(() => {
        window.desk.endSession()
        document.dispatchEvent(new Event('visibilitychange'))
      })
      if (!isFast) await page.waitForFunction(() => window.desk.isAway && window.room.books.length === 0)
      const card = page.locator('.reader-card:not(.card-behind)')
      await card.getByLabel('User name', { exact: true }).fill('reader')
      await card.getByLabel('Password', { exact: true }).fill('art-library-demo')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => !window.desk.isAway && window.room.books.length > 0)
    },
    wait: (seconds) => pass(page, seconds * 1000),
  }
}

for (const books of [0, 2000]) {
  for (const seed of SEEDS) {
    test(`random actions never bring two things into each other: ${books > 0 ? `${String(books)} books` : 'the small library'}, seed ${String(seed)}`, { tag: NIGHTLY }, async ({ page, browserName }) => {
      test.skip(!ASKED && (browserName === 'webkit' || (!IS_FULL && browserName !== 'firefox')), 'The long form runs in Chromium and Firefox, and the short one in Firefox. STRESS_SEEDS runs it in each browser.')
      test.setTimeout(60_000 + ROUNDS * 60_000)
      await open(page, books)
      const player = createPlayer(page, books)
      const random = createRandom(seed)
      const problems: string[] = []
      const actions: Record<string, number> = {}
      for (let round = 0; round < ROUNDS; round++) {
        await page.evaluate(() => { window.room.watchCollisions() })
        const trail = await playRound(player, random)
        for (const action of trail) actions[action] = (actions[action] ?? 0) + 1
        const isStill = await rest(page).then(() => true, () => false)
        const report = await page.evaluate(() => window.room.stopCollisions())
        problems.push(...describe(books, seed, round, trail, report?.collisions ?? []))
        if (!isStill) {
          problems.push(`library ${String(books)}, seed ${String(seed)}, round ${String(round)}: the room never comes to rest; ${trail.join(', ')}`)
          break
        }
      }
      // A long run shows with these numbers that it reached each kind of action.
      test.info().annotations.push({ type: 'actions', description: JSON.stringify(actions) })
      expect(problems).toEqual([])
    })
  }
}
