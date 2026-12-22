import type { Spring, TokenName } from './schema.ts'
import { tokens } from './design.ts'

type SpringName = {
  [Name in TokenName]: (typeof tokens)[Name] extends Spring ? Name : never
}[TokenName]

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The Motion transition of a spring token. With reduced motion, the object is at its place at once. */
export function spring(name: SpringName, delay = 0) {
  if (prefersReducedMotion()) return { duration: 0 } as const
  const { duration, bounce } = tokens[name]
  return { type: 'spring', visualDuration: duration, bounce, delay } as const
}

export function seconds(name: 'motion.turn' | 'motion.open' | 'motion.light' | 'motion.fade' | 'motion.stagger'): number {
  return prefersReducedMotion() ? 0 : tokens[name] / 1000
}
