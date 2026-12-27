/** One picture or motion of an element, in the words of the page. */
export interface Seen {
  /** The name of the state or of the motion. */
  of: string
  view: 'front' | 'side' | 'near' | 'motion'
  light: 'day' | 'night'
}

/** A shoot in which the element got another stamp. */
export interface Step {
  /** The words "commit, time" of the shoot. A review mark has them too. */
  stamp: string
  /** The build that found it. */
  build: string
  /** What looks different than at the step before, and what is new. Without both, the element looks the same, and only its staging is another one. */
  changed: Seen[]
  added: Seen[]
  /** More words for the reader, for example "another view". */
  note?: string
}

/**
 * Compares the mark of the reader with the history of an element. The page has this function in its script, so it uses nothing from outside.
 *
 * @param stamp the stamp in the mark
 * @param countOf the number of all elements that changed in a build
 * @returns `null` when the element looks the same since the mark, or the reason for a new review
 */
export function reasonOf(history: readonly Step[], stamp: string, countOf: (build: string) => number): string | null {
  const at = history.findIndex((step) => step.stamp === stamp)
  if (at < 0) return `The page has no data about the pictures of your review (${stamp}).`
  const later = history.slice(at + 1).filter(({ changed, added }) => changed.length + added.length > 0)
  if (later.length === 0) return null
  const listOf = (all: readonly Seen[]) => {
    const names = [...new Set(all.map(({ of, view }) => JSON.stringify([of, view === 'motion'])))].map((key) => JSON.parse(key) as [string, boolean])
    return names.map(([name, isMotion]) => {
      const own = all.filter(({ of, view }) => of === name && (view === 'motion') === isMotion)
      const lights = (['day', 'night'] as const).map((light) => ({ light, views: [...new Set(own.filter((each) => each.light === light).map(({ view }) => view))] })).filter(({ views }) => views.length > 0)
      if (isMotion) return `the motion "${name}"${lights.some(({ light }) => light === 'day') ? '' : ' by night'}`
      const [day, night] = lights
      const isBoth = day && night && day.views.join() === night.views.join()
      return `"${name}" (${isBoth ? `${day.views.join(', ')}, by day and night` : lights.map(({ light, views }) => `${views.join(', ')} by ${light}`).join('; ')})`
    }).join(', ')
  }
  const added = later.flatMap((step) => step.added)
  const isNew = (seen: Seen) => added.some(({ of, view, light }) => of === seen.of && view === seen.view && light === seen.light)
  const changed = later.flatMap((step) => step.changed).filter((seen) => !isNew(seen))
  const notes = [...new Set(later.flatMap(({ note }) => note ?? []))]
  const others = Math.max(...later.map(({ build }) => countOf(build))) - 1
  return [
    ...(changed.length > 0 ? [`Changed since the pictures of ${stamp}: ${listOf(changed)}.`] : []),
    ...(added.length > 0 ? [`New since the pictures of ${stamp}: ${listOf(added)}.`] : []),
    ...notes.map((note) => `Note: ${note}.`),
    ...(others > 0 ? [`In the same build, ${String(others)} other ${others === 1 ? 'element' : 'elements'} changed too.`] : []),
  ].join(' ')
}
