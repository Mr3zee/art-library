import { tokens } from './design.ts'
import { tokenSchema, type Easing, type Spring, type TokenName } from './schema.ts'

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

type DurationName = {
  [Name in TokenName]: (typeof tokenSchema)[Name] extends { unit: 'ms' } ? Name : never
}[TokenName]

export function seconds(name: DurationName): number {
  return prefersReducedMotion() ? 0 : tokens[name] / 1000
}

type EasingName = Extract<TokenName, `easing.${string}`>

export function easing(name: EasingName): [number, number, number, number] {
  const [x1, y1, x2, y2]: Easing = tokens[name]
  return [x1, y1, x2, y2]
}
