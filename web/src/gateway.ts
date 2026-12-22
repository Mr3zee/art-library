import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'

const DEMO_DELAY_MS = 120

/**
 * `VITE_GATEWAY` selects the gateway: `http` is the gateway on the origin of the page, and `demo` has demo data
 * in memory. Without it, the dev server uses `demo` and a build uses `http`.
 */
const selected: unknown = import.meta.env['VITE_GATEWAY'] ?? (import.meta.env.DEV ? 'demo' : 'http')

export const gateway: Gateway = selected === 'demo' ? createInMemoryGateway(DEMO_DELAY_MS) : getHttpGateway()
