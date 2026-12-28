import { expect } from '@playwright/test'
import { closeBook, ENGINE, enter, isPlain, item, object, openBook, press, test } from './story.ts'

test('a reader rates a book, reloads the page, and the rating is there', { tag: ENGINE }, async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  await api.addBook('The Lighthouse', shelf?.name ?? '')
  await enter(page)
  const book = await openBook(page, 'The Lighthouse')
  await book.getByRole('button', { name: 'Write a line' }).click()
  await book.getByRole('textbox', { name: 'Date read' }).fill('May 2024')
  if (isPlain) {
    // The brass wheel is a thing of the room. The keys turn it on both pages.
    await book.locator('.entry .page-rating button').first().press('ArrowUp')
    await expect(book.getByText('The wheel is on .25.')).toBeAttached()
  } else {
    await page.locator('.stamp-wheel').click()
    await expect(page.getByRole('radio', { name: '.25', exact: true })).toHaveAttribute('aria-checked', 'true')
  }
  await book.locator('.entry .page-rating button').nth(7).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Better at sea.\nWith tea.')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line of May 2024' })).toBeEnabled()
  const saved = await api.itemOf('The Lighthouse')
  expect(saved.reads).toEqual([expect.objectContaining({ date: '2024-05', ratingQuarters: 33, review: 'Better at sea.\nWith tea.' })])
  expect(saved.status).toMatchObject({ status: 'FINISHED' })
  await page.reload()
  await expect(item(page, 'The Lighthouse')).toContainText('Read, last read May 2024, rated 8.25 of 10')
})

test('a line is changed, crossed out, written again, and rubbed out, and the server follows', async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  await api.addBook('The Lighthouse', shelf?.name ?? '')
  const { id } = await api.itemOf('The Lighthouse')
  await api.send('POST', `library/items/${id}/reads`, { date: '2020', ratingQuarters: 24, review: 'Calm.' })
  await enter(page)
  let book = await openBook(page, 'The Lighthouse')
  const reads = async () => (await api.itemOf('The Lighthouse')).reads.map(({ date, review }) => [date, review])
  await book.getByRole('button', { name: 'Change the line of 2020' }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Calm and clear.')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect.poll(reads).toEqual([['2020', 'Calm and clear.']])
  await expect(book.getByRole('button', { name: 'Change the line of 2020' })).toBeEnabled()
  await book.getByRole('button', { name: 'Change the line of 2020' }).click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expect.poll(reads).toEqual([])
  const crossed = page.getByRole('button', { name: 'Crossed out: read of 2020' })
  await crossed.click()
  await book.getByRole('button', { name: 'Write it again', exact: true }).click()
  await expect(book.getByRole('button', { name: 'Change the line of 2020' })).toBeEnabled()
  await expect.poll(reads).toEqual([['2020', 'Calm and clear.']])
  await book.getByRole('button', { name: 'Change the line of 2020' }).click()
  await book.getByRole('button', { name: 'Cross out' }).click()
  await expect.poll(reads).toEqual([])
  // The line is there after a reload, and only the second press removes it for good.
  await enter(page)
  book = await openBook(page, 'The Lighthouse')
  await crossed.click()
  await book.getByRole('button', { name: /^Rub it out/ }).click()
  expect((await api.itemOf('The Lighthouse')).crossedOut).toHaveLength(1)
  await book.getByRole('button', { name: /^Rub all of it out/ }).click()
  await expect.poll(async () => (await api.itemOf('The Lighthouse')).crossedOut ?? []).toEqual([])
})

test('"Not finished", the ribbon, the format, and the private note reach the server', async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  await api.addBook('The Lighthouse', shelf?.name ?? '')
  await enter(page)
  let book = await openBook(page, 'The Lighthouse')
  await book.getByRole('button', { name: 'Not finished? Write why' }).click()
  await book.getByRole('textbox', { name: 'Review' }).fill('Too much fog.')
  await book.getByRole('button', { name: 'Write it down' }).click()
  await expect(book.getByRole('button', { name: 'Change the line “Not finished”' })).toBeEnabled()
  await book.getByRole('button', { name: 'Private note', exact: true }).click()
  await book.getByRole('textbox', { name: 'Private note' }).fill('Ann has it.')
  await book.getByRole('button', { name: 'Fold it back' }).click()
  await expect(book.getByRole('button', { name: 'Open the private note. Only you see it.' })).toBeEnabled()
  await book.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Dropped', exact: true }).click()
  await expect(book.getByRole('button', { name: /^Status/ })).toHaveAccessibleName('Status: Dropped')
  // The room shows the ribbon before the server has it.
  await expect.poll(() => api.itemOf('The Lighthouse')).toMatchObject({ opinion: { review: 'Too much fog.' }, privateNotes: 'Ann has it.', status: { status: 'DROPPED' } })
  await enter(page)
  book = await openBook(page, 'The Lighthouse')
  await book.getByRole('button', { name: 'Open the private note. Only you see it.' }).click()
  await expect(book.getByRole('textbox', { name: 'Private note' })).toHaveValue('Ann has it.')
  await book.getByRole('button', { name: 'Leave it' }).click()
  await closeBook(page)
})

test('the bookplate and the address book hide a book from friends and show it again, and the server follows', { tag: ENGINE }, async ({ page, api }) => {
  const [shelf] = (await api.library()).shelves
  await api.addBook('The Lighthouse', shelf?.name ?? '')
  await enter(page)
  let book = await openBook(page, 'The Lighthouse')
  const isHidden = async () => (await api.itemOf('The Lighthouse')).hidden ?? false
  expect(await isHidden()).toBe(false)
  await book.getByRole('button', { name: /^Bookplate: “Friends see this book”/ }).click()
  await expect(book.getByRole('button', { name: /^Bookplate: “Only for me”/ })).toBeVisible()
  await expect.poll(isHidden).toBe(true)
  // The plate has the same side after a reload.
  await closeBook(page)
  await enter(page)
  // The page "Only for you" of the address book has it, and shows it to friends too.
  await press(object(page, 'friends'))
  const addressBook = page.locator('.address-book')
  await expect(addressBook).toHaveAttribute('data-open', 'true')
  await page.keyboard.press('ArrowRight')
  await addressBook.getByRole('button', { name: 'Show The Lighthouse to friends again' }).click()
  await expect.poll(isHidden).toBe(false)
  await addressBook.getByRole('button', { name: 'Hide The Lighthouse from friends again' }).click()
  await expect.poll(isHidden).toBe(true)
  await page.keyboard.press('Escape')
  await expect(addressBook).toHaveCount(0)
  book = await openBook(page, 'The Lighthouse')
  await book.getByRole('button', { name: /^Bookplate: “Only for me”/ }).press('Enter')
  await expect(book.getByRole('button', { name: /^Bookplate: “Friends see this book”/ })).toBeVisible()
  await expect.poll(isHidden).toBe(false)
})
