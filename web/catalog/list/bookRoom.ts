import type { Page } from '@playwright/test'
import { carriedTo, chooseShelf, drag, failing, filled, fromElsewhere, glide, hangWaySign, hovered, hoveredItem, inTurn, labelOf as label, objectOf, openBook, openLabel, overCrate, pastCounter, placeOf, pointOf, press, pressed, pressedBeside, pressedInCrate, pressedItem, pull, removeShelf, removeShelves, rest, stopsOnLift, takeWaySign, turned, turnedTimes, type Point, wheeled, word } from '../drives.ts'
import { inCrate, neighbors, oneWith, stackOf, titled, type Pick, type ShownItem } from '../pick.ts'
import { withCovers, withoutCovers } from '../inventedCover.ts'
import type { Drive, Step, WorldElement } from '../types.ts'

const NO_WORDS = { items: [], papers: [] } as const
const BOOK = 'Good Omens'
/** Another book of the bookcase, for a new place. */
const BESIDE = 'Dune'
/** All books of the first board with many books. The reader sees the board below it too. */
const FULL_BOARD: Pick = (items) => {
  const full = items.map(({ board }) => items.filter((each) => each.board === board)).find((row) => row.length > 10)
  if (!full) throw new Error('The reader sees no board with more than 10 books.')
  return full
}
/** The furniture under the books that go to another board. The picture is as large as the books need. */
const ON_BOARDS = { parts: ['piece:bookcase', 'piece:bookcase boards'], fit: 'items', ground: 'air' } as const
const WHEEL = ['objects.wheel', 'objects.sign'] as const
/** The library with 300 books has more boards on the wishlist than the wheel has trays. */
const LONG_WISHLIST = '/?books=300'
/** The ISBN of a book that the catalog of the demo knows and the library doesn't have. */
const NEW_BOOK = '9780142410370'
/** A list of 20 found books waits, with 3 lines that the catalog didn't find. */
const DELIVERY = '/?books=300&delivery=20&missing=3'
/** The trolley also draws the delivery card on the bookcase, and the picture is only as large as the trolley. */
const TROLLEY = { parts: ['objects.trolley'], fit: ['objects.trolley!delivery card'], itemsOf: ['deck'] } as const
const LIST_OF_TWO = '9780142410370\n9780141439846'
/** The books of "All to …" are at their places. */
const unpacked: Drive = async (page: Page) => {
  await page.waitForFunction(() => (window.room.engine as unknown as { porter: { isEmpty: boolean } | null }).porter?.isEmpty === true)
}
/** Gives up the delivery that waits. The room keeps the script of the card, which comes only with the first delivery. */
const sentBack: Drive = inTurn(pressed('delivery-card', 'trolley-label'), word('Send it back', '.packing-slip'), word('Really send it back?', '.packing-slip'), async (page) => {
  await page.waitForFunction(() => window.room.engine.objects.trolley?.isAway === true && window.room.engine.objects.delivery?.group.visible === false)
})
/** Orders the list, and plays the room until the search ends and the card is at its place. */
const ordered = async (page: Page, step: Step) => {
  await word('Order them', '.catalog-card')(page)
  const isThere = () => page.evaluate(() => window.room.engine.objects.delivery?.isThere === true)
  for (let waits = 0; waits < 200 && !(await isThere()); waits++) await step(5)
  if (!(await isThere())) throw new Error('The delivery card did not come.')
}
/** Asks for the place of the first book on the trolley. */
const firstOnDeck: Drive = async (page: Page) => {
  const place = await page.evaluate(() => {
    const [first] = window.room.engine.field.waiting
    const found = window.room.books.find(({ itemId }) => itemId === first)
    return found && { x: (found.left + found.right) / 2, y: (found.top + found.bottom) / 2 }
  })
  if (!place) throw new Error('No book is on the trolley.')
  await page.mouse.click(place.x, place.y)
}
const ON_CART = 'On the wishlist wheel'
/**
 * An unread book of the library, and the place before the first book of the wheel. The wheel takes no book that the reader has read.
 *
 * @param isThick the thickest one, which has no space on a full tray
 */
const toFirstTray = async (page: Page, isThick = false): Promise<[from: Point, to: Point]> => {
  const way = await page.evaluate((isThick) => {
    const unread = new Set([...document.querySelectorAll('.mirror [data-item]')].filter((each) => each.textContent.includes(', Unread')).map((each) => each.getAttribute('data-item')))
    const { bookcase } = window.room.openings
    const seen = window.room.books.filter((each) => each.area === 'bookcase' && unread.has(each.itemId) && each.top > bookcase.top && each.bottom < bookcase.bottom)
    const book = isThick ? seen.sort((a, b) => b.right - b.left - (a.right - a.left))[0] : seen[0]
    const first = window.room.books.filter(({ area, board }) => area === 'cart' && board === 0).sort((a, b) => a.left - b.left)[0]
    return book && first && { from: { x: (book.left + book.right) / 2, y: (book.top + book.bottom) / 2 }, to: { x: first.left + 2, y: (first.top + first.bottom) / 2 } }
  }, isThick)
  if (!way) throw new Error('The reader sees no unread book, or the first tray is empty.')
  return [way.from, way.to]
}
/** Puts some books on the first tray, one after the other. */
const fillFirstTray = (count: number) => inTurn(...Array.from({ length: count }, (): Drive => async (page) => {
  const [from, to] = await toFirstTray(page)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 15 })
  await rest(page)
  await page.mouse.up()
}))
const putOnFirstTray = (isThick = false) => async (page: Page, step: Step) => {
  const [from, to] = await toFirstTray(page, isThick)
  await drag(page, step, from, to, 50)
}
const LAST_ON_BOARD: Pick = (items) => {
  const first = items.filter(({ board }) => board === 'cart 1')
  const last = first.at(-1)
  if (!last) throw new Error('The cart has no book on its first board.')
  return [last]
}
const ON_TWO_BOARDS = ['books on two boards', (items: readonly ShownItem[]) => new Set(items.map(({ board }) => board)).size === 2] as const
const IN_CRATE = ['the book in the crate', (items: readonly ShownItem[]) => items.every(({ board }) => board === 'crate')] as const
/** The library with 300 books has one. */
const EMOJI = oneWith('book with emoji in its title', ({ title }) => /\p{Extended_Pictographic}/u.test(title))
const STACK = stackOf('BOOK', 4)
/** The book that stands at the left of the stack, and then the stack. */
const BESIDE_STACK: Pick = (items) => {
  const stack = STACK(items)
  const beside = items[items.findIndex((each) => stack.includes(each)) - 1]
  if (beside?.position !== 'standing' || beside.board !== stack[0]?.board) throw new Error('No book stands at the left of the stack.')
  return [beside, ...stack]
}
const inStack: Pick = (items) => STACK(items).slice(1, 2)
/** @param binding as the client names it */
const bound = (binding: string, title: string) => oneWith(`book "${title}" with the binding ${binding}`, (each) => each.title === title && each.binding === binding)
const CLOTH = 'The Fellowship of the Ring'

/** The tallest book that the catalog of the demo knows and the library doesn't have, and the thinnest one. */
const TALLEST_BOOK = '9780140275360'
const THINNEST_BOOK = '9780140328721'
/** The card with a found book lies in front of its drawer. */
const found = (isbn: string): Drive => inTurn(pressed('drawer-2'), filled('ISBN, title, or author', isbn, '.catalog-card'), (page) => page.getByRole('button', { name: ON_CART }).first().waitFor())
const waitsOnLift = (isbn: string): Drive => inTurn(found(isbn), stopsOnLift(word(ON_CART, '.catalog-card')))
const LIFT = ['piece:bookcase', 'piece:bookcase boards', 'objects.lift', 'objects.drawers'] as const
/** The picture is as large as the lift, and the cabinet goes over its edge. */
const AT_LIFT = { parts: LIFT, fit: ['objects.lift'] } as const
/** All new books, by their titles. */
const NEW_ONES: Pick = (items) => items.filter(({ title }) => ['Matilda', 'The Iliad', 'Fantastic Mr. Fox'].includes(title))

/** A book of the first board of the view shows its front. */
const showFront = turnedTimes(titled('Sapiens'), 2)

/** The things of the room of the books. */
export const BOOK_ROOM: readonly WorldElement[] = [
  {
    ...NO_WORDS, id: 'books-bookcase', name: 'Bookcase', room: 'books', zone: 'Bookcase', files: ['world/objects/furniture.ts', 'world/rooms/books/furniture.ts', 'world/objects/SolidBuilder.ts'], url: '/',
    context: 'The boards stand in it, because they are its back.', parts: ['piece:bookcase', 'piece:bookcase boards'], ground: 'floor', states: [{ name: 'Empty', near: [0.03, 0.12] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'books-boards', name: 'Shelf boards', room: 'books', zone: 'Bookcase', files: ['world/books/Boards.ts', 'world/books/racks.ts', 'world/Travel.ts', 'world/objects/furniture.ts'], url: '/?books=300', parts: ['piece:bookcase boards'], ground: 'air',
    states: [{ name: 'At rest', near: [0.1, 0.5] }],
    motions: [{ name: 'The shelves travel', how: 'Turn the mouse wheel over the bookcase.', play: wheeled('bookcase', 120), parts: ['piece:bookcase', 'piece:bookcase boards', 'objects.labels'] }],
  },
  {
    ...NO_WORDS, id: 'books-doors', name: 'Doors in front of the free space of a bay', room: 'books', zone: 'Bookcase', files: ['world/objects/ShelfFittings.ts'], url: '/', parts: ['objects.doors', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.doors'], context: 'The bookcase that carries them.', ground: 'wall',
    states: [{ name: 'Shut', near: [0.5, 0.5] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'books-label', name: 'Brass label holder on the shelf', room: 'books', zone: 'Bookcase', files: ['world/objects/ShelfFittings.ts', 'world/objects/labelForm.ts', 'world/objects/ShelfInstances.ts', 'world/objects/engraving.ts'], url: '/', parts: ['objects.labels[0]', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.labels[0]'], context: 'The board that carries it.', ground: 'wall',
    states: [{ name: 'With a name' }, { name: 'Under the pointer', pointer: async (page) => { await hovered(await label(page, 'Other worlds'))(page) } }],
    motions: [{ name: 'Dragged to another shelf', how: 'Drag the label to the label of another shelf.', parts: ['objects.labels', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.labels'], play: async (page, step) => {
      const [from, to] = [await objectOf(page, await label(page, 'Classics')), await objectOf(page, await label(page, 'Other worlds'))]
      await drag(page, step, from, to)
    } }, { name: 'Goes in front of the counter', how: 'Drag the label over the counter of the lift, down in front of it, and back.', parts: ['objects.labels', ...LIFT], fit: ['objects.labels', 'objects.lift'], play: pastCounter((page) => label(page, 'Classics')) }],
  },
  {
    ...NO_WORDS, id: 'books-lever', name: 'Brass lever on the side of the bookcase', room: 'books', zone: 'Bookcase', files: ['world/objects/LeverObject.ts', 'world/objects/turned.ts'], url: '/?books=300', parts: ['objects.lever', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.lever'], ground: 'wall', context: 'The bookcase that carries it.',
    states: [{ name: 'At rest', near: [0.4, 0.82] }, { name: 'Under the pointer', near: [0.4, 0.82], pointer: hovered('lever') }],
    motions: [{ name: 'Pulled down and let go', how: 'Pull the lever down with the pointer, and let it go.', play: (page, step) => pull(page, step, 'lever', { x: 0, y: 60 }) }],
  },
  {
    ...NO_WORDS, id: 'books-drawers', name: 'Card catalog drawers', room: 'books', zone: 'Bookcase', files: ['world/objects/CatalogDrawers.ts', 'world/objects/drawerLetters.ts'], url: '/', parts: ['objects.drawers', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.drawers'], context: 'The bookcase that carries them.', ground: 'wall',
    states: [{ name: 'One drawer, shut', fit: ['objects.drawers[2]'], near: [0.5, 0.4] }, { name: 'One drawer, open', fit: ['objects.drawers[2]'], near: [0.5, 0.4], go: pressed('drawer-2') }, { name: 'Under the pointer', fit: ['objects.drawers[2]'], near: [0.5, 0.4], pointer: hovered('drawer-2') }, { name: 'The complete row', near: [0.18, 0.5] }],
    motions: [
      { name: 'A drawer opens', how: 'Press a drawer.', fit: ['objects.drawers[2]'], play: (page) => press(page, 'drawer-2') },
      { name: 'A drawer shuts', how: 'Press the open drawer.', fit: ['objects.drawers[2]'], before: pressed('drawer-2'), play: (page) => press(page, 'drawer-2') },
    ],
  },
  {
    ...NO_WORDS, ...AT_LIFT, id: 'books-lift', name: 'Lift for new books', room: 'books', zone: 'Bookcase', files: ['world/objects/LiftObject.ts', 'world/objects/liftForm.ts', 'world/objects/liftPlan.ts', 'world/objects/furniture.ts'], url: '/', ground: 'floor',
    context: 'The foot of the bookcase and the drawers, because the counter of the lift is a part of the cabinet.',
    states: [
      { name: 'Shut', near: [0.7, 0.5] },
      { name: 'Open and empty', near: [0.5, 0.3], go: (page) => page.evaluate(() => { window.room.engine.objects.lift.jump('up') }) },
      { name: 'With the tallest book', items: NEW_ONES, fit: ['objects.lift', 'objects.drawers'], near: [0.7, 0.4], go: waitsOnLift(TALLEST_BOOK) },
      { name: 'With the thinnest book', items: NEW_ONES, fit: ['objects.lift', 'objects.drawers'], near: [0.7, 0.4], go: waitsOnLift(THINNEST_BOOK) },
    ],
    motions: [
      { name: 'A new book comes up', how: 'Find a book with a card of a drawer, and press "On the wishlist wheel".', parts: [...LIFT, ...WHEEL], fit: ['objects.lift', 'objects.wheel'], itemsOf: ['cart'], atNight: true, before: found(TALLEST_BOOK), play: word(ON_CART, '.catalog-card') },
      { name: 'A book from another device comes up', how: 'Put a book on the wishlist on another device, and come back to this page.', parts: [...LIFT, ...WHEEL], fit: ['objects.lift', 'objects.wheel'], itemsOf: ['cart'], play: fromElsewhere(NEW_BOOK) },
      { name: 'Three books come up', how: 'Add three books, one after the other, before the first one is on the wheel.', parts: [...LIFT, ...WHEEL], fit: ['objects.lift', 'objects.wheel'], itemsOf: ['cart'], play: async (page, step) => {
        for (const isbn of [NEW_BOOK, TALLEST_BOOK, THINNEST_BOOK]) {
          const field = page.locator('.catalog-card').getByRole('textbox', { name: 'ISBN, title, or author' }).first()
          const place = page.locator('.catalog-card').getByRole('button', { name: ON_CART }).first()
          const still = page.locator('.catalog-card[data-still="true"]').getByRole('button', { name: ON_CART }).first()
          if (!(await field.isVisible())) await press(page, 'drawer-2')
          for (let waits = 0; waits < 60 && !(await field.isVisible()); waits++) await step(5)
          await field.fill(isbn)
          for (let waits = 0; waits < 60 && !(await still.isVisible()); waits++) await step(5)
          // The room stands still between two steps, so "click" would wait without an end for the next frame of a card that moves.
          const box = await place.boundingBox()
          if (!box) throw new Error('The card has no place for the book.')
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
          await step(30)
        }
      } },
      { name: 'It shuts', how: 'The new book is on its way across the room.', before: (page) => page.evaluate(() => { window.room.engine.objects.lift.jump('up') }), play: (page) => page.evaluate(() => { window.room.engine.objects.lift.wake() }) },
    ],
  },
  {
    ...NO_WORDS, id: 'books-wheel', name: 'Reading wheel of the wishlist', room: 'books', zone: 'Wishlist wheel', files: ['world/objects/WheelObject.ts', 'world/objects/wheelForm.ts', 'world/objects/wheelPlan.ts'], url: '/', parts: WHEEL, ground: 'floor',
    states: [
      { name: 'Empty', near: [0.2, 0.1] },
      { name: 'With two books', parts: WHEEL, items: titled('The Handmaid\'s Tale', 'Kafka on the Shore'), near: [0.4, 0.3] },
      { name: 'With the books of the wishlist', parts: WHEEL, itemsOf: ['cart'], near: [0.4, 0.3] },
      { name: 'Full, with more boards than trays', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], near: [0.4, 0.7] },
    ],
    motions: [
      { name: 'One tray further', how: 'Turn the mouse wheel over the trays, or swipe over them with a finger.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: wheeled('cart', 120) },
      { name: 'One tray back', how: 'Turn the mouse wheel over the trays in the other direction.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], before: (page) => page.evaluate(() => { window.room.scrollTo('cart', 3 * window.room.scroll.row) }), play: wheeled('cart', -120) },
      { name: 'The crank is held', how: 'Pull the crank down, hold it, and let it go.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: (page, step) => pull(page, step, 'crank', { x: 0, y: 45 }) },
      { name: 'The wheel turns while a book waits at the edge', how: 'Drag a book to the lower edge of the trays, hold it there, and let it go.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: async (page, step) => {
        const from = await placeOf(page, LAST_ON_BOARD)
        const { bottom } = await page.evaluate(() => window.room.openings.cart)
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await glide(page, step, from, { x: from.x, y: bottom - 4 }, 40)
        await step(60)
        await page.mouse.up()
      } },
      { name: 'A book gets another place', how: 'Drag a book to another place on the trays.', parts: WHEEL, itemsOf: ['cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, 'Kafka on the Shore'), await pointOf(page, 'Labyrinths')) } },
      { name: 'A full tray gives its last book to the next one', how: 'Drag an unread book of the library to the start of the first tray, which is full.', url: LONG_WISHLIST, parts: [...WHEEL, 'piece:bookcase', 'piece:bookcase boards'], itemsOf: ['bookcase', 'cart'], before: fillFirstTray(3), play: putOnFirstTray(true) },
      { name: 'A new tray comes between two full ones', how: 'Drag an unread book of the library to the start of the first tray. This tray and the next one are full.', url: LONG_WISHLIST, parts: [...WHEEL, 'piece:bookcase', 'piece:bookcase boards'], itemsOf: ['bookcase', 'cart'], before: fillFirstTray(1), play: putOnFirstTray() },
      { name: 'A book goes to a shelf', how: 'Drag a book from the wheel to a shelf. It belongs to the library then.', parts: [...WHEEL, 'piece:bookcase', 'piece:bookcase boards', 'objects.labels'], itemsOf: ['bookcase', 'cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, 'The Goldfinch'), await pointOf(page, 'Sapiens'), 50) } },
      { name: 'A new book comes from the lift', how: 'Find a book with a card of a drawer, and press "On the wishlist wheel".', parts: [...WHEEL, 'piece:bookcase', 'piece:bookcase boards', 'objects.lift', 'objects.drawers', 'paper:.catalog-card'], papers: ['.catalog-card'], itemsOf: ['cart'], before: inTurn(pressed('drawer-2'), filled('ISBN, title, or author', NEW_BOOK, '.catalog-card'), (page) => page.getByRole('button', { name: ON_CART }).first().waitFor()), play: word(ON_CART, '.catalog-card') },
      { name: 'Pushes a book of the library back', how: 'Drag a book of the library to the wheel, and let it go.', parts: [...WHEEL, 'piece:bookcase', 'piece:bookcase boards', 'objects.labels'], itemsOf: ['bookcase', 'cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, BOOK), await pointOf(page, 'The Handmaid\'s Tale'), 50) } },
    ],
  },
  {
    ...NO_WORDS, id: 'books-wheel-sign', name: 'Sign on the axle of the wheel', room: 'books', zone: 'Wishlist wheel', files: ['world/objects/WheelSign.ts', 'world/objects/paperSheet.ts', 'world/objects/TextSheet.ts'], url: '/', parts: ['objects.sign', 'objects.wheel'], fit: ['objects.sign'], context: 'The wheel that carries it.', ground: 'wall',
    states: [{ name: 'With the name of the wishlist' }, {
      name: 'With the reason of a refusal', go: async (page) => {
        const [from, to] = [await pointOf(page, 'The Hobbit'), await pointOf(page, 'The Handmaid\'s Tale')]
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await page.mouse.move(to.x, to.y, { steps: 12 })
      },
    }],
    motions: [{ name: 'The sign turns to the reason', how: 'Hold a book of the library over the wheel.', parts: WHEEL, fit: WHEEL, items: titled('The Hobbit'), itemsOf: ['cart'], play: async (page, step) => {
      const [from, to] = [await pointOf(page, 'The Hobbit'), await pointOf(page, 'The Handmaid\'s Tale')]
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await glide(page, step, from, to, 20)
      await step(60)
    } }],
  },
  {
    ...NO_WORDS, id: 'books-wheel-crank', name: 'Crank, scale, and counter of the wheel', room: 'books', zone: 'Wishlist wheel', files: ['world/objects/WheelObject.ts', 'world/objects/wheelForm.ts'], url: '/?books=300', context: 'The wheel, because the crank turns it with the small gear on its toothed rim.', parts: ['objects.wheel'], fit: ['objects.wheel.driving'], ground: 'floor', states: [{ name: 'At rest', near: [0.4, 0.86] }],
    motions: [{ name: 'Pulled down and let go', how: 'Pull the crank down, and let it go.', play: (page, step) => pull(page, step, 'crank', { x: 0, y: 45 }) }],
  },
  {
    ...NO_WORDS, id: 'books-lamp', name: 'Hanging lamp', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/LampObject.ts', 'world/objects/filament.ts', 'world/objects/beams.ts'], url: '/', parts: ['objects.lamp'], ground: 'air',
    states: [{ name: 'Lit or out', near: [0.5, 0.75] }],
    motions: [
      { name: 'The chain sways', how: 'Move the pointer to the lamp.', play: hovered('lamp') },
      { name: 'Put out', how: 'Pull the cord of the lit lamp.', play: (page) => press(page, 'lamp') },
      { name: 'The wire cools', how: 'The first second after the cord of the lit lamp.', frames: 70, play: (page) => press(page, 'lamp') },
      { name: 'The wire gets hot', how: 'The first half second after the cord of the lamp that is out.', frames: 32, before: pressed('lamp'), play: (page) => press(page, 'lamp') },
      { name: 'Lit again', how: 'Pull the cord of the lamp that is out.', before: pressed('lamp'), play: (page) => press(page, 'lamp') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-bell', name: 'Brass bell on the wall', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/BellObject.ts', 'world/objects/rolledHood.ts', 'world/objects/feltCap.ts'], url: '/', parts: ['objects.bell'], ground: 'wall',
    states: [{ name: 'At rest', near: [0.5, 0.45] }, { name: 'With the felt hood: no sound', near: [0.5, 0.55], go: pressed('bell') }],
    motions: [
      { name: 'Swings, and gets its hood', how: 'Press the bell.', play: (page) => press(page, 'bell') },
      { name: 'Rings, and the hood goes away', how: 'Press the bell with the hood.', before: pressed('bell'), play: (page) => press(page, 'bell') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-duster', name: 'Feather duster on its hook', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/DusterObject.ts', 'world/objects/featherHead.ts', 'world/objects/dusterActions.ts'], url: '/', parts: ['objects.duster'], ground: 'wall',
    states: [{ name: 'On the hook', near: [0.5, 0.7] }, { name: 'In the hand, with the paper tags', ground: 'air', near: [0.15, 0.8], go: async (page) => {
      await press(page, 'duster')
      const at = await objectOf(page, await label(page, 'Classics'))
      await page.mouse.move(at.x, at.y - 150, { steps: 8 })
      await page.mouse.down()
      await page.mouse.up()
    } }],
    motions: [
      { name: 'Taken, and the tags come out', how: 'Press the duster, and then a shelf.', ground: 'air', parts: ['objects.duster', 'piece:bookcase', 'piece:bookcase boards', 'objects.labels'], itemsOf: ['bookcase'], play: async (page, step) => {
        const from = await objectOf(page, 'duster')
        const at = await objectOf(page, await label(page, 'Classics'))
        await press(page, 'duster')
        await glide(page, step, from, { x: at.x, y: at.y - 150 })
        await page.mouse.down()
        await page.mouse.up()
      } },
      { name: 'Sweeps over a shelf', how: 'Pick a tag, for example the author.', ground: 'air', before: async (page) => {
        await press(page, 'duster')
        const at = await objectOf(page, await label(page, 'Classics'))
        await page.mouse.move(at.x, at.y - 150, { steps: 8 })
        await page.mouse.down()
        await page.mouse.up()
      }, play: (page) => press(page, 'tag-1') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-note', name: 'Note on a pin in the wall', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/PaperSigns.ts', 'world/papers/noticeText.ts'], url: '/', parts: ['objects.note'], ground: 'wall',
    states: [{ name: 'With a problem', near: [0.4, 0.3], go: problemNote }], motions: [{ name: 'Comes', how: 'Give a book another place. The library can\'t save it.', items: titled(BOOK), before: failing, play: async (page, step) => { await drag(page, step, await pointOf(page, BOOK), await pointOf(page, BESIDE), 50) } }],
  },
  {
    ...NO_WORDS, id: 'books-spare-label', name: 'Spare label holders on the wall', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/SpareLabel.ts'], url: '/', parts: ['objects.spareLabel'], ground: 'wall',
    states: [{ name: 'On the nail' }, { name: 'Under the pointer', pointer: hovered('spare') }], motions: [{ name: 'One goes to the reader', how: 'Press the spare labels.', parts: ['objects.spareLabel', 'paper:.label-editor'], papers: ['.label-editor'], play: (page) => press(page, 'spare') }],
  },
  {
    ...NO_WORDS, id: 'books-old-labels', name: 'Ring with old labels on the wall', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/LabelRing.ts', 'world/objects/ringForm.ts', 'world/objects/ringPlace.ts', 'world/objects/ringPlan.ts', 'world/objects/caseForm.ts', 'world/objects/caseMoves.ts', 'world/objects/tagRing.ts'], url: '/', parts: ['objects.oldLabels'], ground: 'wall',
    states: [{ name: 'With one old label', go: removeShelf('Ideas') }, { name: 'With five old labels', url: '/?books=300', go: removeShelves(5) }, { name: 'With ten old labels', url: '/?books=300', go: removeShelves(10) }], motions: [{ name: 'A label comes to the ring', how: 'Press "Take the shelf away" on the label of a shelf, and then the shelf for its books.', parts: ['objects.oldLabels', 'paper:.targets'], papers: ['.targets', '.label-editor'], before: inTurn(openLabel('Ideas'), word('Take the shelf away')), play: chooseShelf },
      { name: 'The ring brings a case for a second label', how: 'Take away a second shelf. A new case comes down to the ring, and then the label goes into it.', parts: ['objects.oldLabels', 'paper:.targets'], papers: ['.targets', '.label-editor'], before: inTurn(removeShelf('Ideas'), openLabel('Classics'), word('Take the shelf away')), play: chooseShelf }],
  },
  {
    ...NO_WORDS, id: 'books-way-sign', name: 'Signs to the other rooms', room: 'books', zone: 'Wall and ceiling', files: ['world/objects/WaySigns.ts', 'world/ways.ts'], url: '/', parts: ['objects.waySign.signs.0.board', 'objects.waySign.signs.0.shade'], ground: 'wall',
    states: [{ name: 'On the wall', fit: ['objects.waySign.signs.0.face'] }, { name: 'On the column', ground: 'column', parts: ['objects.waySign.group.children.1', 'objects.waySign.papers'] }],
    motions: [{ name: 'Turns over with a reason', how: 'Press the sign while the floor of the crate is open.', url: '/?crate=4', parts: ['objects.waySign.hangers'], fit: ['objects.waySign.signs.0.face'], before: pressed('crate-ring'), ground: 'air', play: (page) => press(page, 'way-right') },
      { name: 'Comes down on its wires', how: 'Open the film room at the front desk. The sign comes when the shutter of the room is up again.', parts: ['objects.waySign.hangers'], before: takeWaySign, ground: 'air', play: hangWaySign }],
  },
  {
    ...NO_WORDS, id: 'books-crate', name: 'Wooden crate on the floor', room: 'books', zone: 'Floor', files: ['world/objects/CrateObject.ts', 'world/objects/trapdoor.ts', 'world/objects/crateForm.ts'], url: '/', parts: ['objects.crate'], ground: 'floor',
    states: [{ name: 'Empty', near: [0.5, 0.4] }, { name: 'Full', url: '/?crate=full', items: inCrate(7), near: [0.4, 0.2] }, { name: 'With an open floor', url: '/?crate=4', items: inCrate(4), ground: 'air', go: pressed('crate-ring') }],
    motions: [
      { name: 'The floor opens', how: 'Pull the ring one time.', url: '/?crate=4', items: inCrate(4), ground: 'air', play: (page) => press(page, 'crate-ring') },
      { name: 'The floor shuts', how: 'Press "Close the floor" on the strip of paper.', url: '/?crate=4', items: inCrate(4), ground: 'air', parts: ['objects.crate', 'paper:.crate-strip'], papers: ['.crate-strip'], before: pressed('crate-ring'), play: (page) => word('Close the floor', '.crate-strip')(page) },
      { name: 'The books fall', how: 'Pull the ring a second time.', url: '/?crate=4', items: inCrate(4), ground: 'air', before: pressed('crate-ring'), play: (page) => press(page, 'crate-ring') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-delivery-card', name: 'Delivery card', room: 'books', zone: 'Bookcase', files: ['world/objects/DeliveryCard.ts', 'world/objects/cardWay.ts', 'world/objects/deliveryCardPlan.ts'], url: DELIVERY, parts: ['objects.delivery'], ground: 'floor',
    states: [{ name: '20 books', near: [0.5, 0.5] }, { name: '1 book', url: '/?books=300&delivery=1' }, { name: 'Nothing found', url: '/?books=300&missing=3' }],
    motions: [
      { name: 'It comes out of its drawer', how: 'Write a list on the card "A list", and press "Order them".', url: '/?books=300&delivery=2', parts: ['objects.delivery', 'objects.drawers'], ground: 'air', before: inTurn(sentBack, pressed('drawer-2'), word('A list'), filled('ISBNs, one on each line', LIST_OF_TWO, '.catalog-card')), play: ordered },
      { name: 'It falls onto the empty trolley', how: 'Send all books to the wheel, press the label of the trolley, and then "Later".', leavesWindow: true, url: '/?books=300&delivery=2', parts: ['objects.delivery', 'objects.trolley', 'paper:.packing-slip'], itemsOf: ['deck'], papers: ['.packing-slip'], ground: 'air', before: inTurn(pressed('delivery-card', 'trolley-label'), word('All to the wheel', '.packing-slip'), unpacked, pressed('trolley-label')), play: word('Later', '.packing-slip') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-trolley', name: "Porter's trolley", room: 'books', zone: 'Floor', files: ['world/objects/TrolleyObject.ts', 'world/objects/TrolleyPicture.ts', 'world/objects/trolleyForm.ts', 'world/objects/trolleyPlan.ts'], url: DELIVERY, ...TROLLEY, context: 'The delivery card, because the trolley draws it while it is in the room.', ground: 'floor',
    states: [{ name: 'With a load', near: [0.2, 0.9], go: pressed('delivery-card') }, { name: 'Handle and high back', near: [0.2, 0.15], go: pressed('delivery-card') }, { name: 'One bundle', near: [0.2, 0.6], url: '/?books=300&delivery=2', go: pressed('delivery-card') }, { name: 'Only the slip', url: '/?books=300&missing=3', go: pressed('delivery-card') }],
    motions: [
      { name: 'It rolls in', how: 'Press the delivery card.', leavesWindow: true, play: (page) => press(page, 'delivery-card') },
      { name: 'It rolls out', how: 'Press the label of the trolley, and then "Later" on the packing slip.', leavesWindow: true, parts: [...TROLLEY.parts, 'paper:.packing-slip'], papers: ['.packing-slip'], before: inTurn(pressed('delivery-card'), pressed('trolley-label')), play: word('Later', '.packing-slip') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-trolley-string', name: 'String around a bundle on the trolley', room: 'books', zone: 'Floor', files: ['world/objects/TrolleyObject.ts', 'world/objects/trolleyForm.ts'], url: DELIVERY, ...TROLLEY, context: 'The trolley and its books, because the string is around them.', ground: 'floor',
    states: [{ name: 'Tied', near: [0.25, 0.6], go: pressed('delivery-card') }, { name: 'On the deck', near: [0.25, 0.85], go: pressed('delivery-card', 'trolley-bow left') }],
    motions: [{ name: 'It opens', how: 'Press the bow of a bundle.', before: pressed('delivery-card'), play: (page) => press(page, 'trolley-bow left') }],
  },
  {
    ...NO_WORDS, id: 'books-trolley-unpack', name: 'Books on their way from the trolley', room: 'books', zone: 'Floor', files: ['world/objects/Porter.ts', 'world/books/Actor.ts', 'world/books/ItemField.ts'], url: '/?books=300&delivery=5', ...TROLLEY, context: 'The trolley, because the books stand on it.', ground: 'floor',
    states: [{ name: 'All strings open', near: [0.25, 0.6], go: pressed('delivery-card', 'trolley-bow left') }],
    motions: [
      { name: 'All to the wheel', how: 'Press the label of the trolley, and then "All to the wheel".', parts: ['objects.trolley', ...WHEEL, 'paper:.packing-slip'], fit: [...TROLLEY.fit, ...WHEEL], itemsOf: ['cart', 'deck'], papers: ['.packing-slip'], ground: 'air', before: pressed('delivery-card', 'trolley-label'), play: word('All to the wheel', '.packing-slip') },
      { name: 'One book to the shelf behind the trolley', how: 'Press a book on the trolley, and then the name of the shelf behind it.', parts: ['objects.trolley', 'piece:bookcase', 'piece:bookcase boards', 'paper:.packing-slip'], itemsOf: ['bookcase', 'deck'], papers: ['.packing-slip'], ground: 'air', before: inTurn(pressed('delivery-card'), firstOnDeck), play: word('Shelf 3', '.packing-slip') },
    ],
  },
  {
    ...NO_WORDS, id: 'books-trolley-slip', name: 'Packing slip', room: 'books', zone: 'Papers of the room', files: ['world/papers/PackingSlip.tsx', 'world/papers/packingRect.ts'], url: DELIVERY, parts: ['objects.trolley', 'paper:.packing-slip'], fit: [...TROLLEY.fit, 'paper:.packing-slip'], itemsOf: ['deck'], papers: ['.packing-slip'], context: 'The trolley, because the slip stands in a slot of its deck.', ground: 'air',
    states: [{ name: 'With lines that were not found', near: [0.3, 0.3], go: inTurn(pressed('delivery-card'), pressed('trolley-label')) }, { name: 'Only the counts', near: [0.35, 0.18], url: '/?books=300&delivery=20', go: inTurn(pressed('delivery-card'), pressed('trolley-label')) }],
    motions: [{ name: 'It comes to the reader', how: 'Press the label of the trolley.', before: pressed('delivery-card'), play: (page) => press(page, 'trolley-label') }],
  },
  {
    ...NO_WORDS, id: 'books-chair', name: 'Reading chair', room: 'books', zone: 'Floor', files: ['world/rooms/books/readingChair.ts'], url: '/', parts: ['piece:chair'], ground: 'floor', states: [{ name: 'At rest', near: [0.5, 0.3] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'books-column', name: 'Column between two rooms', room: 'both', zone: 'Walls and floors', files: ['world/objects/column.ts'], url: '/', parts: ['piece:column', 'walls'], fit: ['piece:column'], context: 'The wall and the floor of its room, because the column ends both. The place of the next room is dark.', ground: 'none', isWide: true, turn: [-34, 12], states: [{ name: 'At rest', near: [0.62, 0.92] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'books-wall', name: 'Wall with old paper and painted boards', room: 'books', zone: 'Walls and floors', files: ['world/rooms/books/surfaces.ts', 'world/rooms/books/furniture.ts', 'world/materials/surfaces.ts'], url: '/', parts: ['walls', 'objects.crate'], fit: ['walls'], context: 'The crate stands over the trapdoor of the floor.', ground: 'none', isWide: true, turn: [24, 8], states: [{ name: 'At rest', near: [0.3, 0.57] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'books-floor', name: 'Floor', room: 'books', zone: 'Walls and floors', files: ['world/objects/furniture.ts', 'world/materials/surfaces.ts'], url: '/', parts: ['walls', 'objects.crate'], fit: ['piece:floor'], context: 'The wall and the crate. The crate stands over the trapdoor of the floor.', ground: 'none', isWide: true, turn: [20, 40],
    states: [{ name: 'At rest', near: [0.75, 0.97] }, { name: 'The opening under the crate', url: '/?crate=4', parts: ['walls'], near: [0.75, 0.6], go: pressed('crate-ring') }], motions: [],
  },
  {
    id: 'book-standing', name: 'Book that stands', room: 'books', zone: 'Books', files: ['world/books/ItemInstances.ts', 'world/books/bookGeometry.ts', 'world/books/caseGeometry.ts', 'world/books/paintSpine.ts', 'world/books/SpineAtlas.ts', 'world/books/ItemField.ts'], url: '/', parts: [], items: bound('PAPER', BOOK), papers: [], ground: 'board',
    states: [
      { name: 'Paperback', near: [0.5, 0.3] }, { name: 'Cloth', items: bound('CLOTH', CLOTH), near: [0.5, 0.2] }, { name: 'Leather', items: bound('LEATHER', 'Dune'), near: [0.4, 0.2] },
      { name: 'With emoji in its title', url: '/?books=300', items: EMOJI, near: [0.5, 0.35] },
      { name: 'Under the pointer', pointer: hoveredItem(BOOK) },
    ],
    motions: [
      { name: 'Turns on its board', how: 'Right-click a book with space around it, or hold it and tap with a second finger.', items: titled('Sapiens'), play: turned(titled('Sapiens')) },
      { name: 'Pushes the last books to the next board', how: 'Right-click a book of a full board.', url: '/?books=300', items: FULL_BOARD, ...ON_BOARDS, play: turned(FULL_BOARD), ends: ON_TWO_BOARDS },
      { name: 'Dropped into the crate', ground: 'floor', how: 'Drag the book to the crate.', parts: ['objects.crate'], play: async (page, step) => { await drag(page, step, await pointOf(page, BOOK), await overCrate(page), 50) }, ends: IN_CRATE },
    ],
  },
  {
    id: 'book-row', name: 'Row of books with rating stickers', room: 'books', zone: 'Books', files: ['world/books/ItemField.ts', 'world/books/spineColors.ts', 'world/ratingRing.ts', 'world/StandingRoom.ts'], url: '/', parts: [], papers: [], ground: 'board',
    items: neighbors(5, 'books from the guide of the hitchhiker on, at least three with a rating', (row) => row[0]?.title.startsWith("The Hitchhiker's Guide") === true && row.filter(({ hasRating }) => hasRating).length >= 3), states: [{ name: 'At rest', near: [0.3, 0.8] }, { name: 'The heads of the spines', near: [0.55, 0.15] }], motions: [],
  },
  {
    id: 'book-lying', name: 'Books that lie in a stack', room: 'books', zone: 'Books', files: ['world/books/positions.ts', 'world/books/pose.ts'], url: '/?turned=1&books=300', parts: [], papers: [], ground: 'board',
    items: STACK, states: [{ name: 'At rest', near: [0.15, 0.5] }, { name: 'The feet of the books', near: [0.88, 0.5] }],
    motions: [
      { name: 'A book joins a book that lies', how: 'Right-click the book beside it.', url: '/', items: titled('Sapiens', 'Guns, Germs, and Steel'), before: turnedTimes(titled('Sapiens'), 1), play: turned(titled('Guns, Germs, and Steel')), ends: ['a stack of two books', (items) => stackOf('BOOK', 2)(items).length === 2] },
      { name: 'The stack goes to the next board', how: 'Right-click the book beside the stack, on a full board.', items: BESIDE_STACK, ...ON_BOARDS, play: turned(BESIDE_STACK), ends: ON_TWO_BOARDS },
      { name: 'A book leaves the stack', how: 'Right-click a book in the stack.', ...ON_BOARDS, play: turned(inStack), ends: ['a stack of all books but one', (items) => stackOf('BOOK', 3)(items).length === items.length - 1] },
    ],
  },
  {
    id: 'book-front', name: 'Book with its cover to the front', room: 'books', zone: 'Books', files: ['world/books/CoverShelf.ts', 'world/books/frontMarks.ts', 'world/books/drawTitle.ts'], url: '/?turned=1&books=300', parts: [], papers: [], ground: 'board',
    items: oneWith('book that shows its front', ({ position }) => position === 'face-out'), states: [{ name: 'Without a picture', near: [0.5, 0.35] }, { name: 'With a picture', url: '/', items: titled('Sapiens'), near: [0.8, 0.15], prepare: withCovers, go: showFront }, { name: 'Cloth without a picture', url: '/', items: bound('CLOTH', CLOTH), near: [0.8, 0.15], go: turnedTimes(bound('CLOTH', CLOTH), 2) }, { name: 'With emoji in its title', url: '/?books=300', items: EMOJI, near: [0.5, 0.3], prepare: withoutCovers, go: turnedTimes(EMOJI, 2) }],
    motions: [
      { name: 'Turns from its side to the front', how: 'Right-click a book that lies.', url: '/', items: titled('Sapiens'), before: turnedTimes(titled('Sapiens'), 1), play: turned(titled('Sapiens')) },
      { name: 'Stands again', how: 'Right-click a book that shows its front.', url: '/', items: titled('Sapiens'), before: showFront, play: turned(titled('Sapiens')), ends: ['a book that stands', (items) => items.every(({ position }) => position === 'standing')] },
      { name: 'Comes from its front and opens', how: 'Press the book.', url: '/', items: titled('Sapiens'), parts: ['pulled'], papers: ['.page', '.plate-layer', '.note-layer'], ground: 'air', before: showFront, play: pressedItem('Sapiens') },
    ],
  },
  {
    id: 'book-open', name: 'Open book', room: 'books', zone: 'Books', files: ['world/books/PulledBook.ts', 'world/books/PageText.ts', 'world/books/coverPicture.ts', 'world/books/bookParts.ts', 'world/Page.tsx', 'world/ReadOnlyPage.tsx', 'world/books/Actor.ts'],
    url: '/', parts: ['pulled'], items: [], papers: ['.page', '.plate-layer', '.note-layer'], ground: 'air',
    states: [{ name: 'With two reads', turn: [28, 14], near: [0.25, 0.3], go: openBook('Dune') }, { name: 'In the crate, only to read', turn: null, url: '/?crate=4', go: inTurn(pressedInCrate, word('Open it', '.crate-strip')) }],
    motions: [
      { name: 'Comes out and opens', how: 'Press the book.', items: titled(BOOK), play: pressedItem(BOOK) },
      { name: 'Shuts and goes back', how: 'Press the room beside the book.', items: titled(BOOK), before: openBook(BOOK), play: pressedBeside },
    ],
  },
]

/** A book gets another place, and the server refuses it. */
async function problemNote(page: Parameters<typeof failing>[0]) {
  await failing(page)
  await carriedTo(BOOK, BESIDE)(page)
}
