import { expect, type Page } from '@playwright/test'
import { press, rest } from './room.ts'

const letter = (page: Page) => page.locator('.letter-text:not([inert])')

/** Takes the front letter. In the demo, it is the one that friends exist, because it is always the oldest. */
export async function openLetter(page: Page) {
  await press(page, 'letters')
  await expect(letter(page)).toHaveCount(1)
  await rest(page)
}

/** Puts letters behind the others until the front one is about this. */
export async function openLetterOf(page: Page, text: string) {
  for (let count = 0; count < 15; count++) {
    await openLetter(page)
    if ((await letter(page).innerText()).includes(text)) return
    await page.keyboard.press('Escape')
    await rest(page)
  }
  throw new Error(`No letter is about ${text}.`)
}
