import { expect, type Locator } from '@playwright/test'

/** Writes a read on the library card of an open book. */
export async function writeLine(book: Locator, date: string, rating: number, review = '') {
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill(date)
  await book.getByRole('button', { name: `${String(rating)} of 10`, exact: true }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill(review)
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(editOf(book, date)).toBeEnabled()
}

export const editOf = (book: Locator, date: string) => book.getByRole('button', { name: `Change the line of ${date}`, exact: true })

/** Crosses a read out. The line stays on the card. */
export async function crossOut(book: Locator, date: string) {
  await editOf(book, date).click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expectDry(crossedLine(book, `read of ${date}`))
}

/** The server has the line, and the pen is ready with its stroke. Before that, the line gets smaller under the pointer. */
export async function expectDry(line: Locator) {
  await expect(line).toHaveAttribute('aria-disabled', 'false')
  await expect.poll(() => line.evaluate((each) => each.closest('li')?.dataset['state'])).toBe('still')
}

/** The crossed-out line whose text starts with these words. */
export const crossedLine = (book: Locator, text = '') => book.getByRole('button', { name: `Crossed out: ${text}` })

export const writeAgain = (book: Locator) => book.getByRole('button', { name: 'Write it again', exact: true })
export const rubOut = (book: Locator) => book.getByRole('button', { name: /^Rub it out/ })
export const rubAll = (book: Locator) => book.getByRole('button', { name: /^Rub all of it out/ })
export const leaveLine = (book: Locator) => book.getByRole('button', { name: 'Leave it. The line stays, crossed out.' })
