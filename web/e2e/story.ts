import { expect, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test'
import { removeWebGl, test as base } from '../scale/silent.ts'
import { Api, invite, newAddress, newReader, noteSecret, type Reader } from './api.ts'

/** The story depends on the browser engine, so it also runs in WebKit and Chromium. */
export const ENGINE = '@engine'

/**
 * The pages have no WebGL, so they show the lists in place of the room, see `tools/e2e.sh --plain`. A computer without a graphics card needs up to a
 * minute to open the room, and the waits of the stories are for a computer with one.
 */
export const isPlain = process.env['E2E_PLAIN'] === '1'

declare global {
  interface Window {
    /** The violations of the policy of the page, from its start. */
    violations: string[]
  }
}

/** What a story can expect to go wrong. All other errors in the console fail it. */
interface Troubles {
  /** A part of the text of each expected error in the console. */
  allowed: string[]
}

interface Fixtures {
  troubles: Troubles
  /** A new reader with an empty library. The browser has the session. */
  reader: Reader
  /** Another device of the same reader. */
  api: Api
}

/** All stories: the page breaks no rule of the policy, throws no error, and asks nobody else. */
export const test = base.extend<Fixtures>({
  context: async ({ context }, provide) => {
    if (isPlain) await removeWebGl(context)
    await provide(context)
  },
  // Playwright needs a pattern here.
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, provide) => {
    await provide({ 'X-Forwarded-For': newAddress() })
  },
  troubles: [
    async ({ context, baseURL }, provide) => {
      const troubles: Troubles = { allowed: [] }
      const problems: string[] = []
      await context.addInitScript(() => {
        window.violations = []
        document.addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI }) => {
          window.violations.push(`${effectiveDirective} ${blockedURI}`)
        })
      })
      context.on('console', (message) => {
        const text = message.text()
        if (message.type() === 'error' || /content.security.policy/i.test(text)) problems.push(`${text} ${message.location().url}`.trim())
      })
      context.on('weberror', (error) => { problems.push(String(error.error())) })
      context.on('request', (request) => {
        const { origin, protocol } = new URL(request.url())
        if (protocol.startsWith('http') && !origin.startsWith('http://localhost') && !origin.startsWith('https://localhost')) problems.push(`A request to ${request.url()}`)
      })
      await provide(troubles)
      // Firefox writes the first one for work that a reload stops. The others say that the room asked for the session, and there was none.
      troubles.allowed = [...troubles.allowed, 'Navigated away from page', 'status of 401']
      const violations = await Promise.all(context.pages().map((page) => page.evaluate(() => window.violations).catch(() => [])))
      expect([...problems.filter((text) => !troubles.allowed.some((part) => text.includes(part))), ...violations.flat()], `The console of ${baseURL ?? ''}`).toEqual([])
    },
    { auto: true },
  ],
  reader: async ({ context, baseURL }, provide) => {
    const reader = newReader()
    await new Api(context.request).register(reader, await invite())
    for (const { value } of await context.cookies(`${baseURL ?? ''}/api/v1/`)) noteSecret(value)
    await provide(reader)
  },
  api: async ({ reader }, provide) => {
    const api = await Api.signedIn(reader)
    await provide(api)
    await api.context.dispose()
  },
})

/** The errors that a browser writes for an answer of the server with an error, and for a request without an answer. */
export const FAILED_REQUESTS = ['Failed to load resource', 'the server responded with a status', 'NetworkError', 'due to access control checks', 'Load failed', 'net::ERR']

/** The room is open: the shutter is gone, and the inputs work. The built app has no test hook, so this is what the page shows. */
export async function expectOpen(page: Page) {
  await expect(page.locator('#first')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.locator('main.world')).not.toHaveAttribute('inert', /.*/)
}

export async function enter(page: Page) {
  await page.goto('/')
  await expectOpen(page)
}

/** A page in another browser, which shares nothing with the first one. */
export async function openOther(browser: Browser, extraHTTPHeaders: BrowserContextOptions['extraHTTPHeaders']): Promise<Page> {
  const context = await browser.newContext(extraHTTPHeaders ? { extraHTTPHeaders } : {})
  if (isPlain) await removeWebGl(context)
  return context.newPage()
}

/** What a screen reader hears. */
export const announced = (page: Page) => page.locator('[aria-live]').first()
export const slip = (page: Page) => page.locator('.slip')
/** A book in the lists for the keyboard. */
export const item = (page: Page, title: string) => page.locator('.mirror [data-item]', { hasText: title })
/** A shelf or the cart with its number of books. */
export const row = (page: Page, name: string, books: number) => page.getByRole('region', { name: `${name}, ${String(books)} ${books === 1 ? 'book' : 'books'}`, exact: true, includeHidden: true })
export const object = (page: Page, name: string) => page.locator(`[data-object="${name}"]`)
/** Uses an object with the keyboard. The mouse has its own tests in `web/scale`. */
export async function press(target: Locator, key = 'Enter') {
  await target.focus()
  await target.press(key)
}

/** The note on the wall. */
export const wallNote = (page: Page) => page.locator('[data-object="note"]')

const QUESTION = 'Books or films: which room do you want to open first? You can open the other room later, here at the front desk.'

/** The desk asks a reader without a room which one to open first. */
export async function expectQuestion(page: Page) {
  await expect(announced(page)).toHaveText(QUESTION)
  await expect(object(page, 'rooms-books')).toBeAttached()
  await expect(object(page, 'rooms-films')).toBeAttached()
}

// The front desk.
export const card = (page: Page) => page.locator('.reader-card:not(.card-behind)')
export const line = (page: Page, name: string) => card(page).getByLabel(name, { exact: true })
export const cardNote = (page: Page) => card(page).locator('.card-note')
export async function expectAtDesk(page: Page) {
  await expect(line(page, 'User name')).toBeVisible()
  await expect(line(page, 'User name')).toBeEditable()
}
export async function handIn(page: Page, { userName, password }: Pick<Reader, 'userName' | 'password'>) {
  await line(page, 'User name').fill(userName)
  await line(page, 'Password').fill(password)
  await line(page, 'Password').press('Enter')
}
export async function expectWelcome(page: Page, { displayName }: Reader) {
  await expect(announced(page)).toHaveText(`Welcome, ${displayName}. The library opens.`)
  await expect(page.locator('.mirror section').first()).toBeAttached()
}
/** The own card at the desk. */
export async function ringBell(page: Page) {
  await press(object(page, 'desk-call'))
  await expect(card(page)).toBeVisible()
}

// The card catalog.
export const catalogCard = (page: Page) => page.locator('.catalog-card:not([inert])')
export const word = (page: Page, name: string) => catalogCard(page).getByRole('button', { name })
export const ON_CART = 'On the wishlist wheel'
export const ON_SHELF = 'On a shelf, unread'
export async function openDrawer(page: Page) {
  if (isPlain) {
    // The lists have one button for all drawers. The pen goes to the first line in the next frame.
    await press(object(page, 'drawer-0'))
    await expect(catalogCard(page).getByLabel('ISBN, title, or author')).toBeFocused()
    return
  }
  await press(object(page, 'drawer-2'))
  await expect(catalogCard(page)).toHaveAttribute('data-still', 'true')
}
export const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name })

// A delivery: the card on the bookcase, the trolley, and the packing slip.
export const deliveryCard = (page: Page) => object(page, 'delivery-card')
export const packingSlip = (page: Page) => page.locator('.packing-slip:not([inert])')
export const slipWord = (page: Page, name: string) => packingSlip(page).getByRole('button', { name, exact: true })
/** Writes a list on its card and orders it. */
export async function orderBooks(page: Page, isbns: readonly string[]) {
  await openDrawer(page)
  await tab(page, 'A list').click()
  await catalogCard(page).getByRole('textbox').fill(isbns.join('\n'))
  await word(page, 'Order them').click()
}
/** The trolley brings the books. The lists have no trolley, so there the packing slip opens at once. */
export async function callTrolley(page: Page) {
  await press(deliveryCard(page))
  if (isPlain) await expect(packingSlip(page)).toBeVisible()
  else await expect(object(page, 'trolley-label')).toBeAttached()
}
/** Asks for the place of one book. */
export async function askForPlace(page: Page, title: string) {
  if (isPlain) await slipWord(page, title).click()
  else await press(page.locator('[data-group="trolley-books"]').getByRole('button', { name: `${title}, on the trolley. Choose a place`, includeHidden: true }))
  await expect(packingSlip(page)).toContainText('Where does it go?')
}
/** Takes the packing slip out of its slot. In the lists it is open already. */
export async function openPackingSlip(page: Page) {
  if (isPlain) return
  await press(object(page, 'trolley-label'))
  await expect(packingSlip(page)).toHaveAttribute('data-still', 'true')
}

// The open book.
export async function openBook(page: Page, title: string) {
  await press(item(page, title))
  const book = page.getByRole('dialog', { name: title, exact: true })
  await expect(book).toHaveAttribute('data-ready', 'true')
  return book
}
export async function closeBook(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.locator('.page')).toHaveCount(0)
}

/** Ends the session of the browser on the server, as after 30 days. The browser keeps its cookie. */
export async function endSession(page: Page) {
  const [cookie] = await page.context().cookies(`${new URL(page.url()).origin}/api/v1/`)
  if (!cookie) throw new Error('The browser has no session.')
  const other = await Api.create()
  await other.context.post('/api/v1/auth/logout', { headers: { Cookie: `${cookie.name}=${cookie.value}` } })
}
