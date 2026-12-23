/**
 * `?hold=3000` with the demo data makes the load long, to look at the first picture. The first half of the time is the
 * load of the scripts, and the second half is the load of the library. A build without the demo data has no hold.
 */
const canHold = import.meta.env.DEV || import.meta.env['VITE_GATEWAY'] === 'demo'

const HOLD_MS = canHold ? Math.min(60_000, Number(new URLSearchParams(window.location.search).get('hold')) || 0) : 0

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    if (milliseconds > 0) setTimeout(resolve, milliseconds)
    else resolve()
  })

export const isHolding = HOLD_MS > 0
export const scripts = wait(HOLD_MS / 2)
export const library = wait(HOLD_MS)
