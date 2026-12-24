/**
 * A line of the library card, or a crossed-out private note.
 *
 * `new` comes to the paper, `crossing` gets its stroke, `restoring` loses it, and `leaving` stays until its place closes.
 */
export interface Line<R> {
  key: string
  read: R
  state: 'still' | 'new' | 'crossing' | 'restoring' | 'leaving'
}

export interface AnyLine {
  id: string
  isSaving: boolean
  isCrossed: boolean
  /** The complete text. The line keeps it when the user crosses it out, but its ID changes. */
  content: string
}

/**
 * The lines after a change of the card.
 *
 * A line that the user crosses out or writes again is the same line on the paper, with another ID. Its text tells it. A new read has another ID until
 * the server answers. It keeps the line that the user wrote. When the server refuses it, the line goes away at once, because the user gets the form
 * back.
 */
export function nextLines<R extends AnyLine>(before: readonly Line<R>[], reads: readonly R[]): Line<R>[] {
  const ids = new Set(reads.map(({ id }) => id))
  const found = new Map<R, Line<R>>()
  const used = new Set<Line<R>>()
  const find = (isSame: (line: Line<R>, read: R) => boolean) => {
    for (const read of reads) {
      const old = found.has(read) ? undefined : before.find((line) => !used.has(line) && isSame(line, read))
      if (!old) continue
      found.set(read, old)
      used.add(old)
    }
  }
  const hasSameText = ({ read: old }: Line<R>, read: R) => old.content === read.content
  find((line, read) => line.read.id === read.id && hasSameText(line, read))
  // The crossed-out line and the line "Not finished" can change their places in one step.
  find((line, read) => hasSameText(line, read) && line.state !== 'leaving' && (!ids.has(line.read.id) || line.read.isCrossed !== read.isCrossed))
  find((line, read) => line.read.id === read.id)
  const written = before.find((line) => line.read.isSaving && !line.read.isCrossed && !used.has(line))
  const fresh = reads.filter((read) => !found.has(read) && !read.isCrossed)
  if (written && fresh.length === 1 && fresh[0]) found.set(fresh[0], written)
  const keys = new Set(before.map(({ key }) => key))
  const lines = reads.map((read): Line<R> => {
    const old = found.get(read)
    if (old) return { key: old.key, read, state: stateOf(old, read) }
    let key = read.id
    while (keys.has(key)) key += '+'
    keys.add(key)
    return { key, read, state: 'new' }
  })
  before.forEach((line, index) => {
    if (used.has(line) || line === written) return
    // The line stays below the one that was above it.
    const above = before.slice(0, index).findLast((other) => lines.some(({ key }) => key === other.key))
    lines.splice(above ? lines.findIndex(({ key }) => key === above.key) + 1 : 0, 0, { ...line, state: 'leaving' })
  })
  return lines
}

function stateOf<R extends AnyLine>(old: Line<R>, read: R): Line<R>['state'] {
  if (read.isCrossed !== old.read.isCrossed) return read.isCrossed ? 'crossing' : 'restoring'
  return old.state === 'leaving' ? 'still' : old.state
}

export const firstLines = <R extends AnyLine>(reads: readonly R[]) => reads.map((read): Line<R> => ({ key: read.id, read, state: 'still' }))
