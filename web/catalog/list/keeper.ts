import type { Page } from '@playwright/test'
import { hovered, inTurn, press, pressed } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'
import { passHour } from '../../scale/passHour.ts'

const DESK = { room: 'books', zone: 'Front desk', url: '/', items: [], papers: [], ground: 'air' } as const
const BOARD = ['extras.keeper.key.board'] as const
/** The desk, the card, and the key, for the motions that need them all. */
/** One mesh has the ledger and the wooden bodies of the signal box and of the key cabinet. Without the two others, both stand there empty. */
const LEDGER = ['extras.keeper.ledger', 'extras.keeper.box', 'extras.keeper.cabinet'] as const
const ON_DESK = { parts: ['objects.desk', 'extras.keeper'], papers: ['.reader-card'] } as const

/** The account of the demo is an administrator. The room loads the objects of the keeper's side while it is at rest. */
const waitForKey: Drive = (page) => page.waitForFunction(() => window.room.engine.extras.has('keeper'))
const atDesk = inTurn(waitForKey, pressed('desk-call'))
const atKeeper = inTurn(atDesk, pressed('keeper-key'))
/** The demo has one account, and it is an administrator. The product tells the room in the same way that the role is gone. The lamp stays on. */
const loseRole: Drive = (page) => page.evaluate(() => {
  const keeper = window.room.engine.extras.get('keeper') as unknown as { onGone: () => void; update: (state: { isKeeper: boolean; isAtKeeper: boolean; tag: string }) => void }
  const update = keeper.update.bind(keeper)
  // The account of the demo keeps its role. So the page must not hear that the board is gone, or it makes a new one, and it must not give the role back.
  keeper.onGone = () => undefined
  keeper.update = () => { update({ isKeeper: false, isAtKeeper: false, tag: 'NOTHING' }) }
  keeper.update({ isKeeper: false, isAtKeeper: false, tag: 'NOTHING' })
})
/** `loseRole` keeps the hidden board as the guest of the desk. In the product it leaves then, and the weight draws the empty hook to its wheel. */
const letBoardLeave: Drive = (page) => page.evaluate(() => {
  const { desk } = window.room.engine.objects
  ;(desk as unknown as { guests: Set<unknown> }).guests.clear()
  desk.releaseRail()
  desk.start()
})
/** The demo has no refused key and no wrong proxy, so the tag gets these words directly. The product prints them. */
const withTag = (tag: 'KEY_REFUSED' | 'PROXY_PROBLEM'): Drive => inTurn(atDesk, (page: Page) => page.evaluate((tag) => {
  ;(window.room.engine.extras.get('keeper') as unknown as { key: { tag: { setTag: (tag: string) => void } } }).key.tag.setTag(tag)
}, tag))

/** The sign can turn after the page knows its mode. The demo starts with "everybody". */
const atSign = inTurn(atKeeper, (page) => page.waitForSelector('[data-object="keeper-sign-right"]', { state: 'attached' }))
/** Presses a word on the slip at the sign. */
const onSlip = (word: string): Drive => (page) => page.click(`.sign-slip button:text-is("${word}")`)

/** Near the signal box. The lever is there after the first answer of the server. */
const nearBox = inTurn(atKeeper, pressed('keeper-signal-box'), (page) => page.waitForSelector('.signal-box[data-still="true"]'))
/** The middle of the lever's place is "Listed". */
const moveLever: Drive = (page) => page.click('.signal-box-lever')
const turnCrank: Drive = (page) => page.click('.signal-box-crank')
/** After the test, the box prints the strip. */
const tested = inTurn(nearBox, turnCrank, (page) => page.waitForSelector('.signal-box-paper:has-text("Read the strip")'))
/** Presses the end of a paper that hangs out of the box. */
const takePaper = (name: 'RULES' | 'STRIP' | 'KNOWN'): Drive => (page) => page.click(`.signal-box-paper[data-paper="${name}"]`)
const readStrip = takePaper('STRIP')
const writeRule = (pattern: string): Drive => async (page) => {
  await page.fill('.box-lists section:first-child input', pattern)
  await page.click('.box-lists section:first-child button:text-is("Write")')
}
const ruleThere: Drive = (page) => page.waitForSelector('.box-rule button')
const onBoxSlip = (word: string): Drive => (page) => page.click(`.box-slip button:text-is("${word}")`)

/** The key in use and its copy, in parts of the picture. */
const KEYS = [0.32, 0.44] as const
/** Near the key cabinet, with its door open. */
const nearCabinet = inTurn(atKeeper, pressed('keeper-cabinet'), (page) => page.waitForSelector('.signal-box[data-still="true"] [data-part="IN_USE"]'))
const onHook = (part: 'IN_USE' | 'COPY' | 'NEXT' | 'DOCUMENT'): Drive => (page) => page.click(`[data-part="${part}"]`)
const copied = inTurn(nearCabinet, onHook('COPY'), onBoxSlip('I have the copy'), (page) => page.waitForSelector('[data-part="COPY"]', { state: 'detached' }))
/** The demo never has these states, so the cabinet gets them directly. */
const withKey = (look: { nextId: string | null; isRefused: boolean }): Drive => inTurn(nearCabinet, (page) => page.evaluate(({ nextId, isRefused }) => {
  ;(window.room.engine.extras.get('keeper') as unknown as { showCabinet: (look: object) => void }).showCabinet({ key: { id: 'abcdefghijklmnopqrstuvwxyz', hasCopy: true, nextId }, isRefused, offered: null, isDocumentInHand: false })
}, look))

const openLedger: Drive = inTurn(atKeeper, pressed('keeper-ledger'), (page) => page.waitForSelector('.ledger[data-open="true"]'))
/** A word at the foot of the pages. */
const inFoot = (word: string): Drive => (page) => page.click(`.ledger-side:not([inert]) .ledger-foot button:text-is("${word}")`)
/** Readers with many first letters, and three open invites. */
const NAMED = '/?names=1&invites=3'
const onTab = (name: string): Drive => (page) => page.getByRole('button', { name, exact: true }).click()
const inHand: Drive = (page) => page.waitForSelector('.ledger-card-words:not([inert])')
/** Calls the strip of a reader. The film of a motion holds the clock, so it can't wait for the end of the way. */
const callStrip = (user: string): Drive => (page) => page.click(`.ledger-side:not([inert]) [aria-label^="${user}, "]`)
/** Takes the strip of a reader out of its slits. */
const takeStrip = (user: string): Drive => inTurn(callStrip(user), inHand)
/** Calls the first slip of an open invite. */
const callInvite: Drive = (page) => page.click('.ledger-side:not([inert]) [aria-label^="Open invite, "]')
const takeInvite = inTurn(callInvite, inHand)
/** Presses a word on the strip in the hand. */
const onStrip = (word: string): Drive => (page) => page.click(`.ledger-card-words:not([inert]) .ledger-card-ways button:text-is("${word}")`)
/** Presses a word on the sheet of the envelope. */
const onSheet = (word: string): Drive => (page) => page.click(`.envelope-sheet:not([inert]) button:text-is("${word}")`)
/** The page keeps a copied link for itself, so the clipboard of the computer stays as it is. */
const keepClipboard: Drive = (page) => page.evaluate(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } })
})
const blankEnvelope = inTurn(openLedger, takeStrip('reader18'), onStrip('New password'))
const copiedLink = inTurn(blankEnvelope, keepClipboard, onSheet('Write the link'), onSheet('Copy'))
const sealedEnvelope = inTurn(copiedLink, onSheet('Seal it'))
const askedToTear = inTurn(sealedEnvelope, onStrip('Cancel the link'))
const IN_HAND = { parts: LEDGER, papers: ['.ledger'] } as const
const SHEET_FILES = ['world/keeper/papers/StripSheet.tsx', 'world/keeper/papers/useStripStage.ts', 'world/keeper/papers/FoldedStrip.ts', 'world/keeper/papers/stripForm.ts', 'world/keeper/papers/stripWords.ts']
const STRIP_FILES = ['world/keeper/papers/StripInHand.tsx', ...SHEET_FILES, 'world/friends/InkBox.tsx']

/** The keeper's side of the front desk. Only an administrator has it. */
export const KEEPER: readonly WorldElement[] = [
  {
    ...DESK, id: 'desk-key', name: 'Brass key on its hook and felt board', files: ['world/keeper/BrassKey.ts', 'world/keeper/KeyBoard.ts', 'world/keeper/keyForm.ts', 'world/keeper/boardForm.ts'], parts: ['objects.desk.furniture', ...BOARD], fit: BOARD, turn: [36, 22],
    context: 'The desk with the rail that the board runs on. Only an administrator has the board. The paper tag hangs beside the key and goes with it, and it is an element of its own.',
    states: [{ name: 'On the hook', go: atDesk }],
    motions: [
      { name: 'The key answers the pointer', how: 'Move the pointer to the key.', before: atDesk, play: hovered('keeper-key') },
      { name: 'Comes with the desk', how: 'Press the bell "Front desk".', before: waitForKey, play: (page) => press(page, 'desk-call'), ...ON_DESK, parts: [...ON_DESK.parts, 'objects.deskBell'] },
      { name: 'Goes out of the view', how: 'The account is no administrator any more.', before: atDesk, play: loseRole, ...ON_DESK },
    ],
  },
  {
    ...DESK, id: 'desk-rail', name: 'Rail of the desk with its cord, its pulley, and its catch', files: ['world/objects/RailRun.ts', 'world/objects/railForm.ts', 'world/objects/DeskWalk.ts'], parts: ['objects.desk.furniture', ...BOARD], turn: [30, 24],
    context: 'Each desk has the rail, the cord, and the catch. Only the desk of an administrator has the board that runs on the rail.',
    states: [
      { name: 'The catch holds the board beside the card', fit: ['objects.desk.rail.pieces.tooth', 'extras.keeper.key.board.group'], near: [0.12, 0.96], go: atDesk },
      { name: 'The cord goes over the wheel and down', fit: ['objects.desk.rail.pieces.wheel', 'extras.keeper.key.board.group'], near: [0.08, 0.93], go: atKeeper },
      { name: 'A desk without the board: the empty hook is at the wheel', fit: ['objects.desk.rail.pieces.wheel', 'objects.desk.rail.pieces.hook'], go: inTurn(atDesk, loseRole, letBoardLeave) },
    ],
    motions: [
      { name: 'The catch lets the board go', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), fit: ['extras.keeper.key.board.group'] },
      { name: 'The reader draws the board back into the catch', how: 'Press the brass key again.', before: atKeeper, play: (page) => press(page, 'keeper-key'), fit: ['extras.keeper.key.board.group'] },
    ],
  },
  {
    ...DESK, id: 'desk-key-tag', name: 'Paper tag of the brass key', files: ['world/keeper/KeyTagPaper.ts', 'world/keeper/refusedStamp.ts', 'world/keeper/words.ts', 'world/keeper/boardForm.ts'], parts: ['extras.keeper.key.tag'], turn: [36, 22],
    states: [
      { name: "The way to the keeper's side", go: atDesk }, { name: 'No copy of the key', url: '/?domain=1', go: atDesk },
      { name: 'The key is refused', go: withTag('KEY_REFUSED') }, { name: 'A problem with the proxy', go: withTag('PROXY_PROBLEM') },
    ],
    motions: [],
  },
  {
    ...DESK, id: 'desk-keeper-side', name: "Keeper's side of the desk with the key board", files: ['world/keeper/KeeperSide.ts', 'world/keeper/keeperPlan.ts', 'world/objects/DeskWalk.ts'], parts: ['objects.desk.furniture', ...BOARD], turn: [26, 22], isWide: true,
    states: [{ name: 'In front of the reader', near: [0.826, 0.22], go: atKeeper }],
    motions: [
      { name: 'The walk along the desk', how: 'Press the brass key.', before: atDesk, play: (page) => press(page, 'keeper-key'), ...ON_DESK, atNight: true },
      { name: 'The walk back to the card', how: 'Press the brass key again.', before: atKeeper, play: (page) => press(page, 'keeper-key'), ...ON_DESK },
    ],
  },
  {
    ...DESK, id: 'desk-ledger', name: 'Ledger "Readers" on its stand', files: ['world/keeper/Ledger.ts', 'world/keeper/ledgerForm.ts', 'world/keeper/ledgerPlan.ts', 'world/keeper/ledgerWay.ts'], parts: ['objects.desk.furniture', ...LEDGER], fit: ['extras.keeper.ledger.book', 'piece:ledger stand'], turn: [30, 24],
    context: 'The desk that it stands on. Only an administrator has the ledger.',
    states: [{ name: 'Closed on its stand', go: atKeeper }],
    motions: [
      { name: 'Comes to the reader and opens', how: 'Press the ledger.', before: atKeeper, play: (page) => press(page, 'keeper-ledger'), ...IN_HAND, atNight: true },
      { name: 'Closes and goes back to its stand', how: 'Press "Close".', before: openLedger, play: inFoot('Close'), ...IN_HAND },
    ],
  },
  {
    ...DESK, id: 'desk-envelope-rack', name: 'Rack with blank envelopes, sealing wax, and a stamp', files: ['world/keeper/rackForm.ts', 'world/keeper/Ledger.ts'], parts: ['objects.desk.furniture', ...LEDGER], fit: ['piece:envelope rack'], turn: [30, 24],
    context: 'The desk that it stands on, and the ledger beside it. Only an administrator has the rack.',
    states: [{ name: 'With all its envelopes', go: atKeeper }],
    motions: [],
  },
  {
    ...DESK, id: 'desk-new-readers', name: 'Sign "New readers" on its brass arm', files: ['world/keeper/NewReadersSign.ts', 'world/keeper/signForm.ts', 'world/keeper/signTurn.ts'], parts: ['objects.desk.furniture', ...LEDGER, 'extras.keeper.sign'], fit: ['extras.keeper.sign'], turn: [30, 24],
    context: 'The desk that it stands on, with the rack in front of it. Only an administrator has the sign.',
    states: [
      { name: 'Everybody', go: atSign },
      { name: 'Halfway to "with an invite"', go: inTurn(atSign, pressed('keeper-sign-right')) },
    ],
    motions: [
      { name: 'Turns halfway, with an edge to the reader', how: 'Press the right half of the sign.', before: atSign, play: (page) => press(page, 'keeper-sign-right'), atNight: true },
      { name: 'Turns to its next side', how: 'Press "Turn the sign".', before: inTurn(atSign, pressed('keeper-sign-right')), play: onSlip('Turn the sign') },
      { name: 'Turns back', how: 'Press "Turn it back".', before: inTurn(atSign, pressed('keeper-sign-right')), play: onSlip('Turn it back') },
    ],
  },
  {
    ...DESK, id: 'desk-library-card', isWide: true, name: 'Card of the library in its block', files: ['world/keeper/LibraryCard.ts', 'world/keeper/libraryCardForm.ts', 'world/keeper/libraryCardText.ts', 'world/keeper/papers/LibraryCardInHand.tsx', 'world/keeper/papers/libraryCardPlace.ts'], url: '/?domain=1', parts: ['objects.desk.furniture', ...LEDGER, 'extras.keeper.sign', 'extras.keeper.card', 'paper:.library-card'], papers: ['.library-card'],
    context: 'The sign in front of it, and the ledger beside it. Only an administrator has the card.',
    states: [
      { name: 'In its block', fit: ['extras.keeper.card.mesh'], go: atSign },
      { name: 'In the hand', go: inTurn(atSign, pressed('keeper-library-card')) },
      { name: 'In the hand, without a domain', url: '/', go: inTurn(atSign, pressed('keeper-library-card')) },
    ],
    motions: [
      { name: 'Comes over the ledger to the reader', how: 'Press the card.', before: atSign, play: (page) => press(page, 'keeper-library-card'), atNight: true },
      { name: 'Goes back into its block', how: 'Press "Put back".', before: inTurn(atSign, pressed('keeper-library-card')), play: (page) => page.click('.library-card button:text-is("Put back")') },
    ],
  },
  {
    ...DESK, id: 'desk-new-readers-slip', isWide: true, name: 'Slip at the sign "New readers"', files: ['world/keeper/papers/NewReadersSlip.tsx', 'world/keeper/papers/signSlipPlace.ts'], parts: ['paper:.sign-slip'], papers: ['.sign-slip'],
    states: [
      { name: 'Before "with an invite"', go: inTurn(atSign, pressed('keeper-sign-right')) },
      { name: 'Before "nobody now"', go: inTurn(atSign, pressed('keeper-sign-left')) },
    ],
    motions: [],
  },
  {
    ...DESK, id: 'desk-signal-box', isWide: true, name: 'Signal box "Other libraries"', files: ['world/keeper/box/SignalBox.ts', 'world/keeper/box/boxForm.ts', 'world/keeper/box/boxPlan.ts', 'world/keeper/box/MovingParts.ts', 'world/keeper/box/facePicture.ts', 'world/keeper/box/lensPicture.ts', 'world/keeper/box/tongueForm.ts', 'world/keeper/box/clothForm.ts'], url: '/?domain=1', parts: ['objects.desk.furniture', ...LEDGER], fit: ['extras.keeper.box'], turn: [24, 18],
    context: 'The desk that it stands on, with the closed ledger in front of it. Only an administrator has the box.',
    states: [
      { name: 'At "All", before a test', go: nearBox },
      { name: 'Halfway to "Listed", with the open guard', go: inTurn(nearBox, moveLever) },
      { name: 'After a test', go: tested },
      { name: 'After a test with only faults', url: '/?domain=1&selfTest=FAILED', go: tested },
      { name: 'Without an address: a pin locks the guard', url: '/', go: nearBox },
      { name: "Covered, because the contact service doesn't answer", fit: ['extras.keeper.cabinet', 'extras.keeper.box'], url: '/?domain=1&contactFails=1', go: atKeeper },
    ],
    motions: [
      { name: 'The guard opens, and the lever goes halfway', how: 'Press "Listed" beside the lever.', before: nearBox, play: moveLever, atNight: true },
      { name: 'The lever goes to its new position, and the guard closes', how: 'Press "Move the lever".', before: inTurn(nearBox, moveLever), play: onBoxSlip('Move the lever') },
      { name: 'The crank turns, the lamps light up, and the strip comes out', how: 'Press the crank.', before: nearBox, play: turnCrank, atNight: true },
      { name: 'The desk comes to the reader', how: 'Press the signal box.', before: atKeeper, play: (page) => press(page, 'keeper-signal-box'), ...ON_DESK },
      { name: 'The desk goes back', how: 'Press the room beside the box.', before: nearBox, play: (page) => page.mouse.click(8, 8), ...ON_DESK },
      { name: 'The cloth goes up', how: 'Press "Try again" when the service answers.', url: '/?domain=1&contactFails=1', before: inTurn(atKeeper, pressed('keeper-signal-box'), (page) => page.evaluate(() => { window.room.failContact(false) })), play: onBoxSlip('Try again') },
    ],
  },
  {
    ...DESK, id: 'desk-signal-box-papers', isWide: true, name: 'Slip, printed strip, and lists of the signal box', files: ['world/keeper/box/BoxSlip.tsx', 'world/keeper/box/BoxPaper.tsx', 'world/keeper/box/BoxStrip.tsx', 'world/keeper/box/BoxRules.tsx', 'world/keeper/box/BoxKnown.tsx', 'world/keeper/box/boxPapersPlace.ts'], url: '/?domain=1', parts: ['objects.desk.furniture', ...LEDGER, 'paper:.box-slip', 'paper:.box-strip'], fit: ['paper:.box-slip', 'paper:.box-strip'], papers: ['.box-slip', '.box-strip'],
    context: 'The signal box behind them.',
    states: [
      { name: 'Slip before "Listed"', go: inTurn(nearBox, moveLever) },
      { name: 'Slip without an address', url: '/', go: inTurn(nearBox, turnCrank) },
      { name: 'Strip in the hand', go: inTurn(tested, readStrip) },
      { name: 'Strip with the four steps for a new address', go: inTurn(nearBox, readStrip) },
      { name: 'Block and allow, with one blocked library', go: inTurn(nearBox, takePaper('RULES'), writeRule('*.b.example'), ruleThere) },
      { name: 'Block and allow, after a word that is no domain', go: inTurn(nearBox, takePaper('RULES'), writeRule('no domain')) },
      { name: 'Known libraries', url: '/?friends=6', go: inTurn(nearBox, takePaper('KNOWN')) },
      { name: 'Strip with ten faults', url: '/?domain=1&selfTest=FAILED', go: inTurn(tested, readStrip) },
    ],
    motions: [
      { name: 'The strip comes to the reader', how: 'Press the end of the strip.', before: tested, play: readStrip, atNight: true },
      { name: 'The strip goes back', how: 'Press "Put back".', before: inTurn(tested, readStrip), play: (page) => page.click('.box-strip button:text-is("Put back")') },
      { name: 'The pen writes a line into a list', how: 'Write a domain, and press "Write".', before: inTurn(nearBox, takePaper('RULES'), (page) => page.fill('.box-lists section:first-child input', '*.b.example')), play: (page) => page.click('.box-lists section:first-child button:text-is("Write")') },
      { name: 'The pen strikes a line out, and the paper closes', how: 'Press the line.', before: inTurn(nearBox, takePaper('RULES'), writeRule('*.b.example'), ruleThere), play: (page) => page.click('.box-rule button'), atNight: true },
    ],
  },
  {
    ...DESK, id: 'desk-key-cabinet', isWide: true, name: 'Key cabinet', files: ['world/keeper/cabinet/KeyCabinet.ts', 'world/keeper/cabinet/cabinetForm.ts', 'world/keeper/cabinet/cabinetPlan.ts', 'world/keeper/cabinet/HangingKey.ts', 'world/keeper/cabinet/keyWay.ts', 'world/keeper/box/clothForm.ts'], url: '/?domain=1', parts: ['objects.desk.furniture', ...LEDGER],
    context: 'The desk that it stands on, and the signal box beside it. Only an administrator has the cabinet.',
    states: [
      { name: 'From the desk, with a shut door', fit: ['extras.keeper.cabinet'], near: [0.5, 0.3], go: atKeeper },
      { name: 'Without a copy', near: KEYS, go: nearCabinet },
      { name: 'With a copy', near: KEYS, go: copied },
      { name: 'A new key waits', near: [0.42, 0.55], go: withKey({ nextId: 'next', isRefused: false }) },
      { name: 'All known libraries refuse the key', near: [0.26, 0.64], go: withKey({ nextId: null, isRefused: true }) },
      { name: 'Without an address', url: '/', near: KEYS, go: inTurn(atKeeper, pressed('keeper-cabinet'), (page) => page.waitForSelector('.signal-box[data-still="true"]')) },
      { name: "Covered, because the contact service doesn't answer", fit: ['extras.keeper.cabinet', 'extras.keeper.box'], url: '/?domain=1&contactFails=1', go: atKeeper },
    ],
    motions: [
      { name: 'The desk comes to the reader, and the door opens', how: 'Press the key cabinet.', before: atKeeper, play: (page) => press(page, 'keeper-cabinet'), ...ON_DESK },
      { name: 'The hand brings the copy', how: 'Press the painted outline.', before: nearCabinet, play: onHook('COPY'), atNight: true },
      { name: 'The copy hangs on its hook', how: 'Press "I have the copy".', before: inTurn(nearCabinet, onHook('COPY')), play: onBoxSlip('I have the copy') },
      { name: 'The key leaves its hook', how: 'Press the key in use.', before: copied, play: onHook('IN_USE') },
      { name: 'The old key goes into the base, a new one comes out, and the copy goes away', how: 'Press "Make the new key".', before: inTurn(copied, onHook('IN_USE')), play: onBoxSlip('Make the new key'), atNight: true },
    ],
  },
  {
    ...DESK, id: 'desk-key-cabinet-papers', isWide: true, name: 'Slip and document of the key cabinet', files: ['world/keeper/cabinet/CabinetSlip.tsx', 'world/keeper/cabinet/DocumentInHand.tsx', 'world/keeper/cabinet/cabinetPapersPlace.ts'], url: '/?domain=1', parts: ['objects.desk.furniture', ...LEDGER, 'paper:.box-slip', 'paper:.box-strip'], fit: ['paper:.box-slip', 'paper:.box-strip'], papers: ['.box-slip', '.box-strip'],
    context: 'The key cabinet behind them.',
    states: [
      { name: 'Slip before the copy', near: [0.35, 0.25], go: inTurn(nearCabinet, onHook('COPY')) },
      { name: 'Slip before a new key', near: [0.35, 0.25], go: inTurn(nearCabinet, onHook('IN_USE')) },
      { name: 'Document in the hand', near: [0.35, 0.12], go: inTurn(nearCabinet, onHook('DOCUMENT')) },
    ],
    motions: [
      { name: 'The document comes to the reader', how: 'Press the paper in the door.', before: nearCabinet, play: onHook('DOCUMENT'), atNight: true },
      { name: 'The document goes back', how: 'Press "Put back".', before: inTurn(nearCabinet, onHook('DOCUMENT')), play: (page) => page.click('.box-strip button:text-is("Put back")') },
    ],
  },
  {
    ...DESK, id: 'desk-ledger-pages', isWide: true, name: 'Pages of the open ledger with the paper strips', files: ['world/keeper/papers/LedgerPages.tsx', 'world/keeper/papers/ledgerFaces.ts', 'world/keeper/ledgerTabs.ts'], url: '/?readers=34', ...IN_HAND,
    states: [
      { name: 'Two pages', go: openLedger },
      { name: 'One reader', url: '/?readers=1', go: openLedger },
      { name: 'Index tabs at both edges, and new readers', near: [0.1, 0.25], url: NAMED, go: inTurn(openLedger, onTab('Readers with L')) },
      { name: 'The page of the open invites', near: [0.25, 0.2], url: NAMED, go: inTurn(openLedger, onTab('Invites')) },
    ],
    motions: [{ name: 'A leaf turns', how: 'Press "Next page".', before: openLedger, play: inFoot('Next page') }, { name: 'The index tabs go over with their leaf', how: 'Press the tab "L".', url: NAMED, before: openLedger, play: onTab('Readers with L'), atNight: true }],
  },
  {
    ...DESK, id: 'desk-ledger-strip', isWide: true, name: 'Paper strip of a reader in the hand', files: STRIP_FILES, url: '/?readers=34&domain=1', parts: [...LEDGER, 'paper:.ledger-card'], papers: ['.ledger', '.ledger-card'],
    states: [
      { name: 'White, unfolded', go: inTurn(openLedger, takeStrip('reader18')) },
      { name: 'After "Turn off": the corner is up', go: inTurn(openLedger, takeStrip('reader18'), onStrip('Turn off')) },
      { name: 'Gray, unfolded', go: inTurn(openLedger, takeStrip('reader15')) },
      { name: 'After "Delete": the first tear', go: inTurn(openLedger, takeStrip('reader15'), onStrip('Delete')) },
    ],
    motions: [
      { name: 'Comes out of its slits and unfolds', how: 'Press the strip.', before: openLedger, play: callStrip('reader18'), atNight: true },
      { name: 'Turns over and goes back', how: 'Press "Turn reader18 off".', before: inTurn(openLedger, takeStrip('reader18'), onStrip('Turn off')), play: onStrip('Turn reader18 off') },
      { name: 'Tears, and the strips below move up', how: 'Press "Delete reader15 for good".', before: inTurn(openLedger, takeStrip('reader15'), onStrip('Delete')), play: onStrip('Delete reader15 for good') },
    ],
  },
  {
    ...DESK, id: 'desk-ledger-invite', isWide: true, name: 'Slip of an open invite in the ledger', files: ['world/keeper/papers/InviteInHand.tsx', ...SHEET_FILES], url: '/?readers=8&invites=3', parts: [...LEDGER, 'paper:.ledger-card'], papers: ['.ledger', '.ledger-card'],
    states: [{ name: 'In their slits', near: [0.65, 0.2], go: openLedger }, { name: 'In the hand, with the first tear', near: [0.25, 0.2], go: inTurn(openLedger, takeInvite) }],
    motions: [
      { name: 'Comes out of its slits and unfolds', how: 'Press the slip.', before: openLedger, play: callInvite, atNight: true },
      { name: 'Tears, and the slips below move up', how: 'Press "Cancel this invite".', before: inTurn(openLedger, takeInvite), play: onStrip('Cancel this invite') },
    ],
  },
  {
    ...DESK, id: 'desk-password-envelope', isWide: true, name: 'Envelope with the link for a new password', files: ['world/keeper/papers/EnvelopeInHand.tsx', 'world/keeper/papers/EnvelopeWords.tsx', 'world/keeper/papers/SealedEnvelope.ts', 'world/keeper/papers/waxForm.ts', 'world/keeper/papers/letterCorner.ts', 'world/keeper/papers/Letters.ts', 'world/keeper/papers/breakingTime.ts', 'world/keeper/papers/envelopeWay.ts', 'world/keeper/papers/sealingTime.ts', 'world/friends/Envelope3D.ts'], url: '/?readers=34', parts: [...LEDGER, 'paper:.ledger-card', 'paper:.ledger-envelope'], papers: ['.ledger', '.ledger-card', '.ledger-envelope'],
    context: 'The open ledger and the strip of the reader. The link is of the demo and opens nothing.',
    states: [
      { name: 'The blank sheet', go: blankEnvelope },
      { name: 'With the link, after "Copy"', go: copiedLink },
      { name: 'Sealed, before the tear', go: askedToTear },
      { name: 'Its end beside the strip', near: [0.02, 0.39], go: openLedger },
    ],
    motions: [
      { name: 'Comes to the reader and opens', how: 'Press "New password" on the strip.', before: inTurn(openLedger, takeStrip('reader18')), play: onStrip('New password'), atNight: true },
      { name: 'Closes, and the stamp presses the wax', how: 'Press "Seal it".', before: copiedLink, play: onSheet('Seal it'), atNight: true },
      { name: 'Comes out from behind the strip', how: 'Press "Cancel the link" on the strip.', before: sealedEnvelope, play: onStrip('Cancel the link') },
      { name: 'Slides out beside its strip', how: 'Press "Put back" on the strip.', before: sealedEnvelope, play: onStrip('Put back') },
      { name: 'Slides behind its strip, and the strip comes out', how: 'Press the strip.', before: openLedger, play: callStrip('reader12') },
      { name: 'The link is too old: the seal breaks, the envelope goes, and the pen strikes the time', how: 'Wait until the hour of the link is over.', before: openLedger, play: passHour, atNight: true },
      { name: 'Tears through its seal and falls', how: 'Press "Tear the envelope".', before: askedToTear, play: onStrip('Tear the envelope') },
    ],
  },
  {
    ...DESK, id: 'desk-ledger-slip', isWide: true, name: 'Slip at the closed ledger', files: ['world/keeper/papers/LedgerSlip.tsx'], url: '/?readersFail=1', parts: ['paper:.ledger-slip'], papers: ['.ledger-slip'],
    states: [{ name: "The readers didn't load", go: inTurn(atKeeper, pressed('keeper-ledger')) }],
    motions: [],
  },
]
