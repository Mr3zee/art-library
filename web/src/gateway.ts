import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'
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
  return createInMemoryGateway(
    Number.isInteger(delay) && delay > 0 ? Math.min(delay, 10_000) : DEMO_DELAY_MS,
    !address.has('signedOut'),
    Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0,
    MODES.includes(mode) ? mode : 'OPEN',
    address.has('firstRun'),
    hasFriends ? DEMO_DOMAIN : null,
    hasFriends ? 'EACH_STATE' : 'NONE',
    0,
    crated === 'full' ? ALL_THAT_FIT : Math.max(0, Math.floor(Number(crated)) || 0),
  )
}

export const gateway: Gateway = isDemo ? createDemoGateway() : getHttpGateway()
