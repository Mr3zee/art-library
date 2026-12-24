import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'
import { isDemo } from './demo.ts'

const DEMO_DELAY_MS = 120

export { isDemo }

const MODES = ['OPEN', 'INVITE', 'CLOSED']

/**
 * The address changes the demo data:
 * - `?books=2000` creates a large library with difficult books.
 * - `?signedOut=1` starts at the front desk, without a session.
 * - `?firstRun=1` is a library without accounts.
 * - `?registration=INVITE` or `CLOSED` limits who can register.
 * - `?language=test` shows the test language, see `App.tsx`, and `?region=DE` another region, see `texts/region.ts`.
 * - `?http=1` asks the server of the page, and has no demo data. A test gives the answers.
 */
function createDemoGateway(): Gateway {
  const address = new URLSearchParams(window.location.search)
  const books = Number(address.get('books'))
  const mode = address.get('registration') ?? ''
  if (address.has('http')) return getHttpGateway()
  return createInMemoryGateway(
    DEMO_DELAY_MS,
    !address.has('signedOut'),
    Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0,
    MODES.includes(mode) ? mode : 'OPEN',
    address.has('firstRun'),
  )
}

export const gateway: Gateway = isDemo ? createDemoGateway() : getHttpGateway()
