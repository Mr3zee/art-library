import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'

const DEMO_DELAY_MS = 120

/**
 * `VITE_GATEWAY` selects the gateway: `http` is the gateway on the origin of the page, and `demo` has demo data
 * in memory. Without it, the dev server uses `demo` and a build uses `http`.
 */
const selected: unknown = import.meta.env['VITE_GATEWAY'] ?? (import.meta.env.DEV ? 'demo' : 'http')

/** With demo data, `?books=2000` in the address creates a large library with difficult books. */
function createDemoGateway(): Gateway {
  const books = Number(new URLSearchParams(window.location.search).get('books'))
  return createInMemoryGateway(DEMO_DELAY_MS, true, Number.isInteger(books) && books > 0 ? Math.min(books, 10_000) : 0)
}

export const gateway: Gateway = selected === 'demo' ? createDemoGateway() : getHttpGateway()
