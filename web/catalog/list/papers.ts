import { clicked, drag, failing, filled, giveAway, hovered, inTurn, labelOf, objectOf, openBook, openLabel, overCrate, pointOf, press, pressed, pressedBeside, pressedInCrate, pressedItem, removeShelf, removeShelves, takePointerAway, word, written } from '../drives.ts'
import { inCrate, neighbors, titled } from '../pick.ts'
import type { Drive, WorldElement } from '../types.ts'

const BOOK = 'Good Omens'
const FLAT = { items: [], ground: 'air', turn: null, room: 'books' } as const
const writeLine: Drive = (page) => page.locator('.page').getByRole('button', { name: 'Write a line' }).click()
const rate: Drive = (page) => page.locator('.page').getByRole('button', { name: '8 of 10', exact: true }).click()
const openStatus: Drive = (page) => page.locator('.page').getByRole('button', { name: /^Status|^No ribbon yet/ }).click()
const moveShelfFails: Drive = async (page) => {
  await failing(page)
  const [from, to] = [await objectOf(page, await labelOf(page, 'Classics')), await objectOf(page, await labelOf(page, 'Other worlds'))]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
}
/** The knob is in the middle, so a press on the middle of the slide changes nothing. */
const pressSlideEnd: Drive = async (page) => {
  const { right, y } = await objectOf(page, 'desk-slide')
  await page.mouse.click(right - 40, y)
}
const crossOut: Drive = inTurn(openBook('Dune'), (page) => page.locator('.page').getByRole('button', { name: /^Change the line of/ }).first().click(), word(/^Cross out/, '.page'))
const openCrossed: Drive = inTurn(crossOut, (page) => page.locator('.page').getByRole('button', { name: /^Crossed out/ }).first().click())

/** The hand pushes the card into the slot there. */
const CARD_EDGE = '.reader-card:not(.card-behind) .card-edge'

const writePassword = (password: string): Drive => (page) => page.locator('.reader-card').getByLabel('Password', { exact: true }).first().fill(password)
const sendPassword = (password: string): Drive => inTurn(writePassword(password), clicked(CARD_EDGE))

/** The strip stands behind the things in the crate. */
const STRIP = ['paper:.crate-strip', 'objects.crate'] as const

/** The papers in the hand of the reader. */
export const PAPERS: readonly WorldElement[] = [
  {
    ...FLAT, id: 'paper-library-card', name: 'Library card in the pocket of the book', zone: 'Papers of a book', files: ['world/papers/LibraryCard.tsx', 'world/papers/CardLines.tsx', 'world/papers/lines.ts'], url: '/', parts: ['pulled.card'], papers: ['.page-card'],
    states: [{ name: 'With two reads', near: [0.3, 0.3], go: openBook('Dune') }, { name: 'Without a read', near: [0.4, 0.2], go: openBook('Hyperion') }, { name: 'Not finished', near: [0.4, 0.5], go: inTurn(openBook('Neuromancer'), word('Not finished? Write why', '.page'), written('Too many wires.')) }], motions: [],
  },
  {
    ...FLAT, id: 'paper-entry', name: 'New line on the library card', zone: 'Papers of a book', files: ['world/papers/EntryForm.tsx', 'world/dates.ts'], url: '/', parts: ['pulled.card'], papers: ['.page-card'],
    states: [{ name: 'Empty', near: [0.4, 0.35], go: inTurn(openBook('Hyperion'), writeLine) }, { name: 'With a rating', near: [0.6, 0.35], go: inTurn(openBook('Hyperion'), writeLine, rate) }],
    motions: [{ name: 'The stamp prints the rating', how: 'Press a number on the ink pad.', before: inTurn(openBook('Hyperion'), writeLine), parts: ['pulled.card', 'paper:.ink-pad', 'stamp'], papers: ['.page-card', '.ink-pad'], play: rate }],
  },
  {
    ...FLAT, id: 'paper-ink-pad', name: 'Ink pad and rating stamp with its brass wheel', zone: 'Papers of a book', files: ['world/papers/InkPad.tsx', 'world/papers/StampTool.ts', 'world/papers/RatingStamp.ts', 'world/papers/RatingWheel.ts', 'world/papers/wheelShape.ts', 'world/papers/stampForm.ts', 'world/papers/padPlace.ts'], url: '/', parts: ['paper:.ink-pad', 'stamp'], papers: ['.ink-pad'],
    states: [{ name: 'Ready', near: [0.8, 0.5], go: inTurn(openBook('Hyperion'), writeLine) }],
    motions: [
      { name: 'The wheel turns to a quarter', atNight: true, how: 'Press the brass wheel.', before: inTurn(openBook('Hyperion'), writeLine), play: clicked('.stamp-wheel') },
      { name: 'Takes ink and prints', atNight: true, how: 'Press a number on the card.', before: inTurn(openBook('Hyperion'), writeLine), parts: ['pulled.card', 'paper:.ink-pad', 'stamp'], papers: ['.page-card', '.ink-pad'], play: rate },
      { name: 'Comes', atNight: true, how: 'Press "Write a line".', before: openBook('Hyperion'), play: writeLine },
    ],
  },
  {
    ...FLAT, id: 'paper-crossed-line', name: 'Crossed-out line and the rubber', zone: 'Papers of a book', files: ['world/papers/CrossedLine.tsx', 'world/papers/PenStrokes.tsx', 'world/papers/crossedLines.ts', 'world/papers/RubberTool.ts', 'world/papers/rubberRows.ts', 'world/papers/rubberForm.ts', 'world/papers/RubberCrumbs.ts', 'world/books/rubbing.ts'], url: '/', parts: ['pulled.card', 'rubber'], papers: ['.page-card'],
    states: [{ name: 'Crossed out', near: [0.4, 0.3], go: crossOut }, { name: 'Open, with the question', near: [0.4, 0.3], go: openCrossed }],
    motions: [{ name: 'The pen crosses a line out', how: 'Open a line, and press "Cross out".', before: inTurn(openBook('Dune'), (page) => page.locator('.page').getByRole('button', { name: /^Change the line of/ }).first().click()), play: word(/^Cross out/, '.page') }, { name: 'The rubber rubs a line out', how: 'Press "Rub it out", and then "Rub all of it out".', before: openCrossed, play: async (page, step) => {
      await word(/^Rub it out/, '.page')(page)
      await step(80)
      await word(/^Rub all of it out/, '.page')(page)
    } }],
  },
  {
    ...FLAT, id: 'paper-private-note', name: 'Private note', zone: 'Papers of a book', files: ['world/papers/PrivateNote.tsx', 'world/books/FoldedNote.ts', 'world/books/noteShape.ts'], url: '/', parts: ['pulled.note'], papers: ['.note-sheet'],
    states: [{ name: 'Unfolded and empty', near: [0.6, 0.12], go: inTurn(openBook('Neuromancer'), clicked('.note-corner')) }, { name: 'With words', near: [0.4, 0.2], go: inTurn(openBook('Neuromancer'), clicked('.note-corner'), written('Lent to a friend in May.')) }],
    motions: [
      { name: 'Comes out and unfolds', atNight: true, how: 'Press the corner of the note in the pocket.', parts: ['pulled.card', 'pulled.note'], papers: ['.page-card', '.note-layer'], before: openBook('Neuromancer'), play: clicked('.note-corner') },
      { name: 'Folds and goes back', atNight: true, how: 'Press "Fold it back".', parts: ['pulled.card', 'pulled.note'], papers: ['.page-card', '.note-layer'], before: inTurn(openBook('Neuromancer'), clicked('.note-corner')), play: word(/^Fold .*back/) },
    ],
  },
  {
    ...FLAT, id: 'paper-bookplate', name: 'Bookplate on the title page', zone: 'Papers of a book', files: ['world/papers/Bookplate.tsx', 'world/papers/BookPicture.tsx', 'world/papers/platePrint.ts', 'world/books/Bookplate3D.ts', 'world/books/plateShape.ts'], url: '/', parts: ['pulled.plate'], papers: ['.plate-layer .bookplate'],
    states: [{ name: 'Friends see this book', go: openBook('Hyperion') }, { name: 'Only for me', go: inTurn(openBook('Hyperion'), clicked('.bookplate')) }],
    motions: [{ name: 'Turns over', how: 'Press the bookplate.', before: openBook('Hyperion'), play: clicked('.bookplate') }],
  },
  {
    ...FLAT, id: 'paper-format', name: 'Format stamp on the title page', zone: 'Papers of a book', files: ['world/papers/FormatStamp.tsx'], url: '/', parts: ['pulled'], papers: ['.page-format'], context: 'The page of the book is its paper.',
    states: [{ name: 'Printed', near: [0.72, 0.64], go: openBook('Hyperion') }, { name: 'The other stamps', near: [0.72, 0.64], go: inTurn(openBook('Hyperion'), clicked('.page-format button:not([hidden])')) }], motions: [],
  },
  {
    ...FLAT, id: 'paper-ribbon', name: 'Ribbon bookmark of the book', zone: 'Papers of a book', files: ['world/books/PulledBook.ts', 'world/books/RibbonSwing.ts', 'world/papers/statusWords.ts', 'world/papers/swatches.ts'], url: '/', parts: ['pulled.tail'], papers: [],
    states: [
      { name: 'Read', parts: ['pulled'], fit: ['pulled.tail'], papers: ['.page', '.plate-layer', '.note-layer'], near: [0.5, 0.92], go: openBook('Foundation') }, { name: 'On the spines', parts: [], items: neighbors(6, 'books with ribbons, Dune first', (row) => row[0]?.title === 'Dune' && row.every(({ hasRibbon }) => hasRibbon)), ground: 'board', turn: [30, 20], near: [0.5, 0.92] },
    ],
    motions: [{ name: 'Falls into the fold', how: 'Press the book.', parts: ['pulled'], items: titled('Foundation'), papers: ['.page', '.plate-layer', '.note-layer'], play: pressedItem('Foundation') }],
  },
  {
    ...FLAT, id: 'paper-ribbon-card', isWide: true, name: 'Ribbon card with the statuses', zone: 'Papers of a book', files: ['world/papers/RibbonCard.tsx', 'world/papers/Ribbons3D.ts', 'world/useNotices.ts'], url: '/', parts: ['paper:.ribbon-card'], papers: ['.ribbon-card'],
    states: [{ name: 'The statuses', near: [0.4, 0.3], go: inTurn(openBook('Foundation'), openStatus) }, { name: 'A status of your own', go: inTurn(openBook('Foundation'), openStatus, word('New ribbon')) }],
    motions: [{ name: 'Comes', how: 'Press the ribbon.', parts: ['paper:.ribbon-card', 'pulled'], papers: ['.ribbon-card', '.page'], before: openBook('Foundation'), play: openStatus }, { name: 'A ribbon is chosen', how: 'Press another status.', before: inTurn(openBook('Foundation'), openStatus), play: word('Reading') }],
  },
  {
    ...FLAT, id: 'paper-label-editor', name: 'Paper label in the hand', zone: 'Papers of the shelves', files: ['world/papers/LabelEditor.tsx', 'world/papers/fitLabel.ts'], url: '/', parts: ['paper:.label-editor'], papers: ['.label-editor'],
    states: [{ name: 'With its name', go: openLabel('Classics') }, { name: 'A new shelf', go: pressed('spare') }],
    motions: [{ name: 'Comes to the reader', how: 'Press the label.', parts: ['paper:.label-editor', 'objects.labels'], play: openLabel('Classics') }, { name: 'Goes back with a new name', how: 'Write the name, and press the wall beside the label.', parts: ['paper:.label-editor', 'objects.labels'], before: inTurn(openLabel('Classics'), filled(/./, 'Old friends', '.label-editor')), play: pressedBeside }],
  },
  {
    ...FLAT, id: 'paper-targets', name: 'List of shelves to choose from', zone: 'Papers of the shelves', files: ['world/papers/Targets.tsx'], url: '/', parts: ['paper:.targets'], papers: ['.targets', '.label-editor'],
    states: [{ name: 'Where the books go', go: inTurn(openLabel('Classics'), word('Take the shelf away')) }], motions: [],
  },
  {
    ...FLAT, isWide: true, id: 'paper-old-labels', name: 'Old labels from near', zone: 'Papers of the shelves', files: ['world/papers/OldLabels.tsx', 'world/objects/LabelRing.ts', 'world/objects/caseForm.ts', 'world/objects/caseMoves.ts', 'world/objects/tagRing.ts', 'world/objects/tornTag.ts', 'world/objects/ringPlan.ts'], url: '/', parts: ['objects.oldLabels'], papers: ['.old-labels'], ground: 'wall',
    states: [
      { name: 'One label', near: [0.45, 0.52], go: inTurn(removeShelf('Ideas'), pressed('old-labels')) },
      { name: 'Five labels', url: '/?books=300', go: inTurn(removeShelves(5), pressed('old-labels')) },
      { name: 'Ten labels', url: '/?books=300', go: inTurn(removeShelves(10), pressed('old-labels')) },
      { name: 'The question before a tear', go: inTurn(removeShelf('Ideas'), pressed('old-labels'), word('Throw it away')) },
    ],
    motions: [
      { name: 'The reader goes near', how: 'Press the ring.', before: removeShelf('Ideas'), play: (page) => press(page, 'old-labels') },
      { name: 'Another label is chosen', how: 'Press the name of the first label.', url: '/?books=300', before: inTurn(removeShelves(3), pressed('old-labels')), play: (page) => page.locator('button.old-label').first().click() },
      { name: 'Torn', atNight: true, how: 'Press "Throw it away", and then "Tear it up".', url: '/?books=300', before: inTurn(removeShelves(3), pressed('old-labels'), word('Throw it away')), play: word('Tear it up') },
      { name: 'Hung up again', how: 'Press "Hang it up again".', parts: ['objects.oldLabels', 'objects.labels', 'piece:bookcase', 'piece:bookcase boards'], before: inTurn(removeShelf('Ideas'), pressed('old-labels')), play: word('Hang it up again') },
    ],
  },
  {
    ...FLAT, id: 'paper-crate-strip', isWide: true, name: 'Strip of paper at the crate', zone: 'Papers of the room', files: ['world/papers/CrateStrip.tsx', 'world/papers/stripRect.ts'], url: '/?crate=4', parts: ['paper:.crate-strip'], papers: ['.crate-strip'],
    states: [{ name: 'About one book', go: pressedInCrate }, { name: 'Above the open floor', go: pressed('crate-ring') }, { name: 'About a change that failed', go: inTurn(failing, giveAway(BOOK)) }],
    motions: [
      { name: 'Comes', how: 'Press a book in the crate.', parts: STRIP, items: inCrate(4), play: pressedInCrate },
      { name: 'Says that a change failed', how: 'Drop a book into the crate. The library can\'t save it.', parts: STRIP, items: titled(BOOK), before: failing, play: async (page, step) => { await drag(page, step, await pointOf(page, BOOK), await overCrate(page), 50) } },
      { name: 'Goes back', how: 'Press the wall.', parts: STRIP, items: inCrate(4), before: pressedInCrate, play: pressedBeside },
      { name: 'The floor shuts', how: 'Press "Close the floor".', parts: STRIP, items: inCrate(4), before: pressed('crate-ring'), play: word('Close the floor', '.crate-strip') },
      { name: 'Comes from behind cans and a case', how: 'Press a can in the crate.', url: '/?room=films&crate=4', parts: STRIP, items: inCrate(3), play: pressedInCrate },
      { name: 'Goes back behind cans and a case', how: 'Press the wall.', url: '/?room=films&crate=4', parts: STRIP, items: inCrate(3), before: pressedInCrate, play: pressedBeside },
    ],
  },
  {
    ...FLAT, id: 'paper-problem-slip', isWide: true, name: 'Paper slip with a problem', zone: 'Papers of the room', files: ['world/papers/ProblemSlip.tsx', 'world/papers/slipRect.ts', 'world/useProblem.ts'], url: '/', parts: ['paper:.slip'], papers: ['.slip'],
    states: [{ name: 'A change that failed', go: moveShelfFails }], motions: [{ name: 'Comes', how: 'A change fails.', play: moveShelfFails }],
  },
  {
    ...FLAT, id: 'paper-find-card', name: 'Index card: find a book', zone: 'Papers of the catalog', files: ['world/papers/CatalogCard.tsx', 'world/papers/IndexCard.tsx', 'world/papers/CardSheet3D.ts', 'world/papers/CardPile.ts', 'world/papers/FindSide.tsx', 'world/papers/ResultCards.tsx', 'world/papers/GuideCards.tsx'], url: '/', parts: ['paper:.catalog-card', 'paper:.catalog-results', 'paper:.catalog-guide'], papers: ['.catalog-card', '.catalog-results', '.catalog-guide'],
    states: [{ name: 'Empty', near: [0.3, 0.2], go: pressed('drawer-2') }, { name: 'With found cards', near: [0.4, 0.4], go: inTurn(pressed('drawer-2'), filled('ISBN, title, or author', 'the', '.catalog-card')) }],
    motions: [{ name: 'Comes out of the drawer', how: 'Press a drawer.', parts: ['paper:.catalog-card', 'paper:.catalog-guide', 'objects.drawers'], play: (page) => press(page, 'drawer-2') }],
  },
  {
    ...FLAT, id: 'paper-hand-card', name: 'Index card: write a book by hand', zone: 'Papers of the catalog', files: ['world/papers/HandSide.tsx', 'world/papers/HandActions.tsx', 'world/papers/HandParts.tsx', 'world/papers/CoverPrint.tsx'], url: '/', parts: ['paper:.catalog-card'], papers: ['.catalog-card'],
    states: [{ name: 'Front side', near: [0.4, 0.4], go: inTurn(pressed('drawer-2'), word('By hand')) }],
    motions: [{ name: 'Turns to the other side', how: 'Press "Turn the card".', before: inTurn(pressed('drawer-2'), word('By hand')), play: (page) => page.locator('.catalog-card:not([inert])').getByRole('button', { name: /Turn/ }).first().click() }],
  },
  {
    ...FLAT, id: 'paper-list-card', name: 'Index card: a list of ISBNs', zone: 'Papers of the catalog', files: ['world/papers/ListSide.tsx'], url: '/', parts: ['paper:.catalog-card'], papers: ['.catalog-card'], states: [{ name: 'Empty', near: [0.4, 0.4], go: inTurn(pressed('drawer-2'), word('A list')) }], motions: [],
  },
  {
    ...FLAT, id: 'desk', name: 'Front desk', zone: 'Front desk', files: ['world/objects/DeskObject.ts', 'world/objects/deskForm.ts', 'world/objects/deskPaints.ts', 'world/deskPlan.ts', 'world/useDesk.ts'], url: '/', parts: ['objects.desk.furniture', 'objects.desk.drawer'], fit: ['objects.desk.furniture'], papers: ['.reader-card'], ground: 'air', turn: [26, 22], isWide: true,
    states: [{ name: 'In front of the reader', near: [0.3, 0.47], go: pressed('desk-call') }], motions: [],
  },
  {
    ...FLAT, id: 'desk-drawer', name: 'Drawer of the desk with the bell, the felt cap, and the brass slide', zone: 'Front desk', files: ['world/objects/DeskObject.ts', 'world/objects/feltCap.ts', 'world/papers/DrawerList.tsx'], url: '/', parts: ['objects.desk'], fit: ['objects.desk.drawer', 'objects.desk.cap', 'objects.desk.knob', 'objects.desk.inside'], context: 'The desk that carries it.', papers: ['.drawer-list'], ground: 'air',
    states: [{ name: 'Open', near: [0.35, 0.5], turn: [28, 34], go: pressed('desk-call', 'desk-drawer') }],
    motions: [
      { name: 'Opens', how: 'Press the drawer.', before: pressed('desk-call'), play: (page) => press(page, 'desk-drawer'), parts: ['objects.desk'], papers: ['.drawer-list', '.reader-card'] },
      { name: 'The cap goes on the bell', how: 'Press the bell in the drawer.', before: pressed('desk-call', 'desk-drawer'), play: (page) => press(page, 'desk-bell') },
      { name: 'The knob goes to another notch', how: 'Press the end of the slide.', before: pressed('desk-call', 'desk-drawer'), play: pressSlideEnd },
    ],
  },
  {
    ...FLAT, id: 'desk-reader-card', name: "Reader's card in the slot of the desk", zone: 'Front desk', files: ['world/papers/ReaderCard.tsx', 'world/papers/DeskPaper.tsx', 'world/objects/DeskCards.ts', 'world/objects/Exchange.ts'], url: '/?signedOut=1&registration=INVITE', parts: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new', 'objects.desk.cards.shades', 'objects.desk.furniture'], fit: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new'], context: 'The desk with the slot.', papers: ['.reader-card'], ground: 'air',
    states: [
      { name: 'Signed out', near: [0.4, 0.4], onlyDay: 'Without a session, the lamp has no cord to pull.' }, { name: 'Signed in', url: '/', go: inTurn(pressed('desk-call'), takePointerAway) },
      { name: 'Refused', onlyDay: 'Without a session, the lamp has no cord to pull.', go: clicked(CARD_EDGE) }, { name: 'New reader', onlyDay: 'Without a session, the lamp has no cord to pull.', go: word('New reader: pull the blank card forward') },
    ],
    motions: [{ name: 'The blank card comes forward', how: 'Press the tab of the card behind.', parts: ['objects.desk'], fit: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new'], play: async (page, step) => {
      await word('New reader: pull the blank card forward')(page)
      await step(1)
      await page.mouse.move(12, 320)
    } }, { name: 'The card goes into the slot', how: 'Write the name and the password, and push the card down into the slot. A press on its upper edge does it too.', parts: ['objects.desk'], fit: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new'], before: async (page) => {
      await page.locator('.reader-card').getByLabel('User name', { exact: true }).first().fill('reader')
      await page.locator('.reader-card').getByLabel('Password', { exact: true }).first().fill('art-library-demo')
    }, play: async (page, step) => {
      const box = await page.locator(CARD_EDGE).boundingBox()
      if (!box) throw new Error('The card has no upper edge.')
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await drag(page, step, from, { x: from.x, y: from.y + 90 }, 30)
    } }, { name: 'The card comes back with other words', how: 'Press the line with the password on your own card.', url: '/', parts: ['objects.desk'], fit: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new'], before: inTurn(pressed('desk-call'), takePointerAway), play: word('Write a new password') }],
  },
  {
    ...FLAT, id: 'desk-password-card', name: 'Card for a new password', zone: 'Front desk', files: ['world/papers/NewPasswordCard.tsx', 'world/papers/cardParts.tsx', 'world/papers/useHand.ts', 'world/useNewPassword.ts'], url: '/?signedOut=1&newPassword=reader', parts: ['objects.desk.cards.groups.new', 'objects.desk.cards.shades', 'objects.desk.furniture'], fit: ['objects.desk.cards.groups.new'], context: 'The desk with the slot.', papers: ['.reader-card'], ground: 'air',
    states: [
      { name: 'Empty', near: [0.4, 0.4], onlyDay: 'Without a session, the lamp has no cord to pull.' },
      { name: 'Too short', onlyDay: 'Without a session, the lamp has no cord to pull.', go: sendPassword('short') },
      { name: 'The link has no effect', url: '/?signedOut=1&newPassword=nobody', onlyDay: 'Without a session, the lamp has no cord to pull.', go: sendPassword('a new long password') },
    ],
    motions: [{ name: 'Goes into the slot, and the card of the reader comes', how: 'Write a password and push the card down into the slot. A press on its upper edge does it too.', parts: ['objects.desk'], fit: ['objects.desk.cards.groups.reader', 'objects.desk.cards.groups.new'], before: writePassword('a new long password'), play: clicked(CARD_EDGE) }],
  },
  {
    ...FLAT, id: 'desk-bell', name: 'Bell on the bookcase with the card "Front desk"', zone: 'Bookcase', files: ['world/objects/DeskBell.ts', 'world/objects/bellForm.ts'], url: '/', parts: ['objects.deskBell', 'piece:bookcase', 'piece:bookcase boards'], fit: ['objects.deskBell'], context: 'The bookcase that it stands on.', papers: [], ground: 'wall', turn: [34, 20],
    states: [{ name: 'At rest' }, { name: 'Under the pointer', pointer: hovered('desk-call') }], motions: [{ name: 'Rings', how: 'Press the bell.', keepsView: true, atNight: true, play: (page) => press(page, 'desk-call') }],
  },
]
