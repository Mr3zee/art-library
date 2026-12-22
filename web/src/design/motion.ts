import { tokens } from './design.ts'
import { tokenSchema, type Easing, type Spring, type TokenName } from './schema.ts'

type SpringName = {
  [Name in TokenName]: (typeof tokens)[Name] extends Spring ? Name : never
}[TokenName]

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The Motion transition of a spring token. With reduced motion, the object is at its place at once.
 *
 * @param weight from 0 for a thin paperback to 1 for a thick folio
 */
export function spring(name: SpringName, delay = 0, weight = MEAN_WEIGHT) {
  if (prefersReducedMotion()) return { duration: 0 } as const
  const { duration, bounce } = tokens[name]
  // A heavy object starts and stops slowly, and it swings less.
  const slower = 1 + (weight - MEAN_WEIGHT) * tokens['motion.weight']
  return { type: 'spring', visualDuration: duration * slower, bounce: bounce / slower ** 1.5, delay } as const
}

const MEAN_WEIGHT = 0.35

/** Waits until a spring looks settled. A spring moves by invisible amounts for much longer. */
export function settled(name: SpringName, weight = MEAN_WEIGHT): Promise<void> {
  const { visualDuration = 0 } = spring(name, 0, weight) as { visualDuration?: number }
  return new Promise((resolve) => setTimeout(resolve, visualDuration * 1000))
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
