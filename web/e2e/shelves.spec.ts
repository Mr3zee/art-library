import { expect, type Page } from '@playwright/test'
import { enter, object, press, row, slip, test } from './story.ts'

const label = (page: Page, name: string) => page.locator('[data-object^="label "]', { hasText: `Label of the shelf ${name}` })
const field = (page: Page) => page.getByRole('textbox', { name: 'Name of the shelf' })

test('a reader makes, names, and moves shelves, and takes one away', async ({ page, api }) => {
  const names = async () => (await api.library()).shelves.map(({ name }) => name)
  const [first = ''] = await names()
  await api.addBook('Verses', first)
  await enter(page)
  await press(object(page, 'spare'))
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('Poetry')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Poetry', 0)).toBeAttached()
  await expect.poll(names).toContain('Poetry')
  await expect(field(page)).toHaveCount(0)

  await press(label(page, first))
  await field(page).fill('Old friends')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Old friends', 1)).toBeAttached()
  await expect.poll(names).toContain('Old friends')
  await expect(field(page)).toHaveCount(0)

  const before = await names()
  await press(label(page, 'Poetry'))
  await page.getByRole('button', { name: 'Move the shelf one place earlier' }).press('Enter')
  await expect.poll(async () => (await names()).indexOf('Poetry')).toBe(before.indexOf('Poetry') - 1)
  await page.keyboard.press('Escape')
  await expect(field(page)).toHaveCount(0)

  await press(label(page, 'Old friends'))
  await page.getByRole('button', { name: 'Take the shelf away' }).click()
  await page.getByRole('button', { name: 'Poetry', exact: true }).click()
  await expect(row(page, 'Poetry', 1)).toBeAttached()
  await expect(slip(page)).toContainText('The shelf is removed.')
  await slip(page).getByRole('button', { name: 'Take it back' }).click()
  await expect(row(page, 'Old friends', 1)).toBeAttached()
  expect((await api.places())['Old friends']).toEqual(['Verses'])
  await page.reload()
  await expect(row(page, 'Old friends', 1)).toBeAttached()
})

test('the feather duster sorts a shelf for good', async ({ page, api }) => {
  const name = (await api.library()).shelves[0]?.name ?? ''
  for (const title of ['Cedar', 'Alder', 'Birch']) await api.addBook(title, name)
  await enter(page)
  await press(object(page, 'duster'))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  const menu = page.getByRole('menu', { name: `Sort the shelf ${name}` })
  await expect(menu).toBeVisible()
  await press(menu.getByRole('menuitem', { name: 'Title' }))
  await expect.poll(async () => (await api.places())[name]).toEqual(['Alder', 'Birch', 'Cedar'])
})
