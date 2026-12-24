import { expect } from '@playwright/test'
import { ENGINE, enter, item, ON_CART, openDrawer, slip, test, word } from './story.ts'

test('a reader finds a book by its ISBN and puts it on the cart', { tag: ENGINE }, async ({ page, api }) => {
  await enter(page)
  await openDrawer(page)
  await page.keyboard.type('9780142410370')
  await word(page, ON_CART).click()
  await expect(slip(page)).toContainText('On the wishlist cart: Matilda')
  await expect(item(page, 'Matilda')).toContainText('Matilda by Roald Dahl')
  expect((await api.places())['cart']).toEqual(['Matilda'])
})
