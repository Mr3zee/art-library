import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page } from '@playwright/test'
import { turnLampOff } from './contrast.ts'
import { openLetterOf } from './letters.ts'
import { item, labelOf, objectOf, openBook, press, rest } from './room.ts'
import { launch, prepare } from './silent.ts'
import { visit } from './visits.ts'
import type { ScreenBox } from '../src/world/testHook.ts'
import { serveRoom } from '../scripts/serveRoom.ts'

/**
 * Takes the pictures of the documentation site from the demo, without a window on the screen. It keeps a picture that looks the same, and it
 * says which ones changed. Look at each changed picture before you commit it.
 *
 * Usage: pnpm site:shoot [NAME...]. Without names, it takes all pictures. `--check` writes nothing, and it fails when a picture changed.
 */
const HELP = `Usage: pnpm site:shoot [--check] [NAME...]

Takes the pictures of site/images from the demo. Without names, it takes all of them. It says which pictures changed.
With --check, it writes nothing, and it ends with code 1 when a picture changed.
`
const images = fileURLToPath(new URL('../../site/images/', import.meta.url))
const WINDOW = { width: 1440, height: 900 }
const DENSITY = 2
/** Pages load a picture on a phone too. */
const MOST_BYTES = 300_000
/** The share of different pixels from which a picture is a new one. The light of two runs isn't equal to the last digit. */
const NEW_FROM = 0.002

type Box = ScreenBox
/** The pictures show this room. The demo also has the room of the films, whose sign would be in them. */
const ROOMS = 'BOOKS'

interface Shot {
  /** The address in the demo, without the rooms. */
  url?: string
  /** The rooms of the reader, when it isn't only the one of the books. */
  rooms?: string
  /** Brings the room into the state of the picture, and returns the part of the window for it. */
  take: (page: Page) => Promise<Box | null>
}

const card = (page: Page) => page.locator('.catalog-card:not([inert])')
const readerCard = (page: Page) => page.locator('.reader-card:not(.card-behind)')

const around = ({ left, right, top, bottom }: Box, x: number, y = x): Box => ({ left: left - x, right: right + x, top: top - y, bottom: bottom + y })
const join = (...boxes: Box[]): Box => ({
  left: Math.min(...boxes.map(({ left }) => left)),
  right: Math.max(...boxes.map(({ right }) => right)),
  top: Math.min(...boxes.map(({ top }) => top)),
  bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
})
async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox()
  if (!box) throw new Error(`${String(part)} isn't in the window.`)
  return { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height }
}
const objects = async (page: Page, ...names: string[]) => join(...(await Promise.all(names.map((name) => objectOf(page, name)))))

async function openDrawer(page: Page, kind?: string) {
  await press(page, 'drawer-2')
  await expect(card(page)).toHaveAttribute('data-still', 'true')
  if (kind) await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: kind }).click()
  await rest(page)
}

/** The open book, with a little of the room around it. */
const bookBox = async (page: Page) => around(await boxOf(page.locator('.page')), 40, 30)

/** The desk with the card in its slot. */
async function deskBox(page: Page): Promise<Box> {
  const front = await boxOf(readerCard(page))
  return { left: front.left - 150, right: front.right + 150, top: front.top - 60, bottom: WINDOW.height }
}

const SHOTS: Record<string, Shot> = {
  room: { take: () => Promise.resolve(null) },
  night: {
    take: async (page) => {
      await turnLampOff(page)
      return null
    },
  },
  'open-book': {
    take: async (page) => {
      await openBook(page, "The Hitchhiker's Guide to the Galaxy")
      return bookBox(page)
    },
  },
  'first-card': {
    url: '/?firstRun=1',
    take: async (page) => {
      await readerCard(page).getByLabel('User name').fill('ann')
      await readerCard(page).getByLabel('Your name').fill('Ann')
      return deskBox(page)
    },
  },
  'new-reader': {
    url: '/?signedOut=1&registration=INVITE',
    take: async (page) => {
      await page.getByRole('button', { name: 'New reader: pull the blank card forward' }).click()
      await rest(page)
      return deskBox(page)
    },
  },
  'desk-bell': { take: async (page) => around(await objectOf(page, 'desk-call'), 170, 60) },
  'reader-card': {
    take: async (page) => {
      // The brass key comes with its own script, after the room is at rest.
      await page.waitForFunction(() => window.desk.keeper !== null)
      await press(page, 'desk-call')
      await rest(page)
      const box = await deskBox(page)
      return { ...box, left: box.left - 60, right: box.right + 60 }
    },
  },
  'desk-drawer': {
    take: async (page) => {
      await press(page, 'desk-call')
      await rest(page)
      await press(page, 'desk-drawer')
      await rest(page)
      return around(await objects(page, 'desk-bell', 'desk-slide'), 130, 90)
    },
  },
  'bookcase-lever': {
    url: '/?books=2000',
    take: async (page) => {
      const lever = await objectOf(page, 'lever')
      return { left: lever.left - 420, right: lever.right + 90, top: lever.top - 90, bottom: lever.bottom + 60 }
    },
  },
  'shelf-label': {
    take: async (page) => {
      await press(page, await labelOf(page, 'Classics'))
      await rest(page)
      return around(await boxOf(page.locator('.label-editor')), 90, 60)
    },
  },
  spine: {
    take: async (page) => {
      const books = await page.evaluate(() => window.room.books.filter(({ title }) => ["The Hitchhiker's Guide to the Galaxy", 'Neuromancer', 'Good Omens', 'The Hobbit', 'The Fellowship of the Ring', 'Hyperion', 'American Gods'].includes(title)))
      const { bottom, ...rest } = around(join(...books), 6, 12)
      // The ribbons hang over the edge of the board.
      return { ...rest, bottom: bottom + 14 }
    },
  },
  'card-catalog': {
    take: async (page) => {
      await openDrawer(page)
      await card(page).getByLabel('ISBN, title, or author').fill('the')
      await expect(page.getByRole('list', { name: 'Found books' }).getByRole('button')).toHaveCount(4)
      await rest(page)
      return around(join(await boxOf(page.getByRole('list', { name: 'Found books' })), await boxOf(card(page)), await objectOf(page, 'drawer-2')), 110, 50)
    },
  },
  'card-by-hand': {
    take: async (page) => {
      await openDrawer(page, 'By hand')
      await card(page).getByLabel('Title', { exact: true }).fill('The Winter Garden')
      await card(page).getByLabel('Authors').fill('Anna Berg, Li Wu')
      await rest(page)
      return around(join(await boxOf(card(page)), await objectOf(page, 'drawer-2')), 110, 60)
    },
  },
  rating: {
    take: async (page) => {
      const book = await openBook(page, 'Hyperion')
      await book.getByRole('button', { name: 'Write a line' }).click()
      // Not the date of today, because the picture must stay the same tomorrow.
      await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
      await rest(page)
      for (let turn = 0; turn < 3; turn++) await page.locator('.stamp-wheel').click()
      await book.getByRole('button', { name: '8 of 10', exact: true }).click()
      await book.getByRole('textbox', { name: 'Review' }).fill('Six pilgrims, six stories.')
      await rest(page)
      return around(await boxOf(book.locator('.page-card')), 30, 30)
    },
  },
  'private-note': {
    take: async (page) => {
      const book = await openBook(page, 'Neuromancer')
      await book.locator('.page-pocket button, .note-corner').first().click()
      await expect(page.locator('.note-layer')).toHaveAttribute('data-state', 'out')
      await page.keyboard.type('Lent to a friend in May.')
      await rest(page)
      return bookBox(page)
    },
  },
  ribbons: {
    take: async (page) => {
      const book = await openBook(page, 'Foundation')
      await book.getByRole('button', { name: /^Status/ }).click()
      await rest(page)
      return bookBox(page)
    },
  },
  wheel: { take: async (page) => ({ ...around(await wheelBox(page), 24, 0), bottom: 560 }) },
  duster: {
    take: async (page) => {
      await press(page, 'duster')
      const label = await objectOf(page, await labelOf(page, 'Classics'))
      await page.mouse.move(label.x, label.y - 150, { steps: 8 })
      await page.mouse.down()
      await page.mouse.up()
      await rest(page)
      return { left: label.x - 260, right: label.x + 260, top: label.y - 330, bottom: label.y + 40 }
    },
  },
  crate: {
    url: '/?crate=4',
    take: async (page) => {
      await page.locator('[data-object^="crate-book"]').first().press('Enter')
      await rest(page)
      return around(join(await boxOf(page.locator('.crate-strip')), await objectOf(page, 'crate')), 60, 30)
    },
  },
  note: {
    take: async (page) => {
      await page.evaluate(() => { window.room.failNextChange() })
      await item(page, 'Dune').focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('Space')
      await expect(page.locator('[data-object="note"]')).toBeAttached()
      await rest(page)
      return around(await objectOf(page, 'note'), 100, 50)
    },
  },
  'address-book': {
    // Friends without a request: a pencil card has the date of today.
    url: '/?friends=12&each=0',
    take: async (page) => {
      await press(page, 'friends')
      await rest(page)
      await page.keyboard.press('ArrowRight')
      await rest(page)
      const sides = page.locator('.address-book .book-side:not([inert])')
      return around(join(await boxOf(sides.first()), await boxOf(sides.last())), 60, 40)
    },
  },
  television: {
    url: '/?room=films&friends=12&each=0',
    rooms: 'BOOKS,VIDEO',
    take: async (page) => {
      await press(page, 'friends')
      await rest(page)
      // The leaflet with its question comes first, and then its cartridge goes back.
      for (let step = 0; step < 2; step++) {
        await page.keyboard.press('Escape')
        await rest(page)
      }
      return null
    },
  },
  'friend-request': {
    url: '/?friends=1',
    take: async (page) => {
      await openLetterOf(page, 'oskar@a.example')
      return around(await boxOf(page.locator('.letter-text:not([inert])')), 90, 50)
    },
  },
  'friend-room': {
    url: '/?friends=1',
    take: async (page) => {
      await visit(page, 'mila', 'Mila Stern, mila@a.example')
      return null
    },
  },
  focus: {
    take: async (page) => {
      await item(page, 'Dune').focus()
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await rest(page)
      const books = await page.evaluate(() => window.room.books.filter(({ title }) => ['Dune', 'Foundation', 'Neuromancer'].includes(title)))
      return around(join(...books), 20, 26)
    },
  },
}

/** The wheel, from the floor to its upper edge. */
const wheelBox = (page: Page) => page.evaluate(() => {
  const { left, right } = window.room.openings.cart
  return { left: left - 50, right: Math.min(window.innerWidth, right + 60), top: 140, bottom: window.innerHeight - 40 }
})

interface Picture { data: Buffer; difference: number | null }

/** Makes a WebP from a screenshot, and compares it with the picture of before. The browser does both, so no other package is necessary. */
async function convert(page: Page, shot: Buffer, before: Buffer | null): Promise<Picture> {
  const { data, difference } = await page.evaluate(
    async ([shot, before]) => {
      const read = async (url: string) => {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('No canvas')
        context.drawImage(image, 0, 0)
        return { canvas, pixels: context.getImageData(0, 0, canvas.width, canvas.height) }
      }
      const { canvas, pixels } = await read(shot)
      let blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
      for (let quality = 0.8; blob.size > 290_000 && quality > 0.4; quality -= 0.08) blob = await canvas.convertToBlob({ type: 'image/webp', quality })
      let difference: number | null = null
      if (before) {
        const old = (await read(before)).pixels
        if (old.width === pixels.width && old.height === pixels.height) {
          let count = 0
          for (let at = 0; at < pixels.data.length; at += 4) {
            const far = Math.max(...[0, 1, 2].map((each) => Math.abs((pixels.data[at + each] ?? 0) - (old.data[at + each] ?? 0))))
            if (far > 48) count++
          }
          difference = count / (pixels.data.length / 4)
        } else difference = 1
      }
      const url = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => { resolve(reader.result as string) }
        reader.readAsDataURL(blob)
      })
      return { data: url.slice(url.indexOf(',') + 1), difference }
    },
    [`data:image/png;base64,${shot.toString('base64')}`, before && `data:image/webp;base64,${before.toString('base64')}`] as const,
  )
  return { data: Buffer.from(data, 'base64'), difference }
}

const args = process.argv.slice(2)
if (args.includes('--help')) {
  process.stdout.write(HELP)
  process.exit(0)
}
const isCheck = args.includes('--check')
const names = args.filter((arg) => !arg.startsWith('--'))
const unknown = names.filter((name) => !(name in SHOTS))
if (unknown.length > 0) {
  console.error(`Unknown picture: ${unknown.join(', ')}. The pictures are: ${Object.keys(SHOTS).join(', ')}.`)
  process.exit(2)
}

mkdirSync(images, { recursive: true })
const server = process.env['SITE_ROOM_URL'] ? { url: process.env['SITE_ROOM_URL'], stop: () => undefined } : await serveRoom()
const browser = await launch('chromium')
const changed: string[] = []
const failed: string[] = []
try {
  const tools = await (await prepare(await browser.newContext())).newPage()
  for (const [name, { url = '/', rooms = ROOMS, take }] of Object.entries(SHOTS)) {
    if (names.length > 0 && !names.includes(name)) continue
    const context = await prepare(await browser.newContext({ viewport: WINDOW, deviceScaleFactor: DENSITY, locale: 'en-US' }))
    const page = await context.newPage()
    try {
      await page.goto(`${server.url}${url}${url.includes('?') ? '&' : '?'}wings=${rooms}`)
      await page.evaluate(() => document.fonts.ready)
      await rest(page)
      const box = await take(page)
      const [left, top] = box ? [Math.max(0, box.left), Math.max(0, box.top)] : [0, 0]
      const clip = { x: left, y: top, width: Math.min(WINDOW.width, box?.right ?? Infinity) - left, height: Math.min(WINDOW.height, box?.bottom ?? Infinity) - top }
      const file = `${images}${name}.webp`
      const { data, difference } = await convert(tools, await page.screenshot({ clip }), existsSync(file) ? readFileSync(file) : null)
      const isNew = difference === null || difference > NEW_FROM
      if (data.length > MOST_BYTES) failed.push(`${name}: ${String(data.length)} bytes are too many`)
      if (isNew) {
        changed.push(name)
        if (!isCheck) writeFileSync(file, data)
      }
      console.log(`${isNew ? 'CHANGED' : 'same   '} ${name.padEnd(16)} ${String(Math.round(data.length / 1000)).padStart(4)} kB${difference === null ? '  new' : `  ${(difference * 100).toFixed(2)}% of the pixels`}`)
    } catch (error) {
      failed.push(`${name}: ${error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error)}`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
  server.stop()
}
const extra = readdirSync(images).filter((file) => !(file.replace(/\.webp$/, '') in SHOTS))
for (const file of extra) console.log(`site/images/${file} has no entry in this script.`)
for (const text of failed) console.error(`FAILED ${text}`)
console.log(changed.length > 0 ? `Changed: ${changed.join(', ')}. Look at each one, and check the text next to it.` : 'No picture changed.')
process.exit(failed.length > 0 || (isCheck && changed.length > 0) ? 1 : 0)
