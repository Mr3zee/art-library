/** A line of the library card. A removed line stays until it is struck through and gone. */
export interface Line<R> {
  key: string
  read: R
  state: 'still' | 'new' | 'leaving'
}

interface AnyRead {
  id: string
  isSaving: boolean
}

/**
 * The lines after a change of the reads.
 *
 * A new read has another ID until the server answers. It keeps the line that the user wrote. When the server refuses it,
 * the line goes away at once, because the user gets the form back.
 */
export function nextLines<R extends AnyRead>(before: readonly Line<R>[], reads: readonly R[]): Line<R>[] {
  const known = new Map(before.map((line) => [line.read.id, line]))
  const ids = new Set(reads.map(({ id }) => id))
  const written = before.find((line) => line.read.isSaving && !ids.has(line.read.id))
  const fresh = reads.filter(({ id }) => !known.has(id))
  const keys = new Set(before.map(({ key }) => key))
  const lines = reads.map((read): Line<R> => {
    const old = known.get(read.id)
    if (old) return { key: old.key, read, state: old.state === 'leaving' ? 'still' : old.state }
    if (written && fresh.length === 1) return { key: written.key, read, state: written.state }
    let key = read.id
    while (keys.has(key)) key += '+'
    return { key, read, state: 'new' }
  })
  before.forEach((line, index) => {
    if (ids.has(line.read.id) || line === written) return
    // The line stays below the one that was above it.
    const above = before.slice(0, index).findLast((other) => lines.some(({ key }) => key === other.key))
    lines.splice(above ? lines.findIndex(({ key }) => key === above.key) + 1 : 0, 0, { ...line, state: 'leaving' })
  })
  return lines
}

export const firstLines = <R extends AnyRead>(reads: readonly R[]) => reads.map((read): Line<R> => ({ key: read.id, read, state: 'still' }))
