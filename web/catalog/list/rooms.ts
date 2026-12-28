import { hovered, inTurn, objectOf, press, pressed } from '../drives.ts'
import type { Drive, Motion, WorldElement } from '../types.ts'

const DESK = { room: 'books', zone: 'Front desk', url: '/', items: [], papers: [], ground: 'air' } as const
const FIGURES = ['extras.rooms.figures'] as const
/** A reader with only the books, and one without a room. */
const ONLY_BOOKS = '/?opened=BOOKS'
const NO_ROOM = '/?opened='

/** The room loads the figures while it is at rest. */
const waitForFigures: Drive = (page) => page.waitForFunction(() => window.room.engine.extras.has('rooms'))
const atDesk = inTurn(waitForFigures, pressed('desk-call'))
const atFigures = inTurn(atDesk, pressed('rooms-sign'))
/** The hand takes the film room to the left of the book room. */
const dragOver: Drive = async (page) => {
  const [films, books] = [await objectOf(page, 'rooms-films'), await objectOf(page, 'rooms-books')]
  await page.mouse.move(films.x, films.y)
  await page.mouse.down()
  await page.mouse.move(books.x, books.y, { steps: 20 })
  await page.mouse.up()
}
/** The figures came along the desk, and the question is in front of the reader. */
const asked: Drive = (page) => page.waitForSelector('[data-object="rooms-films"]', { state: 'attached' })
/** The shutter is down for less than a second, so the picture holds it there. */
const shutterDown = (room: 'books' | 'films'): Drive => inTurn(atFigures, (page) => page.evaluate((room) => {
  const side = window.room.engine.extras.get('rooms') as unknown as { cover: { hide: (change: () => Promise<void>, onUp: () => void, look: { room: string; night: number }) => void }; shutter: { run: { isWaiting: boolean } } }
  side.cover.hide(() => new Promise(() => undefined), () => undefined, { room, night: 0 })
}, room), (page) => page.waitForFunction(() => (window.room.engine.extras.get('rooms') as unknown as { shutter: { run: { isWaiting: boolean } } }).shutter.run.isWaiting))

const SHUTTER = { ...DESK, files: ['world/figures/RoomShutter.ts', 'world/figures/ShutterRun.ts', 'world/figures/shutterPicture.ts'], parts: ['extras.rooms.shutter'], ground: 'none', isWide: true, turn: null } as const

/** The room that the reader stands in brings its own shutter (P-285). */
const opens = (room: string, figure: string, url: string): Motion => ({ name: `Comes down and goes up when ${room} opens`, how: `Press the figure of ${room}.`, url, before: atFigures, play: (page) => press(page, figure), parts: ['extras.rooms.shutter', 'objects.desk', ...FIGURES], fit: FIGURES })

/** The figures of the rooms on the front desk, and what happens there when a room opens. */
export const ROOM_FIGURES: readonly WorldElement[] = [
  {
    ...DESK, id: 'desk-figures', name: 'Figures of the rooms on their dark bases', files: ['world/figures/RoomFigures.ts', 'world/figures/RoomsSide.ts', 'world/figures/FigureRow.ts', 'world/figures/figureForms.ts', 'world/figures/figurePicture.ts', 'world/rooms/books/figure.ts', 'world/rooms/films/figure.ts'], parts: ['objects.desk.furniture', ...FIGURES], fit: FIGURES, turn: [32, 20],
    context: 'The desk that they stand on.',
    states: [
      { name: 'Both rooms are open', go: atFigures },
      { name: 'The film room is not open yet', url: ONLY_BOOKS, go: atFigures, near: [0.85, 0.85] },
    ],
    motions: [
      { name: 'The walk to the figures', how: 'Press the sign "Rooms".', before: atDesk, play: (page) => press(page, 'rooms-sign'), parts: ['objects.desk', ...FIGURES, 'extras.rooms.sign'], papers: ['.reader-card'], atNight: true },
      { name: 'The slip "Not open yet" falls off', how: 'Press the figure of the film room.', url: ONLY_BOOKS, before: atFigures, play: (page) => press(page, 'rooms-films'), parts: ['objects.desk.furniture', ...FIGURES, 'extras.rooms.shutter'] },
      { name: 'The figures change their places', how: 'Drag the figure of the film room over the other one.', before: atFigures, play: dragOver, parts: ['objects.desk.furniture', ...FIGURES, 'extras.rooms.shutter'], fit: FIGURES, atNight: true },
    ],
  },
  {
    ...DESK, id: 'desk-first-room', name: 'Question for the first room with the figures', files: ['world/figures/RoomFigures.ts', 'world/figures/FiguresWay.ts', 'world/papers/ReaderCard.tsx'], url: NO_ROOM, parts: ['objects.desk.furniture', 'objects.desk.cards.groups.reader', ...FIGURES], papers: ['.reader-card'], fit: FIGURES, turn: [24, 18],
    context: 'The desk, and the edge of the reader\'s card for the way out. A new reader sees them before the first room opens.',
    states: [{ name: 'In front of the reader', go: asked, near: [0.5, 0.92] }],
    motions: [
      { name: 'The reader signs out', how: 'Press the edge of the card, or pull the card out.', before: asked, play: (page) => page.locator('.reader-card:not(.card-behind) .card-leave').click({ force: true }), atNight: true },
    ],
  },
  {
    ...DESK, id: 'desk-rooms-sign', name: 'Sign "Rooms" on the desk', files: ['world/figures/RoomsSign.ts'], parts: ['objects.desk.furniture', 'extras.rooms.sign'], fit: ['extras.rooms.sign'], turn: [34, 20],
    context: 'The desk that it stands on.',
    states: [{ name: 'Beside the card', go: atDesk }, { name: 'Under the pointer', go: atDesk, pointer: hovered('rooms-sign') }],
    motions: [],
  },
  {
    ...SHUTTER, id: 'desk-shutter-books', name: 'Wooden shutter of the book room behind the desk',
    states: [{ name: 'Down', go: shutterDown('books'), near: [0.5, 0.4], onlyDay: 'The light of the shutter stays as it was when the shutter started.' }],
    motions: [opens('the film room', 'rooms-films', ONLY_BOOKS)],
  },
  {
    ...SHUTTER, id: 'desk-shutter-films', name: 'Red curtain of the film room behind the desk',
    states: [{ name: 'Down', go: shutterDown('films'), near: [0.5, 0.4], onlyDay: 'The light of the curtain stays as it was when the curtain started.' }],
    motions: [opens('the book room', 'rooms-books', '/?opened=VIDEO')],
  },
]
