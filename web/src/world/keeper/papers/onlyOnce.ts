import type { KeyboardEvent } from 'react'

/** A key that the reader holds down counts one time. */
export function onlyOnce(event: KeyboardEvent) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
}
