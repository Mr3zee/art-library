import { clicked, goTo, hovered, inTurn, keyed, press, pressed, word } from '../drives.ts'
import type { Drive, WorldElement } from '../types.ts'

const HOME = '/?friends=1'
const FLAT = { items: [], ground: 'air', turn: null, zone: 'Friends', room: 'both' } as const
/** The rubber takes a tick away, and the pen writes it again. The held clock moves them only with a step, and the stand doesn't know when they end. */
const rubAndWrite: WorldElement['motions'][number]['play'] = async (page, step) => {
  const box = page.locator('.address-book').getByRole('switch', { name: 'Your reviews' })
  const until = async (isDone: () => boolean) => {
    for (let frames = 0; frames < 240; frames++) {
      await step(1)
      if (await page.evaluate(isDone)) return
    }
    throw new Error('The motion of the tick has no end.')
  }
  await box.click()
  await until(() => document.querySelector('[data-box="reviews"] [data-written="false"]') !== null && !window.room.engine.rubber.group.visible)
  await box.click()
  await until(() => (document.querySelector('[data-box="reviews"] [data-written="true"]')?.getAnimations({ subtree: true }) ?? []).some(({ playState }) => playState === 'running' || playState === 'paused'))
  await until(() => !(document.querySelector('[data-box="reviews"]')?.getAnimations({ subtree: true }) ?? []).some(({ playState }) => playState === 'running' || playState === 'paused'))
}
const openAddressBook: Drive = async (page) => {
  await press(page, 'address-book')
  await page.waitForFunction(() => window.room.addressBook.isStill)
}
const cardOf = (letter: string, address: string): Drive => inTurn(openAddressBook, keyed(letter), (page) => page.locator('.address-book .book-card:not([data-empty])').filter({ hasText: address }).click())
const KIM = cardOf('k', 'kim@b.example')
const takeCalling: Drive = inTurn(openAddressBook, keyed('Home'), word('Take a calling card', '.address-book'))
const BOOK = ['objects.addressBook'] as const

/** The things and the papers for friends. The two rooms have the same ones. */
export const FRIENDS: readonly WorldElement[] = [
  {
    ...FLAT, id: 'friends-rack', name: 'Brass rack with the chute for the letters', files: ['world/objects/FriendsRack.ts'], url: HOME, parts: ['objects.friendsRack'], papers: [], ground: 'floor', turn: [34, 20], states: [{ name: 'With the chute', near: [0.4, 0.85] }, { name: 'Of the films, without a chute', url: '/?friends=1&room=films', near: [0.5, 0.5] }], motions: [],
  },
  {
    ...FLAT, id: 'friends-letters', name: 'Letters in the brass rack', files: ['world/objects/Letters.ts', 'world/friends/Envelope3D.ts'], url: '/?friends=1', parts: ['objects.letters'], papers: [], turn: [34, 20],
    states: [{ name: 'Nine letters', near: [0.5, 0.4] }],
    motions: [{ name: 'A letter falls down the chute', how: 'Somebody sends a friend request.', url: '/?friends=1&each=0', parts: ['objects.letters', 'objects.friendsRack'], play: (page) => page.evaluate(() => {
      window.room.requestFromMany(1)
      window.room.askForLetters()
    }), frames: 180 }],
  },
  {
    ...FLAT, id: 'friends-address-book', name: 'Address book in the brass rack', files: ['world/objects/AddressBook.ts', 'world/friends/bookPlan.ts', 'world/friends/bookFaces.ts'], url: HOME, parts: BOOK, papers: [], turn: [34, 20],
    states: [{ name: 'Shut', near: [0.5, 0.3] }, { name: 'Under the pointer', go: hovered('address-book') }, { name: 'Of the films', url: '/?friends=1&room=films' }],
    motions: [
      { name: 'Comes and opens', how: 'Press the address book.', papers: ['.address-book'], play: (page) => press(page, 'address-book') },
      { name: 'Goes back', how: 'Press Escape.', papers: ['.address-book'], before: openAddressBook, play: keyed('Escape') },
    ],
  },
  {
    ...FLAT, id: 'friends-pages', name: 'Pages of the address book with the cards of friends', files: ['world/friends/BookPages.tsx', 'world/friends/TurningLeaf.ts', 'world/friends/wordStrips.ts', 'world/friends/OpenBook.tsx', 'world/friends/addressPages.ts', 'world/friends/HiddenPage.tsx'], url: HOME, parts: BOOK, papers: ['.address-book'],
    states: [{ name: 'A page with friends', near: [0.3, 0.3], go: inTurn(openAddressBook, keyed('k')) }, { name: 'With 200 friends', near: [0.7, 0.3], url: '/?friends=200&each=0', go: inTurn(openAddressBook, keyed('m')) }, { name: 'Without friends', near: [0.7, 0.2], url: '/?friends=0', go: openAddressBook }, { name: 'Only for you', near: [0.3, 0.25], url: '/?friends=1&hidden=1&wings=VIDEO,BOOKS,GAMES', go: inTurn(openAddressBook, word('It is right', '.address-book'), keyed('Home'), keyed('ArrowRight')) }],
    motions: [{ name: 'A page turns', how: 'Press the right arrow.', before: inTurn(openAddressBook, keyed('Home')), play: keyed('ArrowRight') }, { name: 'Three fast presses turn three leaves', how: 'Press the right arrow three times.', url: '/?friends=200&each=0', before: inTurn(openAddressBook, keyed('Home')), play: keyed('ArrowRight', 'ArrowRight', 'ArrowRight') }],
  },
  {
    ...FLAT, id: 'friends-sharing', name: 'Card "What friends see"', files: ['world/friends/SharingCard.tsx', 'world/friends/roomWords.ts', 'world/friends/inkRubber.ts'], url: HOME, parts: BOOK, papers: ['.sharing'], states: [{ name: 'The question', near: [0.68, 0.25], go: openAddressBook }], motions: [{ name: 'A box loses its tick and gets it again', how: 'Press a box two times.', parts: ['objects.addressBook', 'rubber'], before: openAddressBook, play: rubAndWrite }],
  },
  {
    ...FLAT, id: 'friends-pocket', name: 'Pocket with the calling cards', files: ['world/friends/PocketPage.tsx'], url: HOME, parts: BOOK, papers: ['.pocket', '.book-cover'], states: [{ name: 'With blank cards', near: [0.2, 0.6], go: inTurn(openAddressBook, keyed('Home')) }], motions: [],
  },
  {
    ...FLAT, id: 'friends-calling-card', name: 'Calling card', files: ['world/friends/CallingCard.tsx', 'world/friends/CardInHand.tsx'], url: HOME, parts: ['paper:.friend-card'], papers: ['.friend-card'],
    states: [{ name: 'Blank', near: [0.4, 0.4], go: takeCalling }, { name: 'With a link', near: [0.4, 0.4], go: inTurn(takeCalling, word('Write a link')) }], motions: [{ name: 'Comes out of the pocket', how: 'Press "Take a calling card".', before: inTurn(openAddressBook, keyed('Home')), play: word('Take a calling card', '.address-book') }],
  },
  {
    ...FLAT, id: 'friends-card', name: 'Card of a friend', files: ['world/friends/FriendCard.tsx', 'world/friends/CardInHand.tsx', 'world/friends/TornCard3D.ts', 'world/friends/tearLine.ts'], url: HOME, parts: ['paper:.friend-card'], papers: ['.friend-card'],
    states: [{ name: 'A friend', near: [0.4, 0.3], go: KIM }, { name: 'The question before the end', near: [0.4, 0.4], go: inTurn(KIM, word('Remove', '.friend-card')) }, { name: 'A sent request in pencil', near: [0.4, 0.2], go: cardOf('a', 'ada@b.example') }, { name: 'A new lock', go: cardOf('n', 'noor@newlock.example') }],
    motions: [{ name: 'Comes out of its slits', how: 'Press the card.', before: inTurn(openAddressBook, keyed('k')), play: (page) => page.locator('.address-book .book-card').filter({ hasText: 'kim@b.example' }).click() }, { name: 'Torn', how: 'Press "Remove", and then "Tear the card".', before: inTurn(KIM, word('Remove', '.friend-card')), play: word('Tear the card', '.friend-card') }],
  },
  {
    ...FLAT, id: 'friends-empty-card', name: 'Empty card for a new friend', files: ['world/friends/EmptyCard.tsx', 'world/friends/cardPlace.ts'], url: '/?friends=0', parts: ['paper:.friend-card'], papers: ['.friend-card'], states: [{ name: 'Empty', near: [0.4, 0.4], go: inTurn(openAddressBook, clicked('.address-book .book-card[data-empty]')) }], motions: [],
  },
  {
    ...FLAT, id: 'friends-letter', name: 'Friend request', files: ['world/friends/LetterPaper.tsx', 'world/friends/LetterWords.tsx', 'world/friends/OpenLetter.tsx'], url: HOME, parts: ['paper:.letter'], papers: ['.letter'],
    states: [{ name: 'In the hand', near: [0.4, 0.3], go: pressed('letters') }, { name: 'The question before "Decline"', near: [0.4, 0.3], go: inTurn(pressed('letters'), word('Decline', '.letter-text')) }],
    motions: [{ name: 'Comes out of its envelope', how: 'Press the letters.', parts: ['paper:.letter', 'objects.letters'], play: (page) => press(page, 'letters') }, { name: 'Torn', how: 'Press "Decline", and then "Tear the letter".', before: inTurn(pressed('letters'), word('Decline', '.letter-text')), play: word('Tear the letter', '.letter-text') }],
  },
  {
    ...FLAT, id: 'friends-clasp-slip', name: 'Slip at the closed clasp', files: ['world/friends/ClaspSlip.tsx'], url: '/?friends=1&friendsFail=1', parts: ['paper:.clasp-slip'], papers: ['.clasp-slip'], states: [{ name: "The friends didn't load", go: pressed('address-book') }], motions: [],
  },
  {
    ...FLAT, id: 'visit-door', name: 'Wide sliding door', files: ['world/visit/SlidingDoor.ts', 'world/visit/doorParts.ts', 'world/visit/doorPlan.ts', 'world/visit/useSlidingDoor.ts'], url: HOME, zone: 'Visit', parts: ['extras.door'], papers: ['.door-card', '.door-note'], turn: [24, 10], isWide: true,
    states: [{ name: 'In front of the room', near: [0.05, 0.3], go: nobodyAnswers }],
    motions: [{ name: 'Covers the room and opens', how: 'Press "Visit" on the card of a friend.', play: (page) => goTo(page, 'mila') }],
  },
  {
    ...FLAT, id: 'visit-door-note', name: 'Card and note on the door', files: ['world/visit/DoorPapers.tsx', 'world/visit/fitText.ts'], url: HOME, zone: 'Visit', parts: ['extras.door.note', 'extras.door.card', 'extras.door.holder'], papers: ['.door-note', '.door-card'],
    states: [{ name: 'Nobody answers', near: [0.4, 0.6], go: nobodyAnswers }], motions: [],
  },
  {
    ...FLAT, id: 'visit-name-card', name: 'Folded card with the name of the friend', files: ['world/visit/NameCard.ts', 'world/visit/useNameCard.ts'], url: HOME, zone: 'Visit', parts: ['extras.name card'], papers: [], ground: 'floor', turn: [34, 20], states: [{ name: 'On the bookcase', go: visitMila }], motions: [],
  },
]

async function visitMila(page: Parameters<Drive>[0]) {
  await goTo(page, 'mila')
  await page.getByRole('heading', { name: 'Library of Mila Stern' }).waitFor({ state: 'attached' })
  await page.waitForFunction(() => {
    const door = window.room.engine.extras.get('door')
    return door !== undefined && 'progress' in door && door.progress === 1
  })
}

async function nobodyAnswers(page: Parameters<Drive>[0]) {
  await goTo(page, 'lee')
  await page.locator('.door-note [role="alert"]').waitFor()
}
