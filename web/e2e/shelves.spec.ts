import { expect, type Page } from '@playwright/test'
import { enter, expectOpen, item, object, press, row, test } from './story.ts'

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
  await expect.poll(names).not.toContain('Old friends')
  // The old label waits on the ring, also after the page loads again.
  await page.reload()
  await expectOpen(page)
  await press(object(page, 'old-labels'))
  await page.getByRole('button', { name: 'Hang it up again' }).click()
  await expect(row(page, 'Old friends', 1)).toBeAttached()
  await expect.poll(names).toContain('Old friends')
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

  await press(object(page, 'duster'))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await press(menu.getByRole('menuitem', { name: /^As it was/ }))
  await expect.poll(async () => (await api.places())[name]).toEqual(['Cedar', 'Alder', 'Birch'])
})

test('a turned book is still turned after a reload', async ({ page, api }) => {
  const name = (await api.library()).shelves[0]?.name ?? ''
  for (const title of ['Alder', 'Birch', 'Cedar']) await api.addBook(title, name)
  await enter(page)
  const saved = async (title: string) => {
    const { stackId, faceOut } = await api.itemOf(title)
    return faceOut ? 'face-out' : stackId ? 'lying' : 'standing'
  }
  await press(item(page, 'Alder'), 'r')
  await expect.poll(() => saved('Alder')).toBe('lying')
  await press(item(page, 'Birch'), 'r')
  await expect.poll(async () => (await api.itemOf('Birch')).stackId).toBe((await api.itemOf('Alder')).stackId)
  await press(item(page, 'Cedar'), 'r')
  await press(item(page, 'Cedar'), 'r')
  await expect.poll(() => saved('Cedar')).toBe('face-out')
  await page.reload()
  await expectOpen(page)
  await expect(item(page, 'Alder')).toContainText(', lying, at the bottom')
  await expect(item(page, 'Birch')).toContainText(', lying, second from the bottom')
  await expect(item(page, 'Cedar')).toContainText(', with its front to the room')
})
