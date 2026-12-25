const quote = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Finds the tests of a list for `grep` in `playwright.config.ts`. Playwright compares it with "<project> <file> <describe> <title> <tags>".
 *
 * @param starts the titles of the tests or their starts
 */
export const patternOf = (starts: readonly string[]) => new RegExp(`(?:^|\\s)(?:${starts.map(quote).join('|')})`)

/** @returns the entries that fit none of the titles */
export const findUnused = (starts: readonly string[], titles: readonly string[]) => starts.filter((start) => !titles.some((title) => title.startsWith(start)))

/** @returns what is wrong with the lists of test titles, or `null`. A list is a file of `scale/` and its entries. */
export function findListProblem(lists: readonly (readonly [string, readonly string[]])[], titles: readonly string[]) {
  for (const [file, starts] of lists) {
    const unused = findUnused(starts, titles)
    if (unused.length > 0) return `scale/${file} names tests that don't exist: ${unused.join(', ')}. Give it the new titles.`
  }
  return null
}
