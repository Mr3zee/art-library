import type { Engine } from './Engine.ts'

let expose: ((engine: Engine) => void) | null = null

/**
 * Loads `testHook.ts`, the measured values of the scene for the tests and for the catalog. It is a script of its own, and only a build with demo data
 * has it: this is a constant of the build, so no address and no reader can ask for it. The page loads it together with the engine, so
 * `window.room` is there as soon as the engine is.
 *
 * Write the condition with a dot, as `env.VITE_GATEWAY`. With brackets, the bundler doesn't know the value and keeps the import. `chunks.test.ts` checks it.
 */
export const loadTestHook =
  import.meta.env.VITE_GATEWAY === 'demo' || import.meta.env.DEV
    ? async () => {
        expose = (await import('./testHook.ts')).exposeForTests
      }
    : null

export function exposeForTests(engine: Engine) {
  expose?.(engine)
}
