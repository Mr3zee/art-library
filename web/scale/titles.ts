const quote = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Finds the tests of a list for `grep` in `playwright.config.ts`. Playwright compares it with "<project> <file> <describe> <title> <tags>".
 *
 * @param starts the titles of the tests or their starts
 */
export const patternOf = (starts: readonly string[]) => new RegExp(`(?:^|\\s)(?:${starts.map(quote).join('|')})`)

/** @returns the entries that fit none of the titles */
export const findUnused = (starts: readonly string[], titles: readonly string[]) => starts.filter((start) => !titles.some((title) => title.startsWith(start)))
