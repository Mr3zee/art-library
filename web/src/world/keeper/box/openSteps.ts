import type { DomainStepsView } from 'art-library-client'

export type Steps = Pick<DomainStepsView, 'hasKeyCopy' | 'isTested' | 'isOpen' | 'isTestedAgain'>

/**
 * The steps are for a new domain. An instance with a copy of its key and an open lever runs already, and the page forgets the tests when it closes. So
 * such an instance has no steps until a test on this page.
 *
 * This file has no texts, because each reader loads `useSignalBox.ts`, and only a keeper loads the words.
 */
export function openSteps(steps: Steps | null | undefined): Steps | null {
  if (!steps) return null
  const { hasKeyCopy, isTested, isOpen, isTestedAgain } = steps
  if (hasKeyCopy && isOpen && !isTested) return null
  return hasKeyCopy && isTested && isOpen && isTestedAgain ? null : steps
}
