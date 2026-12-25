import { createInMemoryGateway, failFriends, getHttpGateway, getRoomGateway, hideSomeBooks, requestFromMany, turnContactOff, type Gateway } from 'art-library-client'
import { isDemo } from './demo.ts'

const DEMO_DELAY_MS = 120

export { isDemo }

/** The address of the own library in the demo. */
const DEMO_DOMAIN = 'a.example'

/** The crate never holds so many books. */
const ALL_THAT_FIT = 1000
const MODES = ['OPEN', 'INVITE', 'CLOSED']

/**
 * The address changes the demo data:
 * - `?books=2000` creates a large library with difficult books.
 * - `?crate=5` starts with 5 books in the crate, and `?crate=full` with as many as fit.
 * - `?signedOut=1` starts at the front desk, without a session.
 * - `?firstRun=1` is a library without accounts.
 * - `?registration=INVITE` or `CLOSED` limits who can register.
 * - `?language=test` shows the test language, see `App.tsx`, and `?region=DE` another region, see `texts/region.ts`.
 * - `?friends=1` has friends in each state, and `?friends=0` has none. `?visit=<address>` goes to one of them, see `world/visit/entrance.ts`.
 * - `?friends=1`, `12`, or `200` with `each=0` has this number of friends, `?friends=switches` has one friend for each set of switches,
 *   `?contact=off` has no contact with other instances, `?friendsFail=1` never loads the friends, and `?hidden=1` hides two own books from them.
 * - `?letters=20` has requests of 20 more people, at most 100 with all others.
 * - `?room=films` starts in the room of the films. Without it, the page starts in the last room of this browser.
 * - `?wings=BOOKS` has only the room of the books, as an instance without other open wings, and `?wings=VIDEO` only the one of the films.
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
  if (address.has('http')) return getHttpGateway()
  const wanted = address.get('friends') ?? ''
  const count = address.get('each') === '0' ? Number(wanted) : 0
  const demo = createInMemoryGateway(
    Number.isInteger(delay) && delay > 0 ? Math.min(delay, 10_000) : DEMO_DELAY_MS,
    !address.has('signedOut'),
    Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0,
    MODES.includes(mode) ? mode : 'OPEN',
    address.has('firstRun'),
    hasFriends ? DEMO_DOMAIN : null,
    !hasFriends || count > 0 ? 'NONE' : wanted === 'switches' ? 'EACH_SWITCH' : 'EACH_STATE',
    count,
    crated === 'full' ? ALL_THAT_FIT : Math.max(0, Math.floor(Number(crated)) || 0),
    (address.get('wings') ?? 'BOOKS,VIDEO').split(','),
  )
  if (address.get('contact') === 'off') turnContactOff(demo)
  if (address.has('hidden')) hideSomeBooks(demo)
  const letters = Number(address.get('letters'))
  if (hasFriends && Number.isInteger(letters) && letters > 0) requestFromMany(demo, Math.min(letters, 200))
  if (address.has('friendsFail')) failFriends(demo, true)
  return demo
}

export const gateway: Gateway = isDemo ? createDemoGateway() : getHttpGateway()

/**
 * With `?room=films&books=2000`, the room of the films has the shelves of the large library of books, because the tests need more shelves than the few
 * ones of the films.
 */
const hasLargeRoom = isDemo && new URLSearchParams(window.location.search).has('room') && new URLSearchParams(window.location.search).has('books')

/** For the view models of the shelves, the labels, and the crate of one room. */
export const shelfGatewayOf = (wing: string): Gateway => getRoomGateway(gateway, hasLargeRoom ? 'BOOKS' : wing)
