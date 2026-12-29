import { filled, inTurn, press, pressed, rest, word } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'

const HOME = '/?room=films&friends=1'
const SET = ['objects.friendsSet'] as const
const LABEL = '.cartridge-side:not([inert])'
const LEAFLET = '.friend-card:not([inert]):has(.leaflet-page)'
const FLAT = { items: [], room: 'films', zone: 'Friends', url: HOME, parts: SET, papers: [] } as const
/** From near, the paper of a leaflet is in front of the set, and the words of the label are HTML. */
const NEAR = { parts: SET, papers: ['.cartridge-side'], isWide: true, turn: null } as const
/** The words stay on a sheet on its way back, when nobody can press them. */
const SHEET = { ...NEAR, papers: [...NEAR.papers, '.friend-card:not(.cartridge-side)'], parts: [...SET, 'paper:.friend-card'] } as const

/** The set with the cabinet that it stands on. */
const ON_CABINET = { parts: [...SET, 'piece:bookcase', 'piece:bookcase boards'], fit: SET } as const

/** The set asks what friends see at the first look, and the leaflet comes. */
const withLeaflet: Drive = pressed('friends')
const atSet: Drive = inTurn(withLeaflet, word('Put back', LEAFLET), word('Put back', LABEL))
/** The thumb wheel: a press on its right half moves the row by one place. */
const pressWheel: Drive = async (page) => {
  const box = await page.locator('.friends-set .cartridge-button[aria-hidden]').boundingBox()
  if (!box) throw new Error('The rack has no thumb wheel in the view.')
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2)
}
/** @param label the start of its name for a screen reader, and after a star any other part of it */
const namedCartridge = (label: string) => `.friends-set [data-card][aria-label${label.startsWith('*') ? '*' : '^'}="${label.replace('*', '')}"]`
/** Turns the thumb wheel until the cartridge is in the view. The letters are the first ones in the row, so some friends are out of the view. */
const toNamed = (label: string): Drive => async (page) => {
  const cartridge = page.locator(namedCartridge(label)).first()
  const count = await page.locator('.friends-set [data-card]').count()
  for (let turn = 0; turn <= count; turn++) {
    if ((await cartridge.getAttribute('data-away')) !== 'true') return
    await pressWheel(page)
    await rest(page)
  }
  throw new Error(`The thumb wheel doesn't bring the cartridge "${label}" into the view.`)
}
/** The cartridge has to be in the view, see `toNamed`. */
const takeNamed = (label: string): Drive => (page) => page.locator(namedCartridge(label)).first().click()
const cartridgeOf = (label: string): Drive => inTurn(atSet, toNamed(label), takeNamed(label))
const KIM = cartridgeOf('Kim')
const BLANK = cartridgeOf('New friend')
const WRITTEN = inTurn(BLANK, word('Invite', LABEL), word('Write a link', LABEL))
/** The invites of the demo: one is open, and somebody used the other one. The ends of their links are different each time. */
const [OPEN_INVITE, USED_INVITE] = ['*, until ', '*Somebody used it.']
/** Lee's library doesn't answer, so the cartridge comes out by a half. */
const refusedVisit: Drive = inTurn(cartridgeOf('Lee'), word('Visit', LABEL), async (page) => {
  await page.getByRole('button', { name: 'Knock again at Lee' }).waitFor()
  await rest(page)
})

/** One friend, and one letter that is there from the start. */
const QUIET = '/?room=films&friends=1&each=0'
const letterOf = (label: string): Drive => cartridgeOf(`Letter: ${label}`)
const askOne: Drive = async (page) => {
  await page.evaluate(() => {
    window.room.requestFromMany(1)
    window.room.askForLetters()
  })
}
const takeBack: Drive = async (page) => {
  await page.evaluate(() => {
    window.room.simulateFriend('END', 'asker-1@many.example')
    window.room.askForLetters()
  })
}

/** The television set for friends in the room of the films. */
export const FRIENDS_SET: readonly WorldElement[] = [
  {
    ...FLAT, id: 'films-friends-set', name: 'Television set for friends', files: ['world/rooms/films/FriendsSet.ts', 'world/rooms/films/FriendsSetObject.ts', 'world/rooms/films/set/SetPapers.tsx', 'world/rooms/films/friendsSetForms.ts', 'world/rooms/films/TubePicture.ts', 'world/rooms/films/tube.ts'],
    ...ON_CABINET, context: 'The cabinet that it stands on.', ground: 'wall', turn: [34, 20],
    states: [{ name: 'At rest', near: [0.25, 0.5] }, { ...NEAR, ...ON_CABINET, name: 'Snow after a refused visit', go: refusedVisit }],
    motions: [
      { ...NEAR, ...ON_CABINET, name: 'A cartridge goes into the slot', how: 'Press "Visit" on the cartridge of a friend.', before: cartridgeOf('Lee'), play: word('Visit', LABEL) },
      { ...NEAR, ...ON_CABINET, name: 'Knocks again', how: 'Press the cartridge that stands out of the slot.', before: refusedVisit, play: (page) => page.getByRole('button', { name: 'Knock again at Lee' }).click() },
    ],
  },
  {
    ...FLAT, id: 'films-friends-rack', name: 'Rack with a cartridge for each friend', files: ['world/rooms/films/friendsSetPlan.ts', 'world/rooms/films/rowLoop.ts', 'world/rooms/films/rowChange.ts', 'world/rooms/films/SetPicture.ts'], ground: 'air',
    states: [{ ...NEAR, name: 'A full row', near: [0.7, 0.5], go: atSet }, { ...NEAR, name: 'Without friends', url: '/?room=films&friends=0', near: [0.7, 0.5], go: pressed('friends') }, { ...NEAR, name: 'With 40 friends', url: '/?room=films&friends=40&each=0', near: [0.7, 0.5], go: atSet }],
    motions: [
      { ...NEAR, name: 'The row moves by one place', how: 'Press the thumb wheel.', url: '/?room=films&friends=40&each=0', before: atSet, play: pressWheel },
    ],
  },
  {
    ...FLAT, id: 'films-cartridge', name: 'Cartridge of a friend', files: ['world/rooms/films/set/CartridgeInHand.tsx', 'world/rooms/films/set/OwnCartridge.tsx', 'world/rooms/films/handWay.ts', 'world/rooms/films/rowLooks.ts'], ground: 'air',
    states: [
      { ...NEAR, name: 'A friend', near: [0.5, 0.17], go: KIM }, { ...NEAR, name: 'A new lock', near: [0.5, 0.17], go: cartridgeOf('Noor') }, { ...NEAR, name: 'A sent request in pencil', near: [0.5, 0.17], go: cartridgeOf('Request to ada') },
      { ...NEAR, name: 'You', near: [0.5, 0.17], go: cartridgeOf('You') }, { ...NEAR, name: 'Blank', near: [0.5, 0.17], go: BLANK }, { ...NEAR, name: 'An invite with a link', near: [0.5, 0.17], go: WRITTEN },
    ],
    motions: [
      { ...NEAR, name: 'Comes to the hand', how: 'Press a cartridge.', before: inTurn(atSet, toNamed('Kim')), play: takeNamed('Kim') },
      { ...NEAR, name: 'Goes back', how: 'Press "Put back".', before: KIM, play: word('Put back', LABEL) },
      { ...NEAR, name: 'A sent request comes into the row', how: 'Press "Send the request".', before: inTurn(BLANK, filled(/./, 'zoe@b.example', LABEL), word('Turn it over', LABEL)), play: word('Send the request', LABEL), frames: 260 },
      { ...NEAR, name: 'The rubber takes a request back', how: 'Press "Rub it out", and then "Rub it all out".', parts: [...SET, 'rubber'], before: inTurn(cartridgeOf('Request to ada'), word('Rub it out', LABEL)), play: word('Rub it all out', LABEL), frames: 260 },
    ],
  },
  {
    ...FLAT, id: 'films-friends-mailer', name: 'Cartridge of an invite', files: ['world/rooms/films/set/CartridgeInHand.tsx', 'world/rooms/films/set/setTexts.ts', 'world/rooms/films/rowLooks.ts'], ground: 'air',
    states: [
      { ...NEAR, name: 'The invites in the row', near: [0.7, 0.5], go: inTurn(atSet, toNamed(USED_INVITE)) }, { ...NEAR, name: 'An open invite', near: [0.5, 0.17], go: cartridgeOf(OPEN_INVITE) }, { ...NEAR, name: 'A used invite', near: [0.5, 0.17], go: cartridgeOf(USED_INVITE) },
    ],
    motions: [
      { ...NEAR, name: 'A new invite goes into the row', how: 'Press "Put away" after the link is written.', before: WRITTEN, play: word('Put away', LABEL), frames: 260 },
      { ...NEAR, name: 'The second pull takes it back', how: 'Press "Take it back" and then "Pull again".', before: inTurn(cartridgeOf(OPEN_INVITE), word('Take it back', LABEL)), play: word('Pull again', LABEL), frames: 200 },
    ],
  },
  {
    ...FLAT, id: 'films-letter-cartridge', name: 'Gray cartridge of a letter', files: ['world/rooms/films/set/LetterCartridge.tsx', 'world/rooms/films/set/CaseSheet.tsx', 'world/rooms/films/set/FoldedSheet.ts', 'world/rooms/films/slotWay.ts', 'world/rooms/films/rowLooks.ts'], ground: 'air',
    states: [
      { ...NEAR, name: 'The letters in the row', near: [0.7, 0.5], go: atSet }, { ...NEAR, name: 'A request', near: [0.5, 0.17], go: letterOf('Oskar Lind') }, { ...SHEET, name: 'A new lock', near: [0.5, 0.17], go: letterOf('A new lock') },
      { ...NEAR, name: 'The key of the instance', near: [0.5, 0.17], url: QUIET, go: letterOf('The key of this library') },
    ],
    motions: [
      { name: 'Comes out of the slot into the row', how: 'A request comes while the room is at rest.', url: QUIET, play: askOne, frames: 260 },
      { name: 'Goes into the slot when the sender takes the request back', how: 'The sender takes the request back.', url: QUIET, before: askOne, play: takeBack, frames: 260 },
      { ...NEAR, name: 'Comes to the hand', how: 'Press the cartridge of a request.', before: inTurn(atSet, toNamed('Letter: Oskar Lind')), play: takeNamed('Letter: Oskar Lind') },
      { ...SHEET, name: 'Its sheet comes out', how: 'Press the cartridge of a new lock.', before: inTurn(atSet, toNamed('Letter: A new lock')), play: takeNamed('Letter: A new lock') },
      { ...NEAR, name: 'Accepted', how: 'Press "Accept".', before: letterOf('Oskar Lind'), play: word('Accept', LABEL), frames: 300 },
      { ...NEAR, name: 'The second pull declines it', how: 'Press "Decline" and then the second pull.', before: inTurn(letterOf('Oskar Lind'), word('Decline', LABEL)), play: (page) => page.locator(`${LABEL} .friend-ways button`).first().click(), frames: 260 },
    ],
  },
  {
    ...FLAT, id: 'films-cartridge-film', name: 'Film that a pull draws out of a cartridge', files: ['world/rooms/films/drawnFilm.ts'], ground: 'air',
    states: [{ ...NEAR, name: 'After the first pull', near: [0.2, 0.8], go: inTurn(KIM, word('Remove', LABEL)) }],
    motions: [
      { ...NEAR, name: 'The first pull', how: 'Press "Remove".', before: KIM, play: word('Remove', LABEL) },
      { ...NEAR, name: 'The second pull', how: 'Press "Pull again".', before: inTurn(KIM, word('Remove', LABEL)), play: word('Pull again', LABEL), frames: 200 },
    ],
  },
  {
    ...FLAT, id: 'films-friends-leaflet', name: 'Leaflet in the cartridge "You"', files: ['world/rooms/films/set/Leaflet.tsx', 'world/rooms/films/set/leafletPlan.ts', 'world/rooms/films/set/SharingNote.tsx'], ground: 'air', parts: [...SET, 'paper:.friend-card'],
    states: [{ ...SHEET, name: 'What friends see', near: [0.75, 0.4], go: withLeaflet }, { ...SHEET, name: 'Not welcome', near: [0.75, 0.4], go: inTurn(withLeaflet, word('Not welcome', LEAFLET)) }],
    motions: [
      { ...SHEET, name: 'Comes out of the cartridge', how: 'Press "What friends see" on the cartridge "You".', before: cartridgeOf('You'), play: word('What friends see', LABEL) },
      { ...SHEET, name: 'Goes into the cartridge', how: 'Press "Put back" on the leaflet.', before: withLeaflet, play: word('Put back', LEAFLET) },
    ],
  },
  {
    ...FLAT, id: 'films-friends-slip', isWide: true, name: 'Slip at the television set', files: ['world/rooms/films/set/SetSlip.tsx'], ground: 'air', parts: ['paper:.set-slip'], papers: ['.set-slip'],
    states: [{ name: 'The friends can be out of date', turn: null, go: inTurn(atSet, async (page) => {
      await page.evaluate(() => {
        window.room.failFriends(true)
        window.room.askForLetters()
      })
      await page.locator('.set-slip').waitFor()
    }) }, { name: "The friends didn't load", url: '/?room=films&friendsFail=1', parts: ['paper:.clasp-slip'], papers: ['.clasp-slip'], turn: null, go: (page) => press(page, 'friends') }], motions: [],
  },
]
