import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'

const DEMO_DELAY_MS = 120

/**
 * `VITE_GATEWAY` selects the gateway: `http` is the gateway on the origin of the page, and `demo` has demo data
 * in memory. Without it, the dev server uses `demo` and a build uses `http`.
 */
const selected: unknown = import.meta.env['VITE_GATEWAY'] ?? (import.meta.env.DEV ? 'demo' : 'http')

export const isDemo = selected === 'demo'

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
 * - `?http=1` asks the server of the page, and has no demo data. A test gives the answers.
 */
function createDemoGateway(): Gateway {
  const address = new URLSearchParams(window.location.search)
  const books = Number(address.get('books'))
  const crated = address.get('crate')
  const mode = address.get('registration') ?? ''
  if (address.has('http')) return getHttpGateway()
  return createInMemoryGateway(
    DEMO_DELAY_MS,
    !address.has('signedOut'),
    Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0,
    MODES.includes(mode) ? mode : 'OPEN',
    address.has('firstRun'),
    null,
    'NONE',
    0,
    crated === 'full' ? ALL_THAT_FIT : Math.max(0, Math.floor(Number(crated)) || 0),
  )
}

export const gateway: Gateway = isDemo ? createDemoGateway() : getHttpGateway()
