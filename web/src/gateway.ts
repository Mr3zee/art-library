import { createInMemoryGateway, getHttpGateway, type Gateway } from 'art-library-client'

const DEMO_DELAY_MS = 120

/** `VITE_GATEWAY=http` selects the gateway on the origin of the page. The default has demo data. */
export const gateway: Gateway =
  import.meta.env['VITE_GATEWAY'] === 'http' ? getHttpGateway() : createInMemoryGateway(DEMO_DELAY_MS)
