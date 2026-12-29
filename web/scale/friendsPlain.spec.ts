import { expect, type Page } from '@playwright/test'
import { announced, openWithoutScene, test } from './room.ts'

/** Without WebGL, each room shows the friends as plain pages. No function is missing there. */
const ROOMS = ['books', 'films'] as const

const rack = (page: Page) => page.locator('[data-object="friends"]')
const book = (page: Page) => page.locator('.address-book')
const cardOn = (page: Page, address: string) => book(page).locator('.book-card[data-card]:not([data-empty])').filter({ hasText: address })
const inHand = (page: Page) => page.locator('.friend-card:not([inert])')
const letter = (page: Page) => page.locator('.letter-text:not([inert])')
const answer = (page: Page, name: string) => letter(page).getByRole('button', { name, exact: true })
const word = (page: Page, name: string) => inHand(page).getByRole('button', { name, exact: true })

async function openBook(page: Page, room: string, query = 'friends=1&hidden=2') {
  await openWithoutScene(page, `/?room=${room}&${query}`)
  await rack(page).click()
  await expect(book(page)).toHaveAttribute('data-open', 'true')
}

/** Goes to the page of the friend, and takes the card. */
async function take(page: Page, address: string) {
  await page.keyboard.press(address.charAt(0))
  await cardOn(page, address).click()
  await expect(inHand(page)).toBeVisible()
}

/** Opens the letters one after the other, and puts each back, until one is about this. */
async function openLetterOf(page: Page, text: string) {
  const button = page.locator('[data-object="letters"]')
  await expect(button).toHaveAccessibleName('Letters: a letter waits')
  for (let count = 0; count < 15; count++) {
    await button.click()
    await expect(letter(page)).toHaveCount(1)
    if ((await letter(page).innerText()).includes(text)) return
    await answer(page, 'Put it back').click()
    await expect(page.locator('.letter')).toHaveCount(0)
    await expect(button).toBeFocused()
  }
  throw new Error(`No letter is about ${text}.`)
}

/** Opens each letter once. @returns the first lines */
async function titlesOf(page: Page): Promise<string[]> {
  const titles: string[] = []
  for (;;) {
    await page.locator('[data-object="letters"]').click()
    const title = await letter(page).locator('.friend-name').innerText()
    await answer(page, 'Put it back').click()
    await expect(page.locator('.letter')).toHaveCount(0)
    if (titles.includes(title)) return titles
    titles.push(title)
  }
}

for (const room of ROOMS) {
  test.describe(`without WebGL, in the room "${room}"`, () => {
    test('two presses remove a friend, and one press doesn\'t', async ({ page }) => {
      await openBook(page, room)
      await take(page, 'kim@b.example')
      await word(page, 'Remove').click()
      await expect(inHand(page).getByRole('alert')).toContainText('Kim')
      await word(page, 'Put back').click()
      await expect(cardOn(page, 'kim@b.example')).toHaveCount(1)
      await take(page, 'kim@b.example')
      await word(page, 'Remove').click()
      await word(page, 'Tear the card').click()
      await expect(inHand(page)).toHaveCount(0)
      await expect(cardOn(page, 'kim@b.example')).toHaveCount(0)
    })

    test('a blocked friend is on the last page, and a stroke takes the address off it', async ({ page }) => {
      await openBook(page, room)
      await take(page, 'kim@b.example')
      await word(page, 'Block').click()
      await word(page, 'Tear the card').click()
      await expect(inHand(page)).toHaveCount(0)
      await page.keyboard.press('End')
      const strike = book(page).getByRole('button', { name: 'Strike out kim@b.example' })
      await strike.click()
      await expect(strike).toHaveCount(0)
    })

    test('a new lock needs the word of the reader', async ({ page }) => {
      await openBook(page, room)
      await take(page, 'noor@newlock.example')
      await word(page, 'It is right').click()
      await expect(inHand(page)).toHaveCount(0)
      await expect(cardOn(page, 'noor@newlock.example')).not.toContainText('New lock')
    })

    test('a request goes out, and two presses take it back', async ({ page }) => {
      await openBook(page, room)
      await page.keyboard.press('ArrowRight')
      await book(page).locator('[data-empty]').click()
      await inHand(page).getByRole('textbox').fill('zoe@b.example')
      await word(page, 'Turn the card over').click()
      await word(page, 'Send the card').click()
      await expect(announced(page)).toHaveText('The card to zoe@b.example is sent.')
      await take(page, 'zoe@b.example')
      await word(page, 'Rub it out').click()
      await word(page, 'Rub it all out').click()
      await expect(inHand(page)).toHaveCount(0)
      await expect(cardOn(page, 'zoe@b.example')).toHaveCount(0)
      // The book hides a rubbed card itself. A book that opens again shows what the server knows.
      await page.keyboard.press('Escape')
      await expect(book(page)).toHaveCount(0)
      await rack(page).click()
      await expect(book(page)).toHaveAttribute('data-open', 'true')
      await page.keyboard.press('k')
      await expect(cardOn(page, 'kim@b.example')).toBeFocused()
      await page.keyboard.press('z')
      await expect(cardOn(page, 'zoe@b.example')).toHaveCount(0)
    })

    test('an invite gives its link one time, and two presses end it', async ({ page }) => {
      await openBook(page, room)
      await page.keyboard.press('Home')
      const given = book(page).getByRole('button', { name: /^Calling card with the end/ })
      const before = await given.count()
      await book(page).getByRole('button', { name: 'Take a calling card' }).click()
      await word(page, 'Write a link').click()
      await expect(word(page, 'Copy the link')).toBeVisible()
      await word(page, 'Put away').click()
      await expect(given).toHaveCount(before + 1)
      await given.first().click()
      await expect(word(page, 'Copy the link')).toHaveCount(0)
      await word(page, 'Tear it up').click()
      await word(page, 'Tear the card').click()
      await expect(given).toHaveCount(before)
    })

    test('the reader decides what friends see, and shows a hidden item again', async ({ page }) => {
      await openBook(page, room)
      await page.keyboard.press('Home')
      const box = book(page).locator('.book-side:not([inert])').getByRole('switch').first()
      const before = await box.getAttribute('aria-checked')
      await box.click()
      await expect(box).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true')
      const show = book(page).getByRole('button', { name: /^Show .+ to friends again$/ })
      for (let turns = 0; turns < 6 && (await show.count()) === 0; turns++) await page.keyboard.press('ArrowRight')
      const label = (await show.first().getAttribute('aria-label')) ?? ''
      await show.first().click()
      await expect(book(page).getByRole('button', { name: label })).toHaveCount(0)
    })

    test('the reader accepts a request, and the friend is in the book', async ({ page }) => {
      await openWithoutScene(page, `/?room=${room}&friends=1`)
      await openLetterOf(page, 'Oskar Lind asks')
      await answer(page, 'Accept').click()
      await expect(page.locator('.letter')).toHaveCount(0)
      await expect(cardOn(page, 'Oskar Lind')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(book(page)).toHaveCount(0)
      expect(await titlesOf(page)).not.toContain('Oskar Lind asks to be your friend')
    })

    test('two presses decline a request, and one press doesn\'t', async ({ page }) => {
      await openWithoutScene(page, `/?room=${room}&friends=1`)
      await openLetterOf(page, 'Oskar Lind asks')
      await answer(page, 'Decline').click()
      await expect(letter(page).getByRole('alert')).toContainText('Oskar Lind')
      await answer(page, 'Tear the letter').click()
      await expect(page.locator('.letter')).toHaveCount(0)
      const titles = await titlesOf(page)
      expect(titles).not.toContain('Oskar Lind asks to be your friend')
      expect(titles).toContain('Finn asks to be your friend')
    })

    test('a letter that is put away is gone, and the others wait', async ({ page }) => {
      await openWithoutScene(page, `/?room=${room}&friends=1`)
      await openLetterOf(page, 'You can have friends now')
      await answer(page, 'Put away').click()
      await expect(page.locator('.letter')).toHaveCount(0)
      const titles = await titlesOf(page)
      expect(titles).not.toContain('You can have friends now')
      expect(titles).toContain('A new password')
    })

    test('a visit starts from a friend, and the reader comes home', async ({ page }) => {
      await openBook(page, room)
      await take(page, 'kim@b.example')
      await word(page, 'Visit').click()
      await expect(book(page)).toHaveCount(0)
      const library = page.getByRole('heading', { name: 'Library of Kim, kim@b.example' })
      await expect(library).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(library).toHaveCount(0)
      await expect(rack(page)).toHaveCount(1)
    })

    test('the keyboard opens the friends, takes one, and steps back one thing at a time', async ({ page }) => {
      await openWithoutScene(page, `/?room=${room}&friends=1`)
      await rack(page).focus()
      await page.keyboard.press('Enter')
      await expect(book(page)).toHaveAttribute('data-open', 'true')
      await page.keyboard.press('k')
      await expect(cardOn(page, 'kim@b.example')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(inHand(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(inHand(page)).toHaveCount(0)
      await expect(cardOn(page, 'kim@b.example')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(book(page)).toHaveCount(0)
      await expect(rack(page)).toBeFocused()
    })

    test('a second Escape closes the friends while the first one still puts the card back', async ({ page }) => {
      await openBook(page, room)
      await take(page, 'kim@b.example')
      // The second key comes when the card is shut, and before it is gone.
      const wasOnItsWay = await page.evaluate(async () => {
        const press = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        press()
        for (let steps = 0; steps < 20 && !document.querySelector('.friend-card[inert]'); steps++) await Promise.resolve()
        const isThere = document.querySelector('.friend-card[inert]') !== null
        press()
        return isThere
      })
      expect(wasOnItsWay).toBe(true)
      await expect(book(page)).toHaveCount(0)
    })
  })
}
