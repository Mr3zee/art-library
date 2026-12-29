import { addDelivery, addInvites, addLongNames, addNamedReaders, createInMemoryGateway, failContact, failFriends, failReaders, getHttpGateway, getRoomGateway, hideSomeItems, keepOpened, makePasswordLink, prepareTexts, requestFromMany, turnContactOff, turnSomeItems, type Gateway } from 'art-library-client'
import { isDemo } from './demo.ts'
import { bringLetters, watchWriting } from './design/letters.ts'
import { takeLinkFromAddress } from './passwordLink.ts'

const DEMO_DELAY_MS = 120

export { isDemo }

/** The address of the own library in the demo. */
const DEMO_DOMAIN = 'a.example'

/** The crate never holds so many books. */
const ALL_THAT_FIT = 1000
const MODES = ['OPEN', 'INVITE', 'CLOSED']
const SELF_TEST_OUTCOMES = ['OK', 'WARNING', 'FAILED', 'NOT_CHECKED', 'PRIVATE_ADDRESS', 'UNKNOWN']

/**
 * The address changes the demo data:
 * - `?books=2000` creates a large library with difficult books. The room of the films gets the same number of films.
 * - `?crate=5` starts with 5 books in the crate, and `?crate=full` with as many as fit.
 * - `?turned=1` has items that lie in stacks, 10 of 100, and items that show their fronts, 2 of 100, in both rooms, and in the rooms of friends on this instance.
 * - `?signedOut=1` starts at the front desk, without a session.
 * - `?firstRun=1` is a library without accounts.
 * - `?registration=INVITE` or `CLOSED` limits who can register, until the administrator changes it.
 * - `?language=test` shows the test language, see `App.tsx`, and `?region=DE` another region, see `texts/region.ts`.
 * - `?friends=1` has friends in each state, and `?friends=0` has none. `?visit=<address>` goes to one of them, see `world/visit/entrance.ts`.
 * - `?friends=1`, `12`, or `200` with `each=0` has this number of friends, `?friends=switches` has one friend for each set of switches,
 *   `?contact=off` has no contact with other instances, `?friendsFail=1` never loads the friends, and `?hidden=1` hides two or three own items of
 *   each room from them, and `?hidden=300` this number.
 * - `?delivery=20` has a list with this number of new books that wait, at most 500, and `?missing=3` this number of lines without a book after them.
 * - `?letters=20` has requests of 20 more people, at most 100 with all others.
 * - `?domain=1` has a domain also without friends, and `?domain=0` has none. The friends need a domain, so they win.
 * - `?readers=12` has this number of accounts, at most 1,000. The own account is the administrator.
 * - `?longNames=1` has two more readers with the longest names that the server allows. The second one can't sign in.
 * - `?names=1` has 58 more readers whose names start with many letters. Each seventh one is new.
 * - `?invites=2` has this number of open invites for new readers, at most 40.
 * - `?newPassword=reader` opens a password link for the reader with this user name, as the path `/password` does. `?newPassword=old` opens one without an effect.
 * - `?readersFail=1` never loads the list of the accounts for the administrator.
 * - `?selfTest=FAILED` gives this outcome to each check of the self-test: `OK`, `WARNING`, `FAILED`, `NOT_CHECKED`, `PRIVATE_ADDRESS`, or `UNKNOWN`.
 * - `?room=films` starts in the room of the films. Without it, the page starts in the last room of this browser.
 * - `?wings=BOOKS` has only the room of the books, as an instance without other open wings, and `?wings=VIDEO` only the one of the films.
 * - `?opened=BOOKS` has a reader who opened only the room of the books and can open the other ones of `wings`. `?opened=` has a reader without a room.
 * - `?delay=1500` makes each answer slower, in milliseconds. So the sliding door shows the load of a large library.
 * - `?http=1` asks the server of the page, and has no demo data. A test gives the answers.
 */
function createDemoGateway(): Gateway {
  const address = new URLSearchParams(window.location.search)
  const books = Number(address.get('books'))
  const crated = address.get('crate')
  const delay = Number(address.get('delay'))
  const mode = address.get('registration') ?? ''
  const hasFriends = address.get('friends') !== '0' && (address.has('friends') || address.has('visit'))
  const hasDomain = hasFriends || (address.get('domain') ?? '0') !== '0'
  const readers = Number(address.get('readers'))
  const selfTest = address.get('selfTest') ?? ''
  if (address.has('http')) return getHttpGateway()
  const wanted = address.get('friends') ?? ''
  const count = address.get('each') === '0' ? Number(wanted) : 0
  const demo = createInMemoryGateway(
    Number.isInteger(delay) && delay > 0 ? Math.min(delay, 10_000) : DEMO_DELAY_MS,
    !address.has('signedOut'),
    Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0,
    MODES.includes(mode) ? mode : 'OPEN',
    address.has('firstRun'),
    hasDomain ? DEMO_DOMAIN : null,
    !hasFriends || count > 0 ? 'NONE' : wanted === 'switches' ? 'EACH_SWITCH' : 'EACH_STATE',
    count,
    crated === 'full' ? ALL_THAT_FIT : Math.max(0, Math.floor(Number(crated)) || 0),
    (address.get('wings') ?? 'BOOKS,VIDEO').split(','),
    Number.isInteger(readers) && readers > 0 ? Math.min(readers, 1000) : 0,
    SELF_TEST_OUTCOMES.includes(selfTest) ? selfTest : null,
  )
  const opened = address.get('opened')
  if (opened !== null) keepOpened(demo, opened.split(',').filter((wing) => wing !== ''))
  if (address.get('contact') === 'off') turnContactOff(demo)
  if (address.has('turned')) turnSomeItems(demo)
  if (address.has('hidden')) hideSomeItems(demo, Number(address.get('hidden')) || 0)
  const letters = Number(address.get('letters'))
  if (hasFriends && Number.isInteger(letters) && letters > 0) requestFromMany(demo, Math.min(letters, 200))
  const [waiting, missing] = [address.get('delivery'), address.get('missing')].map((value) => Math.max(0, Math.floor(Number(value)) || 0)) as [number, number]
  if (waiting + missing > 0) addDelivery(demo, Math.min(waiting, 500), Math.min(missing, 500))
  if (address.has('friendsFail')) failFriends(demo, true)
  if (address.has('longNames')) addLongNames(demo)
  if (address.has('names')) addNamedReaders(demo)
  const invites = Number(address.get('invites'))
  if (Number.isInteger(invites) && invites > 0) addInvites(demo, Math.min(invites, 40))
  const forWhom = address.get('newPassword')
  if (forWhom !== null) takeLinkFromAddress({ pathname: '/password', search: '', hash: makePasswordLink(demo, forWhom) }, { replaceState: () => undefined })
  if (address.has('readersFail')) failReaders(demo, true)
  if (address.has('contactFails')) failContact(demo, true)
  return demo
}

export const gateway: Gateway = isDemo ? createDemoGateway() : getHttpGateway()
prepareTexts(gateway, bringLetters)
watchWriting()

/** For the view models of the shelves, the labels, the crate, and the item in front of the reader in one room. */
export const shelfGatewayOf = (wing: string): Gateway => getRoomGateway(gateway, wing)
