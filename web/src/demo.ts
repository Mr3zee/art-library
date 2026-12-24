/**
 * `VITE_GATEWAY` selects the gateway: `http` is the gateway on the origin of the page, and `demo` has demo data
 * in memory. Without it, the dev server uses `demo` and a build uses `http`.
 */
export const isDemo = (import.meta.env['VITE_GATEWAY'] ?? (import.meta.env.DEV ? 'demo' : 'http')) === 'demo'
