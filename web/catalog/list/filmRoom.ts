import { carriedTo, clicked, drag, failing, filled, fromElsewhere, giveAway, glide, hovered, hoveredItem, inTurn, labelOf, openCan, openCase, overCrate, pastCounter, placeOf, pointOf, press, pressed, pressedBeside, pressedInCrate, pressedItem, pull, removeShelf, stopsOnLift, turned, turnedTimes, wheeled, word } from '../drives.ts'
import { inCrate, neighbors, oneWith, stackOf, titled, type Pick } from '../pick.ts'
import type { Drive, Motion, WorldElement } from '../types.ts'

const ROOM = '/?room=films'
const NO_WORDS = { items: [], papers: [] } as const
const FILM = 'Kettle Drum Harbor'
const SEEN = "The Lamplighter's Ninth Ledger"
/** Three cans that follow each other on a shelf. With a right click on one after the other, each one lies down on the one before it. */
const THREE_CANS = ['Teacups in Zero Weather', 'Стеклянный трамвай', 'Goodnight, Velvet Tractor'] as const
/** Between the posts of the crate there is a space for four cans. Five of the thinnest ones need 5 mm more. */
const FOUR_CANS = ['Moths over Ostrava Lane', ...THREE_CANS] as const
/** The demo with three things in the crate: two cans and a case. No other thing fits beside the case. */
const CRATED_ROOM = '/?room=films&crate=3'
/** Travel cases side by side, with one to five seasons. */
const CASES = neighbors(5, 'travel cases with one to five seasons', (row) => row.every(({ kind, seasons }, index) => kind === 'SERIES' && seasons === index + 1))
const SERIES = 'The Turnip Commission'
/** Nobody watched an episode of it. */
const NEW_SERIES = 'Seven Clerks and a Volcano'
const LONG_SERIES = 'The Bramblewick Almanac Hour'
const WHEEL = ['objects.wheel', 'objects.sign'] as const
/** The wheel and the cabinet, for a thing that goes from one to the other. */
const WHEEL_AND_CABINET = [...WHEEL, 'piece:bookcase', 'piece:bookcase boards', 'objects.labels'] as const
/** The library with 300 films has more boards of the wishlist than the reader sees. */
const LONG_WISHLIST = '/?room=films&books=300'
const ON_WHEEL = 'On the wishlist wheel'
const NEW_CARD = '.catalog-card:not([inert])'
/** The case of a series on the wheel. It is folded there. */
const WHEEL_CASE = 'The Long Tea Interval'
const LAST_ON_BOARD: Pick = (items) => {
  const last = items.filter(({ board }) => board === 'cart 1').at(-1)
  if (!last) throw new Error('The wheel has nothing on its first tray.')
  return [last]
}
/** The can with a rating turns its lid to the front. */
const lidToFront = turnedTimes(titled(SEEN), 2)
const NEW_FILM = 'Second Try'
/** The words of the shelves on the card. */
const FIRST_SHELF = `${NEW_CARD} .card-shelves button`
/** The card of a new film, or of a new series with this number of seasons, lies in front of the orange drawer and asks for its place. */
const written = (seasons = 0): Drive => async (page) => {
  await pressed('drawer-7')(page)
  const card = page.locator(NEW_CARD)
  const button = (name: string | RegExp) => card.getByRole('button', { name }).click()
  const fill = (name: string, text: string) => card.getByRole('textbox', { name, exact: true }).fill(text)
  if (seasons > 0) await page.getByRole('group', { name: 'Kinds of cards' }).getByRole('button', { name: 'Series', exact: true }).click()
  await fill('Title', NEW_FILM)
  if (seasons > 0) {
    await button('Seasons…')
    await button('Many…')
    await fill('Number of seasons', String(seasons))
    await fill('Episodes in each season', '8')
    await button('Fill in')
  }
  await button(/^Write it down/)
  await page.getByRole('button', { name: ON_WHEEL }).first().waitFor()
}
const toWheel = word(ON_WHEEL, NEW_CARD)
const toShelf: Drive = async (page) => {
  await word('On a shelf, not watched', NEW_CARD)(page)
  await page.locator(FIRST_SHELF).first().click()
}
/** The new thing stays on the platform at the top, because its way across the room isn't free. */
const waitsOnLift = (seasons: number, place: Drive): Drive => inTurn(written(seasons), stopsOnLift(place))
const NEW_ONE: Pick = (items) => items.filter(({ title }) => title === NEW_FILM)
/** The cabinet, because the counter of the lift is a part of it. */
const LIFT = ['piece:bookcase', 'piece:bookcase boards', 'objects.lift', 'objects.drawers'] as const
const MOVE_PICTURE = word('Move the picture')
/** The light table stands beside the lid of this film. */
const tableOut = inTurn(openCan('Pigeon Ambassador'), MOVE_PICTURE)
/** A film without a picture, that the reader wrote by hand. */
const emptyTable = inTurn(written(), toWheel, (page) => openCan(NEW_FILM)(page), word('Add a picture', '.film-page'))
const seriesCard = inTurn(openCase(SERIES), clicked('.strip-head'))
const TABLE = 'extras.light-table'
const TAG_PAPER = 'paper:.light-tag'
/** Pulls the orange ball, or the ivory ball at the corner of the window. */
const pullWindow = (part: '.light-window' | '.light-corner', x: number, y: number): Motion['play'] => async (page, step) => {
  const box = await page.locator(part).boundingBox()
  if (!box) throw new Error('The light table has no window.')
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await drag(page, step, from, { x: from.x + x, y: from.y + y }, 40)
}
/** The papers of an open can. */
const CAN_PAPERS = ['.film-page', '.plate-layer', '.note-layer'] as const

/** The things of the room of the films, and its cans. */
export const FILM_ROOM: readonly WorldElement[] = [
  {
    ...NO_WORDS, id: 'films-cabinet', name: 'Walnut cabinet', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/furniture.ts', 'world/rooms/films/layout.ts', 'world/rooms/films/paints.ts'], url: ROOM,
    context: 'The boards stand in it, because they are its back. The drawers close its lower part.', parts: ['piece:bookcase', 'piece:bookcase boards', 'objects.drawers'], ground: 'floor', states: [{ name: 'Empty', near: [0.03, 0.12] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-doors', name: 'Doors with flat pulls in front of the free space of a bay', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/doorPull.ts', 'world/objects/ShelfFittings.ts'], url: ROOM, parts: ['objects.doors', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.doors'], context: 'The cabinet that carries them.', ground: 'wall',
    states: [{ name: 'Shut', near: [0.5, 0.5], go: (page) => page.evaluate(() => { window.room.scrollTo('bookcase', window.room.scroll.bookcaseLimit) }) }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-label', name: 'Embossed tape with the name of a shelf', room: 'films', zone: 'Cabinet', files: ['world/objects/ShelfFittings.ts', 'world/objects/labelForm.ts', 'world/rooms/films/things.ts'], url: ROOM, parts: ['objects.labels[0]', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.labels[0]'], context: 'The board that carries it.', ground: 'wall',
    states: [{ name: 'With a name' }], motions: [{ name: 'Goes in front of the counter', how: 'Drag the label over the counter of the lift, down in front of it, and back.', parts: ['objects.labels', ...LIFT], fit: ['objects.labels', 'objects.lift'], play: pastCounter((page) => labelOf(page, 'Late shows')) }],
  },
  {
    ...NO_WORDS, id: 'films-lever', name: 'Loop of film on the side of the cabinet', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/lever.ts', 'world/rooms/films/foldedFilm.ts', 'world/objects/LeverObject.ts', 'world/objects/numberDrum.ts'], url: '/?room=films&books=300', parts: ['objects.lever', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.lever'], ground: 'wall', context: 'The cabinet that carries it.',
    states: [{ name: 'At rest', near: [0.5, 0.35] }, { name: 'The crank and the counter', near: [0.5, 0.8], turn: null }, { name: 'Under the pointer', pointer: hovered('lever') }],
    motions: [{ name: 'Pulled down and let go', how: 'Pull it down with the pointer, and let it go.', play: (page, step) => pull(page, step, 'lever', { x: 0, y: 60 }) }],
  },
  {
    ...NO_WORDS, id: 'films-lift', name: 'Lift for new films', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/liftCounter.ts', 'world/objects/LiftObject.ts', 'world/objects/liftForm.ts', 'world/objects/liftPlan.ts'], url: ROOM, ground: 'floor',
    context: 'The foot of the cabinet and the drawers, because the counter of the lift is a part of the cabinet.', parts: LIFT, fit: ['objects.lift'],
    states: [
      { name: 'Shut', near: [0.7, 0.5] },
      { name: 'Open and empty', near: [0.5, 0.75], go: (page) => page.evaluate(() => { window.room.engine.objects.lift.jump('up') }) },
      { name: 'With a can', items: NEW_ONE, near: [0.5, 0.75], go: waitsOnLift(0, toWheel) },
      { name: 'With a case of one season', items: NEW_ONE, near: [0.5, 0.75], go: waitsOnLift(1, toShelf) },
      { name: 'With the longest case', items: NEW_ONE, near: [0.3, 0.6], go: waitsOnLift(20, toShelf) },
      { name: 'With the longest case, folded', items: NEW_ONE, near: [0.5, 0.75], go: waitsOnLift(20, toWheel) },
    ],
    motions: [
      { name: 'A new can comes up', how: 'Write the card of a film at the orange drawer, and press "On the wishlist wheel".', parts: [...LIFT, ...WHEEL], fit: ['objects.lift', 'objects.wheel'], itemsOf: ['cart'], atNight: true, before: written(), play: toWheel },
      { name: 'A can from another device comes up', how: 'Put a film on the wishlist on another device, and come back to this page.', parts: [...LIFT, ...WHEEL], fit: ['objects.lift', 'objects.wheel'], itemsOf: ['cart'], play: fromElsewhere(NEW_FILM) },
      { name: 'The longest case goes to a shelf', how: 'Write the card of a series with 20 seasons, and choose a shelf.', parts: LIFT, itemsOf: ['bookcase'], before: inTurn(written(20), word('On a shelf, not watched', NEW_CARD), (page) => page.locator(FIRST_SHELF).first().waitFor()), play: (page) => page.locator(FIRST_SHELF).first().click() },
    ],
  },
  {
    ...NO_WORDS, id: 'films-drawers', name: 'Card catalog drawers of the films', room: 'films', zone: 'Cabinet', files: ['world/objects/CatalogDrawers.ts', 'world/objects/drawerLetters.ts', 'world/rooms/films/things.ts'], url: ROOM, parts: ['objects.drawers', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.drawers'], context: 'The cabinet that carries them.', ground: 'wall',
    states: [{ name: 'One drawer, shut', fit: ['objects.drawers[3]'] }, { name: 'The orange one is open', fit: ['objects.drawers[7]'], go: pressed('drawer-7') }, { name: 'The complete row', near: [0.3, 0.5] }],
    motions: [{ name: 'A drawer opens', how: 'Press a drawer.', fit: ['objects.drawers[3]'], play: (page) => press(page, 'drawer-3') }],
  },
  {
    ...NO_WORDS, id: 'films-wheel', name: 'Reading wheel of the wishlist', room: 'films', zone: 'Wishlist wheel', files: ['world/objects/WheelObject.ts', 'world/objects/wheelForm.ts', 'world/objects/wheelPlan.ts', 'world/rooms/films/furniture.ts'], url: ROOM, parts: WHEEL, ground: 'floor',
    states: [
      { name: 'Empty', near: [0.2, 0.1] },
      { name: 'With cans and a folded case', parts: WHEEL, itemsOf: ['cart'], near: [0.4, 0.3] },
      { name: 'Full, with more boards than trays', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], near: [0.4, 0.7] },
    ],
    motions: [
      { name: 'One tray further', how: 'Turn the mouse wheel over the trays, or swipe over them with a finger.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: wheeled('cart', 120) },
      { name: 'One tray back', how: 'Turn the mouse wheel over the trays in the other direction.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], before: (page) => page.evaluate(() => { window.room.scrollTo('cart', 3 * window.room.scroll.row) }), play: wheeled('cart', -120) },
      { name: 'The crank is held', how: 'Pull the crank down, hold it, and let it go.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: (page, step) => pull(page, step, 'crank', { x: 0, y: 45 }) },
      { name: 'The wheel turns while a can waits at the edge', how: 'Drag a can to the lower edge of the trays, hold it there, and let it go.', url: LONG_WISHLIST, parts: WHEEL, itemsOf: ['cart'], play: async (page, step) => {
        const from = await placeOf(page, LAST_ON_BOARD)
        const { bottom } = await page.evaluate(() => window.room.openings.cart)
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await glide(page, step, from, { x: from.x, y: bottom - 4 }, 40)
        await step(60)
        await page.mouse.up()
      } },
      { name: 'A can gets another place', how: 'Drag a can to another place on the trays.', parts: WHEEL, itemsOf: ['cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, 'Velocity of Marmalade'), await pointOf(page, 'Thunder Is a Slow Translator')) } },
      { name: 'A can goes to a shelf', how: 'Drag a can from the wheel to a shelf. It belongs to the library then.', parts: WHEEL_AND_CABINET, itemsOf: ['bookcase', 'cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, 'Velocity of Marmalade'), await pointOf(page, 'Moths over Ostrava Lane'), 50) } },
      { name: 'A folded case goes to a shelf', how: 'Drag the case from the wheel to a shelf.', parts: WHEEL_AND_CABINET, itemsOf: ['bookcase', 'cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, WHEEL_CASE), await pointOf(page, 'Pigeon Ambassador'), 50) } },
      { name: 'A new can comes from the lift', how: 'Write the card of a film at the orange drawer, and press "On the wishlist wheel".', parts: [...WHEEL, ...LIFT, 'paper:.catalog-card'], papers: ['.catalog-card'], itemsOf: ['cart'], before: inTurn(pressed('drawer-7'), filled(/^Title$/, 'Second Try', NEW_CARD), word(/^Write it down/, NEW_CARD), (page) => page.getByRole('button', { name: ON_WHEEL }).first().waitFor()), play: word(ON_WHEEL, NEW_CARD) },
      { name: 'Pushes a can of the library back', how: 'Drag a can of the library to the wheel, and let it go.', parts: WHEEL_AND_CABINET, itemsOf: ['bookcase', 'cart'], play: async (page, step) => { await drag(page, step, await pointOf(page, FILM), await pointOf(page, 'Velocity of Marmalade'), 50) } },
    ],
  },
  {
    ...NO_WORDS, id: 'films-wheel-sign', name: 'Sign on the axle of the wheel', room: 'films', zone: 'Wishlist wheel', files: ['world/objects/WheelSign.ts'], url: ROOM, parts: ['objects.sign', 'objects.wheel'], fit: ['objects.sign'], context: 'The wheel that carries it.', ground: 'wall', states: [{ name: 'With the name of the wishlist' }],
    motions: [{ name: 'The sign turns to the reason', how: 'Hold a film with a rating over the wheel.', parts: WHEEL, items: titled(SEEN), itemsOf: ['cart'], play: async (page, step) => {
      const [from, to] = [await pointOf(page, SEEN), await pointOf(page, 'Velocity of Marmalade')]
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await glide(page, step, from, to, 20)
      await step(60)
    } }],
  },
  {
    ...NO_WORDS, id: 'films-wheel-crank', name: 'Crank, scale, and counter of the wheel', room: 'films', zone: 'Wishlist wheel', files: ['world/objects/WheelObject.ts', 'world/objects/wheelForm.ts'], url: '/?room=films&books=300', context: 'The wheel, because the crank turns it with the small gear on its toothed rim.', parts: ['objects.wheel'], fit: ['objects.wheel.driving'], ground: 'floor', states: [{ name: 'At rest', near: [0.4, 0.86] }],
    motions: [{ name: 'Pulled down and let go', how: 'Pull the crank down, and let it go.', play: (page, step) => pull(page, step, 'crank', { x: 0, y: 45 }) }],
  },
  {
    ...NO_WORDS, id: 'films-lamp', name: 'Orange dome lamp', room: 'films', zone: 'Wall and ceiling', files: ['world/rooms/films/things.ts', 'world/objects/LampObject.ts'], url: ROOM, parts: ['objects.lamp'], ground: 'air',
    states: [{ name: 'Lit or out', near: [0.5, 0.75] }],
    motions: [{ name: 'The chain sways', how: 'Move the pointer to the lamp.', play: hovered('lamp') }, { name: 'Put out', how: 'Pull the cord of the lit lamp.', play: (page) => press(page, 'lamp') }, { name: 'Lit again', how: 'Pull the cord of the lamp that is out.', before: pressed('lamp'), play: (page) => press(page, 'lamp') }],
  },
  {
    ...NO_WORDS, id: 'films-speaker', name: 'Speaker for the sounds', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/SpeakerObject.ts', 'world/rooms/films/forms.ts'], url: ROOM, parts: ['objects.bell'], ground: 'floor',
    states: [{ name: 'At rest' }, { name: 'Under the pointer', pointer: hovered('bell') }], motions: [{ name: 'Switched', how: 'Press the speaker.', play: (page) => press(page, 'bell') }],
  },
  {
    ...NO_WORDS, id: 'films-phone', name: 'Telephone that calls the front desk', room: 'films', zone: 'Cabinet', files: ['world/rooms/films/PhoneObject.ts', 'world/rooms/films/phoneForm.ts', 'world/rooms/films/forms.ts'], url: ROOM, parts: ['objects.deskBell'], ground: 'floor',
    states: [{ name: 'At rest' }, { name: 'Under the pointer', pointer: hovered('desk-call') }], motions: [{ name: 'Calls', how: 'Press the telephone.', keepsView: true, play: (page) => press(page, 'desk-call') }],
  },
  {
    ...NO_WORDS, id: 'films-duster', name: 'Feather duster with a painted handle', room: 'films', zone: 'Wall and ceiling', files: ['world/rooms/films/things.ts', 'world/objects/DusterObject.ts'], url: ROOM, parts: ['objects.duster'], ground: 'wall', states: [{ name: 'On the hook', near: [0.5, 0.7] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-note', name: 'Note on a pin in the wall of the films', room: 'films', zone: 'Wall and ceiling', files: ['world/objects/PaperSigns.ts'], url: ROOM, parts: ['objects.note'], ground: 'wall',
    states: [{ name: 'With a problem', near: [0.4, 0.3], go: async (page) => {
      await failing(page)
      await carriedTo(FILM, 'Goodnight, Velvet Tractor')(page)
    } }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-spare-label', name: 'Spare orange tapes on the wall', room: 'films', zone: 'Wall and ceiling', files: ['world/objects/SpareLabel.ts'], url: ROOM, parts: ['objects.spareLabel'], ground: 'wall', states: [{ name: 'On the nail' }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-old-labels', name: 'Ring with old tapes', room: 'films', zone: 'Wall and ceiling', files: ['world/objects/LabelRing.ts', 'world/objects/ringForm.ts', 'world/objects/ringPlace.ts', 'world/objects/ringPlan.ts', 'world/objects/caseForm.ts', 'world/objects/caseMoves.ts', 'world/objects/tagRing.ts'], url: ROOM, parts: ['objects.oldLabels'], ground: 'wall',
    states: [{ name: 'With one old label', go: removeShelf('Long evenings') }],
    motions: [{ name: 'An old label goes in front of the counter', how: 'Drag the old label over the counter of the lift, down in front of it, and back.', parts: ['objects.oldLabels', ...LIFT], before: removeShelf('Long evenings'), play: pastCounter('old-labels') }],
  },
  {
    ...NO_WORDS, id: 'films-way-sign', name: 'Sign back to the books', room: 'films', zone: 'Wall and ceiling', files: ['world/objects/WaySigns.ts'], url: ROOM, parts: ['objects.waySign.signs.0.board', 'objects.waySign.signs.0.shade'], fit: ['objects.waySign.signs.0.face'], ground: 'wall', states: [{ name: 'On the wall' }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-crate', name: 'Painted crate on the floor', room: 'films', zone: 'Floor', files: ['world/rooms/films/things.ts', 'world/objects/CrateObject.ts', 'world/objects/trapdoor.ts'], url: ROOM, parts: ['objects.crate'], ground: 'floor',
    states: [{ name: 'Empty', near: [0.5, 0.4] }, { name: 'With four cans', items: inCrate(4), near: [0.4, 0.2], go: giveAway(...FOUR_CANS) }, { name: 'With an open floor', url: CRATED_ROOM, items: inCrate(3), ground: 'air', go: pressed('crate-ring') }],
    motions: [
      { name: 'The floor opens', how: 'Pull the ring one time.', url: CRATED_ROOM, items: inCrate(3), ground: 'air', play: (page) => press(page, 'crate-ring') },
      { name: 'The cans fall', how: 'Pull the ring a second time.', url: CRATED_ROOM, items: inCrate(3), ground: 'air', before: pressed('crate-ring'), play: (page) => press(page, 'crate-ring') },
    ],
  },
  {
    ...NO_WORDS, id: 'films-projector', name: 'Projector beside the cabinet', room: 'films', zone: 'Floor', files: ['world/rooms/films/projector.ts', 'world/rooms/films/filmWay.ts', 'world/rooms/films/floorCable.ts', 'world/rooms/films/forms.ts'], url: ROOM, parts: ['piece:projector'], ground: 'floor', states: [{ name: 'At rest', near: [0.5, 0.35] }, { name: 'The glass of the lens', turn: [-62, 6] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-wall', name: 'Sand wall with arches', room: 'films', zone: 'Walls and floors', files: ['world/rooms/films/surfaces.ts', 'world/rooms/films/furniture.ts'], url: ROOM, parts: ['walls', 'objects.crate'], fit: ['walls'], context: 'The crate stands over the trapdoor of the floor.', ground: 'none', isWide: true, turn: [24, 8], states: [{ name: 'At rest', near: [0.3, 0.6] }], motions: [],
  },
  {
    ...NO_WORDS, id: 'films-floor', name: 'Floor of the film room', room: 'films', zone: 'Walls and floors', files: ['world/rooms/films/furniture.ts'], url: ROOM, parts: ['walls', 'objects.crate'], fit: ['piece:floor'], context: 'The wall and the crate. The crate stands over the trapdoor of the floor.', ground: 'none', isWide: true, turn: [-20, 40], states: [{ name: 'At rest', near: [0.3, 0.97] }], motions: [],
  },
  {
    id: 'can-standing', name: 'Film can that stands', room: 'films', zone: 'Cans', files: ['world/films/canGeometry.ts', 'world/films/canForm.ts', 'world/films/canStyle.ts', 'world/films/canShader.ts', 'world/films/paintBand.ts', 'world/films/films.ts'], url: ROOM, parts: [], items: titled(FILM), papers: [], ground: 'floor',
    states: [{ name: 'At rest', near: [0.5, 0.4] }, { name: 'Under the pointer', pointer: hoveredItem(FILM) }],
    motions: [
      { name: 'Lies down', how: 'Right-click the can, or hold it and tap with a second finger.', items: titled('Goodnight, Velvet Tractor'), play: turned(titled('Goodnight, Velvet Tractor')), ends: ['the can on its side', (items) => items.every(({ position }) => position === 'lying')] },
      { name: 'Dropped into the crate', how: 'Drag the can to the crate.', parts: ['objects.crate'], play: async (page, step) => { await drag(page, step, await pointOf(page, FILM), await overCrate(page), 50) }, ends: ['the can in the crate', (items) => items.every(({ board }) => board === 'crate')] },
    ],
  },
  {
    id: 'can-thicknesses', name: 'Three thicknesses of a can', room: 'films', zone: 'Cans', files: ['world/films/canForm.ts', 'world/films/canPlan.ts', 'world/films/copies.ts'], url: '/?room=films&books=300', parts: [], papers: [], ground: 'floor',
    items: neighbors(3, 'cans with three thicknesses', (row) => row.every(({ kind }) => kind === 'FILM') && new Set(row.map(({ thickness }) => thickness)).size === 3), states: [{ name: 'On a board, without the board', near: [0.4, 0.4] }], motions: [],
  },
  {
    id: 'can-row', name: 'Row of cans with rating stickers', room: 'films', zone: 'Cans', files: ['world/films/paintBand.ts', 'world/films/filmText.ts'], url: ROOM, parts: [], papers: [], ground: 'floor',
    items: neighbors(6, 'cans, at least two of them with a rating', (row) => row.every(({ kind }) => kind === 'FILM') && row.filter(({ hasRating }) => hasRating).length >= 2), states: [{ name: 'At rest', near: [0.2, 0.4] }], motions: [],
  },
  {
    id: 'can-lying', name: 'Cans that lie in a stack', room: 'films', zone: 'Cans', files: ['world/books/positions.ts', 'world/films/films.ts'], url: ROOM, parts: [], papers: [], ground: 'floor',
    items: stackOf('FILM', 3), states: [{ name: 'At rest', go: inTurn(...THREE_CANS.map((title) => turnedTimes(titled(title), 1))) }], motions: [],
  },
  {
    id: 'can-front', name: 'Can with its lid to the front', room: 'films', zone: 'Cans', files: ['world/films/canGeometry.ts', 'world/films/filmSheets.ts', 'world/films/filmLabel.ts', 'world/films/filmMarks.ts', 'world/films/handSticker.ts'], url: '/?room=films&turned=1&books=300', parts: [], papers: [], ground: 'floor',
    items: oneWith('film can with its lid to the front', ({ kind, position }) => kind === 'FILM' && position === 'face-out'),
    states: [{ name: 'With its label', near: [0.5, 0.4] }, { name: 'With a rating', url: ROOM, items: titled(SEEN), near: [0.7, 0.75], go: lidToFront }],
    motions: [{ name: 'Comes out and opens', how: 'Turn a can with a rating until its lid is to the front, and press it.', url: ROOM, items: titled(SEEN), parts: ['pulled'], papers: CAN_PAPERS, before: lidToFront, play: pressedItem(SEEN) }],
  },
  {
    id: 'can-open', name: 'Open can', room: 'films', zone: 'Open can', files: ['world/films/OpenFilmItem.ts', 'world/films/HandCan.ts', 'world/films/OpenCan.ts', 'world/films/openCanPose.ts', 'world/films/filmRun.ts', 'world/films/FilmPage.tsx', 'world/films/StillFilmPage.tsx', 'world/films/filmPapers.ts'], url: ROOM, parts: ['pulled'], items: [], papers: CAN_PAPERS, ground: 'air',
    states: [
      { name: 'A film with two reads', turn: [24, 16], near: [0.3, 0.4], go: openCan(SEEN) },
      { name: 'In the crate, only to read', turn: null, url: '/?room=films&crate=4', go: inTurn(pressedInCrate, word('Open it', '.crate-strip')) },
    ],
    motions: [
      { name: 'Comes out and opens', how: 'Press the can.', items: titled(FILM), play: pressedItem(FILM) },
      { name: 'Shuts and goes back', how: 'Press the room beside the can.', items: titled(FILM), before: openCan(FILM), play: pressedBeside },
    ],
  },
  {
    id: 'can-lid', name: 'Lid of the open can', room: 'films', zone: 'Open can', files: ['world/films/OpenCan.ts', 'world/films/canGeometry.ts'], url: ROOM, parts: ['pulled.hand.lidHolder'], items: [], papers: [], ground: 'air', states: [{ name: 'Open', go: openCan(SEEN) }], motions: [],
  },
  {
    id: 'can-reel', name: 'Reel in the open can', room: 'films', zone: 'Open can', files: ['world/films/reelGeometry.ts'], url: ROOM, parts: ['pulled.hand.reel'], items: [], papers: [], ground: 'air', states: [{ name: 'Open', near: [0.5, 0.35], go: openCan(SEEN) }], motions: [],
  },
  {
    id: 'can-leader', name: 'Film leader with the countdown strip', room: 'films', zone: 'Open can', files: ['world/films/leaderGeometry.ts', 'world/films/leaderPath.ts', 'world/films/leaderPicture.ts', 'world/films/filmScript.ts'], url: ROOM, context: 'The reel stands behind it, because the leader comes out of it.',
    parts: ['pulled.can.leader', 'pulled.hand.reel'], items: [], papers: ['.film-leader'], ground: 'air', states: [{ name: 'Not watched', near: [0.45, 0.62], go: openCan(FILM) }, { name: 'Watched', near: [0.45, 0.62], turn: null, go: openCan(SEEN) }],
    motions: [{ name: 'Pulled, and the card with the statuses comes', how: 'Press the leader.', before: openCan(FILM), parts: ['pulled.can.leader', 'pulled.hand.reel', 'paper:.ribbon-card'], papers: ['.film-leader', '.ribbon-card'], play: (page) => page.locator('.film-leader').click() }],
  },
  {
    id: 'can-card', name: 'Print inspection card', room: 'films', zone: 'Open can', files: ['world/films/FilmHead.tsx', 'world/films/FilmPage.tsx', 'world/films/paperClip.ts', 'world/papers/CardLines.tsx', 'world/papers/StillLines.tsx'], url: ROOM, parts: ['pulled.hand.card'], items: [], papers: ['.film-card', '.plate-layer .bookplate', '.note-corner'], ground: 'air', turn: null,
    states: [
      { name: 'With two shows', near: [0.3, 0.3], go: openCan(SEEN) }, { name: 'Not watched', near: [0.3, 0.2], go: openCan(FILM) },
      { name: 'A new line', near: [0.4, 0.4], go: inTurn(openCan(FILM), word('Write a line', '.film-page')) },
    ], motions: [],
  },
  {
    id: 'case-standing', name: 'Travel case of a series', room: 'films', zone: 'Travel case', files: ['world/films/travelCaseGeometry.ts', 'world/films/travelCaseForm.ts', 'world/films/travelCaseShader.ts', 'world/films/paintCase.ts', 'world/films/seriesPrint.ts'], url: ROOM, parts: [], items: CASES, papers: [], ground: 'floor',
    states: [{ name: 'One to five seasons', near: [0.8, 0.4] }, { name: 'Ten seasons', items: oneWith('case with ten seasons', ({ seasons }) => seasons === 10), near: [0.5, 0.4] }, { name: 'Under the pointer', pointer: hoveredItem(SERIES) }],
    motions: [{ name: 'Turns its front to the room', how: 'Right-click the case, or hold it and tap with a second finger.', items: titled(SERIES), play: turned(titled(SERIES)), ends: ['the front of the case to the room', (items) => items.every(({ position }) => position === 'face-out')] }],
  },
  {
    id: 'case-folded', name: 'Folded travel case on the wheel', room: 'films', zone: 'Travel case', files: ['world/films/travelCaseForm.ts', 'world/films/paintCase.ts'], url: ROOM, parts: [], papers: [], ground: 'floor',
    items: oneWith('folded travel case', ({ isFolded }) => isFolded), states: [{ name: 'On the wheel, without the wheel', near: [0.5, 0.4] }],
    motions: [{ name: 'Comes out, gets wide, and opens', how: 'Press the case.', items: titled(WHEEL_CASE), parts: ['pulled'], papers: ['.series-page'], play: pressedItem(WHEEL_CASE) }],
  },
  {
    id: 'films-light-table', name: 'Light table for the part of a poster', room: 'films', zone: 'Light table', files: ['world/rooms/films/table/TableObject.ts', 'world/rooms/films/table/tableForm.ts', 'world/rooms/films/table/tablePlan.ts', 'world/rooms/films/table/roomLightTable.ts'], url: ROOM, parts: [TABLE], items: [], papers: [], ground: 'air',
    states: [
      { name: 'With the poster of a film', turn: [24, 16], near: [0.75, 0.2], go: tableOut },
      { name: 'With a small window', turn: [24, 16], near: [0.5, 0.5], go: inTurn(tableOut, (page) => pullWindow('.light-corner', -40, 60)(page, () => Promise.resolve())) },
      { name: 'Without a picture', near: [0.5, 0.95], go: emptyTable },
      { name: 'With the part for the front of a case', near: [0.5, 0.5], go: inTurn(seriesCard, MOVE_PICTURE, word('Front', '.light-tag')) },
    ],
    motions: [
      { name: 'Comes up through the lift', how: 'Press "Move the picture" on the card of an open can.', parts: [TABLE, 'pulled', TAG_PAPER, ...LIFT], fit: ['objects.lift', 'pulled'], papers: ['.film-page', '.light-tag'], atNight: true, before: openCan('Pigeon Ambassador'), play: MOVE_PICTURE },
      { name: 'Comes to a series', how: 'Press "Move the picture" on the card of the whole series.', parts: [TABLE, 'pulled', TAG_PAPER, ...LIFT], fit: ['objects.lift', 'pulled'], papers: ['.series-page', '.series-card-page', '.light-tag'], before: seriesCard, play: MOVE_PICTURE },
      { name: 'The window gets smaller', how: 'Pull the ivory ball at the corner of the window.', parts: [TABLE, 'pulled', TAG_PAPER], papers: ['.light-tag'], before: tableOut, play: pullWindow('.light-corner', -40, 60) },
      { name: 'The window goes to the part of the front', how: 'Press "Front" on the paper tag.', parts: [TABLE, 'pulled', TAG_PAPER], papers: ['.light-tag'], before: inTurn(seriesCard, MOVE_PICTURE), play: word('Front', '.light-tag') },
      { name: 'Goes home', how: 'Press "Keep it" on the paper tag.', parts: [TABLE, 'pulled', TAG_PAPER, ...LIFT], fit: ['objects.lift', 'pulled'], papers: ['.film-page', '.light-tag'], before: tableOut, play: word('Keep it', '.light-tag') },
    ],
  },
  {
    id: 'light-table-tag', name: 'Paper tag with the words of the light table', room: 'films', zone: 'Light table', files: ['world/films/RoomTablePage.tsx', 'world/films/LightTable.tsx', 'world/films/WithLightTable.tsx'], url: ROOM, parts: [TAG_PAPER], items: [], papers: ['.light-tag'], ground: 'air', turn: null,
    states: [{ name: 'A film', near: [0.5, 0.6], go: tableOut }, { name: 'A film without a picture', near: [0.5, 0.6], go: emptyTable }, { name: 'A series', near: [0.5, 0.3], go: inTurn(seriesCard, MOVE_PICTURE) }], motions: [],
  },
  {
    id: 'case-open', name: 'Open travel case with the cans of the seasons', room: 'films', zone: 'Travel case', files: ['world/films/OpenFilmItem.ts', 'world/films/OpenCase.ts', 'world/films/HandCan.ts', 'world/films/handSticker.ts', 'world/films/seasonCans.ts', 'world/films/caseTags.ts', 'world/films/SeriesPage.tsx'], url: ROOM, parts: ['pulled'], items: [], papers: ['.series-page'], ground: 'air',
    states: [{ name: 'Five seasons', turn: [24, 16], near: [0.4, 0.2], go: openCase(SERIES) }, { name: 'Twenty seasons', turn: [24, 16], near: [0.4, 0.2], go: openCase(LONG_SERIES) }],
    motions: [
      { name: 'Comes out and opens', how: 'Press the case.', items: titled(SERIES), play: pressedItem(SERIES) },
      { name: 'Comes out with its front to the room', how: 'Turn the case with its front to the room, and press it.', items: titled(SERIES), before: turnedTimes(titled(SERIES), 1), play: pressedItem(SERIES) },
      { name: 'Shuts and goes back', how: 'Press the room beside the case.', items: titled(SERIES), before: openCase(SERIES), play: pressedBeside },
      { name: 'Another can comes out', how: 'Press the row of a season on the strip.', before: openCase(SERIES), play: clicked('.strip-rows li:first-child .strip-row') },
    ],
  },
  {
    id: 'case-strip', name: 'Punch strip of the seasons', room: 'films', zone: 'Travel case', files: ['world/films/SeriesStrip.tsx', 'world/films/SeriesTable.tsx', 'world/films/paintStrip.ts', 'world/films/stripGeometry.ts', 'world/films/stripPlan.ts'], url: ROOM, parts: ['pulled.case.table'], items: [], papers: ['.series-page .strip'], ground: 'air', turn: null,
    states: [{ name: 'Five seasons', near: [0.6, 0.4], go: openCase(SERIES) }, { name: 'Twenty seasons', near: [0.6, 0.4], go: openCase(LONG_SERIES) }],
    motions: [{ name: 'The punch makes holes', how: 'Press the ring of an episode.', before: openCase(NEW_SERIES), play: clicked('.strip-rows li:first-child .strip-ring:last-of-type') }],
  },
  {
    id: 'series-card', name: 'Card of a season and of the whole series', room: 'films', zone: 'Travel case', files: ['world/films/SeriesCardPage.tsx', 'world/films/StillSeriesPage.tsx'], url: ROOM, parts: ['pulled.hand.card'], items: [], papers: ['.series-card-page .film-card'], ground: 'air', turn: null,
    states: [{ name: 'A season', near: [0.4, 0.3], go: inTurn(openCase(SERIES), clicked('.series-can')) }, { name: 'The whole series', near: [0.4, 0.3], go: inTurn(openCase(SERIES), clicked('.strip-head')) }],
    motions: [{ name: 'The can of a season opens, and its card comes out', how: 'Press the can beside the case.', parts: ['pulled'], papers: ['.series-page', '.series-card-page'], before: openCase(SERIES), play: clicked('.series-can') }],
  },
  {
    id: 'film-seasons', name: 'Season lines on the card of a series', room: 'films', zone: 'Papers', files: ['world/films/SeasonLines.tsx'], url: ROOM, parts: ['paper:.catalog-card', 'paper:.catalog-results', 'paper:.catalog-guide'], items: [], papers: ['.catalog-card', '.catalog-guide'], ground: 'air', turn: null,
    states: [{ name: 'With three seasons', near: [0.4, 0.4], go: inTurn(pressed('drawer-7'), word('Series', '.catalog-card, .catalog-guide'), word('Seasons…'), word('+ Season'), word('+ Season'), word('+ Season')) }], motions: [],
  },
  {
    id: 'can-friends-label', name: 'Label for friends on the inspection card', room: 'films', zone: 'Open can', files: ['world/films/FilmPicture.tsx', 'world/papers/Bookplate.tsx', 'world/books/Bookplate3D.ts'], url: ROOM, parts: ['pulled.plate'], items: [], papers: ['.plate-layer .bookplate'], ground: 'air', turn: null,
    states: [{ name: 'Friends see this film', go: openCan(FILM) }, { name: 'Only for me', go: inTurn(openCan(FILM), (page) => page.locator('.bookplate').click()) }],
    motions: [{ name: 'Turns over', how: 'Press the label.', before: openCan(FILM), play: (page) => page.locator('.bookplate').click() }],
  },
  {
    id: 'film-catalog', name: 'Catalog cards of the films', room: 'films', zone: 'Papers', files: ['world/films/FilmCatalog.tsx', 'world/papers/GuideCards.tsx', 'world/papers/ResultCards.tsx', 'world/papers/FindSide.tsx'], url: ROOM, parts: ['paper:.catalog-card', 'paper:.catalog-results', 'paper:.catalog-guide'], items: [], papers: ['.catalog-card', '.catalog-results', '.catalog-guide'], ground: 'air', turn: null,
    states: [{ name: 'Find in a drawer', near: [0.4, 0.3], go: pressed('drawer-3') }, { name: 'A card for a new film', near: [0.4, 0.3], go: pressed('drawer-7') }],
    motions: [{ name: 'The card comes out of the drawer', how: 'Press the orange drawer.', parts: ['paper:.catalog-card', 'paper:.catalog-guide', 'objects.drawers'], play: (page) => press(page, 'drawer-7') }],
  },
]
