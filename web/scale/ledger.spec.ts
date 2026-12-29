import { expect, type Page } from '@playwright/test'
import { passHour } from './passHour.ts'
import { openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'
import { goOn, stopRubberOver } from './rubber.ts'

const ledger = (page: Page) => page.getByRole('group', { name: 'Readers', exact: true })
const strip = (page: Page, user: string) => page.locator(`.ledger-side:not([inert]) .ledger-strip[aria-label^="${user}, "]`)
/** The strips that the reader can see and use now. */
const strips = (page: Page) => page.locator('.ledger-side:not([inert]) .ledger-strip')
const isLedgerHome = (page: Page) => page.evaluate(() => (window.desk.keeper as { isLedgerHome: boolean } | null)?.isLedgerHome)

/** Walks to the keeper's side. The keyboard also reaches a key that a narrow window shows only in part. */
async function goToLedger(page: Page, query: string) {
  await page.goto(`/?${query}`)
  await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await rest(page)
  await press(page, 'desk-call')
  await rest(page)
  await page.locator('[data-object="keeper-key"]').focus()
  await page.keyboard.press('Enter')
  await rest(page)
}

async function openLedger(page: Page, query: string) {
  await goToLedger(page, query)
  await page.locator('[data-object="keeper-ledger"]').focus()
  await page.keyboard.press('Enter')
  await expect(ledger(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
}

for (const [readers, shown] of [[1, 1], [20, 20], [200, 20]] as const) {
  test(`the ledger with ${String(readers)} readers has one strip for each, and the last one is there after the key End`, async ({ page }) => {
    await openLedger(page, `readers=${String(readers)}`)
    await expect(strips(page)).toHaveCount(shown)
    await expect(strip(page, 'reader')).toBeFocused()
    await page.keyboard.press('End')
    await rest(page)
    // The strips are in the order of the user names, so `reader99` is after `reader200`.
    await expect(strip(page, { 1: 'reader', 20: 'reader9', 200: 'reader99' }[readers])).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(ledger(page)).toHaveCount(0)
    await rest(page)
    expect(await isLedgerHome(page)).toBe(true)
    await expect(page.locator('[data-object="keeper-ledger"]')).toBeFocused()
  })
}

test('a letter goes to the next reader with it, also on another page, and Delete does nothing', async ({ page }) => {
  await openLedger(page, 'readers=34')
  for (let count = 0; count < 21; count++) {
    await page.keyboard.press('r')
    await rest(page)
  }
  await expect(strip(page, 'reader28')).toBeFocused()
  await page.keyboard.press('Delete')
  await rest(page)
  await expect(strip(page, 'reader28')).toBeFocused()
  await expect(strips(page)).toHaveCount(14)
})

test('a press beside the ledger puts it back, and the reader stays at the keeper\u2019s side', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await page.mouse.click(4, 200)
  await expect(ledger(page)).toHaveCount(0)
  await rest(page)
  expect(await isLedgerHome(page)).toBe(true)
  await expect(page.getByRole('region', { name: 'Keeper\u2019s side' })).toHaveCount(1)
})

test('a ledger whose readers don\'t load stays closed and says it, and it opens after they load', async ({ page }) => {
  await goToLedger(page, 'readers=12&readersFail=1')
  await press(page, 'keeper-ledger')
  await rest(page)
  const slip = page.getByRole('group', { name: 'Slip at the ledger' })
  await expect(slip.getByRole('alert')).toContainText('doesn\u2019t open at the moment')
  expect(await isLedgerHome(page)).toBe(true)
  await page.evaluate(() => { window.room.failReaders(false) })
  await slip.getByRole('button', { name: 'Try again' }).click()
  await expect(ledger(page)).toHaveAttribute('data-open', 'true')
  await expect(strips(page)).toHaveCount(12)
  await expect(slip).toHaveCount(0)
})

/** The places of the letters themselves, for `evaluateAll`. Their lines are higher, and in a low window the lines overlap. */
function inksOf(elements: Element[]) {
  const pen = document.createElement('canvas').getContext('2d')
  if (!pen) throw new Error('No canvas.')
  return elements.map((element) => {
    const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element)
    pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
    const { actualBoundingBoxAscent, actualBoundingBoxDescent, fontBoundingBoxAscent } = pen.measureText(element.textContent)
    const range = document.createRange()
    range.selectNodeContents(element)
    const [line, column] = [range.getBoundingClientRect(), element.getBoundingClientRect()]
    const base = line.top + fontBoundingBoxAscent
    return {
      text: element.textContent,
      lines: range.getClientRects().length,
      isCut: element.scrollWidth > element.clientWidth,
      left: Math.max(line.left, column.left),
      right: Math.min(line.right, column.right),
      top: base - actualBoundingBoxAscent,
      bottom: base + actualBoundingBoxDescent,
    }
  })
}
const boxesOf = (elements: Element[]) => elements.map((element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect()
  return { left, right, top, bottom }
})
type Box = ReturnType<typeof boxesOf>[number]
const isIn = (word: Box, paper: Box) => word.left >= paper.left && word.right <= paper.right && word.top >= paper.top && word.bottom <= paper.bottom
const meet = (one: Box, other: Box) => one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom

for (const [width, height] of [[1150, 650], [844, 390], [667, 375], [390, 844]] as const) {
  test(`the words at the foot of the ledger stay whole and touch nothing at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openLedger(page, 'readers=50')
    await page.keyboard.press('ArrowRight')
    await rest(page)
    const faults: string[] = []
    const seen: string[] = []
    for (const side of await page.locator('.ledger-side:not([inert])').all()) {
      const [sheet] = await side.evaluateAll(boxesOf)
      const papers = await side.locator('.ledger-strip').evaluateAll(boxesOf)
      const words = await side.locator('.ledger-foot button, .ledger-foot > :nth-child(2)').evaluateAll(inksOf)
      for (const [index, word] of words.entries()) {
        seen.push(word.text)
        if (word.lines !== 1) faults.push(`${word.text} has ${String(word.lines)} lines`)
        if (!sheet || !isIn(word, sheet)) faults.push(`${word.text} is past the page`)
        if (papers.some((paper) => meet(word, paper))) faults.push(`${word.text} is over a strip`)
        if (words.slice(index + 1).some((other) => meet(word, other))) faults.push(`${word.text} is over another word`)
      }
    }
    expect(faults).toEqual([])
    expect(seen).toEqual(expect.arrayContaining(['Close', 'Next page']))
  })
}

for (const [width, height] of [[1150, 650], [844, 390], [667, 375], [390, 844]] as const) {
  test(`no word of a strip touches another one at ${String(width)}x${String(height)}, also with the longest names`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openLedger(page, 'readers=6&longNames=1&invites=2')
    const faults: string[] = []
    let count = 0
    // The slips are on the second page, and a narrow window shows one page.
    for (;;) {
      const papers = await page.locator('.ledger-side:not([inert]) .ledger-strip').all()
      count += papers.length
      for (const paper of papers) {
        const [box] = await paper.evaluateAll(boxesOf)
        const isSlip = (await paper.getAttribute('aria-label'))?.startsWith('Open invite') === true
        const words = await paper.locator('> *').evaluateAll(inksOf)
        for (const [index, word] of words.entries()) {
          if (isSlip && word.isCut) faults.push(`${word.text} is cut`)
          if (!box || !isIn(word, box)) faults.push(`${word.text} leaves its strip`)
          for (const other of words.slice(index + 1)) if (meet(word, other)) faults.push(`${word.text} meets ${other.text}`)
        }
      }
      if (await page.getByRole('button', { name: 'Next page' }).count() === 0) break
      await page.keyboard.press('PageDown')
      await rest(page)
    }
    expect(count).toBe(10)
    expect(faults).toEqual([])
  })
}

for (const [width, height] of [[1150, 650], [844, 390], [667, 375], [390, 844]] as const) {
  test(`all words of a strip in the hand are on its paper at ${String(width)}x${String(height)}, also with the longest names`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openLedger(page, 'readers=6&longNames=1&domain=1')
    for (const [index, action] of [[0, 'Turn off'], [1, 'Delete']] as const) {
      await strips(page).filter({ hasText: 'long_name' }).nth(index).click()
      await rest(page)
      for (const step of ['out', action]) {
        if (step !== 'out') await word(page, action).click()
        await rest(page)
        const outside = await page.locator('.ledger-card-words').evaluate((paper) => {
          const sheet = paper.getBoundingClientRect()
          return [...paper.querySelectorAll('p, span, button')].filter((element) => {
            const range = document.createRange()
            range.selectNodeContents(element)
            const [text, box] = [range.getBoundingClientRect(), element.getBoundingClientRect()]
            // A long name ends with three dots at its column.
            const right = Math.min(text.right, Math.max(box.right, box.left))
            return text.width > 0 && (text.left < sheet.left || right > sheet.right || text.top < sheet.top || text.bottom > sheet.bottom || text.bottom > window.innerHeight)
          }).map(({ textContent }) => textContent)
        })
        expect(outside, step).toEqual([])
      }
      await word(page, 'Put back').click()
      await expect(card(page)).toHaveCount(0)
      await rest(page)
    }
  })
}

test('the room comes to rest when the ledger opens during the walk along the desk, and the walk ends after the ledger closes', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 600 })
  // The focus starts the walk to the ledger, and Enter comes before its end.
  await openLedger(page, 'readers=5')
  const places = () => page.evaluate(() => ({ walk: (window.desk as unknown as { walk: number }).walk, stops: (window.desk.keeper as { stops: number[] }).stops }))
  const open = await places()
  await page.keyboard.press('Escape')
  await expect.poll(() => isLedgerHome(page)).toBe(true)
  await rest(page)
  const closed = await places()
  expect(closed.walk).not.toBe(open.walk)
  expect(closed.stops).toContain(closed.walk)
})

test('in a low window, the slip with the reason is in front of the ledger and the key board', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 400 })
  await goToLedger(page, 'readers=12&readersFail=1')
  await press(page, 'keeper-ledger')
  await rest(page)
  await expect(page.getByRole('group', { name: 'Slip at the ledger' })).toBeVisible()
  const { slip, things } = await page.evaluate(() => {
    const { engine } = window.room
    const paper = engine.papers.all.find(({ element }) => element.matches('.ledger-slip'))
    if (!paper) throw new Error('The slip isn\u2019t in the scene.')
    return { slip: paper.group.position.z, things: (window.desk.keeper as { front: number }).front }
  })
  expect(slip).toBeGreaterThan(things)
})

/** The paper strip in the hand, or the slip of an open invite. */
const card = (page: Page) => page.getByRole('group', { name: /^(Paper strip of |Slip of an open invite$)/ })
const word = (page: Page, name: string) => card(page).getByRole('button', { name: new RegExp(`^${name}`) })

/** Takes the strip of a reader out of its slits, and waits until it is unfolded. */
async function takeOut(page: Page, user: string) {
  await strip(page, user).click()
  await expect(word(page, 'Put back')).toBeEnabled()
  await expect(card(page)).not.toHaveAttribute('inert')
  await rest(page)
}

test('"Turn off" needs two presses, and "Turn on" needs one', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await takeOut(page, 'reader2')
  await word(page, 'Turn off').click()
  await expect(card(page).getByRole('alert')).toContainText('reader2 can\u2019t sign in')
  await expect(word(page, 'Turn reader2 off')).toBeFocused()
  await rest(page)
  await word(page, 'Turn reader2 off').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strip(page, 'reader2')).toHaveAttribute('data-state', 'OFF')
  await expect(strip(page, 'reader2')).toBeFocused()
  await takeOut(page, 'reader2')
  await word(page, 'Turn on').click()
  await expect(card(page)).toHaveCount(0)
  await expect(strip(page, 'reader2')).toHaveAttribute('data-state', 'ACTIVE')
})

test('a deleted reader is gone, and the strips below move up', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await takeOut(page, 'reader5')
  await word(page, 'Delete').click()
  await expect(card(page).getByRole('alert')).toContainText('gone for good')
  await rest(page)
  await word(page, 'Delete reader5 for good').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strip(page, 'reader5')).toHaveCount(0)
  await expect(strips(page)).toHaveCount(11)
  await expect(strip(page, 'reader6')).toBeFocused()
})

test('the desk hides no word of a strip that lies in front of it', async ({ page }) => {
  await openLedger(page, 'readers=10')
  await takeOut(page, 'reader10')
  const cut = await page.locator('.ledger-card').evaluate((element) => getComputedStyle(element).clipPath)
  expect(cut).toBe('none')
})

test('a double click and a held key delete nobody', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await takeOut(page, 'reader5')
  await word(page, 'Delete').dblclick()
  await rest(page)
  await expect(word(page, 'Delete reader5 for good')).toBeFocused()
  await word(page, 'Put back').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await takeOut(page, 'reader5')
  await word(page, 'Delete').focus()
  // The second `down` without an `up` is the repeat of a held key.
  for (let count = 0; count < 5; count++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await rest(page)
  await expect(word(page, 'Delete reader5 for good')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strips(page)).toHaveCount(12)
  await expect(strip(page, 'reader5')).toBeFocused()
})

test('the strip of the administrator has no actions and stays in the ledger', async ({ page }) => {
  await openLedger(page, 'readers=3')
  await strip(page, 'reader').click()
  await strip(page, 'reader').press('Enter')
  await rest(page)
  await expect(card(page)).toHaveCount(0)
  await expect(strip(page, 'reader')).not.toHaveRole('button')
})

test('a reader who is on again in another tab isn\u2019t deleted, and the strip shows it', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await takeOut(page, 'reader5')
  await page.evaluate(() => { window.room.changeAccountElsewhere('reader5', 'ACTIVE') })
  await word(page, 'Delete').click()
  await rest(page)
  await word(page, 'Delete reader5 for good').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strips(page)).toHaveCount(12)
  await expect(strip(page, 'reader5')).toHaveAttribute('data-state', 'ACTIVE')
})

test('the strip of a reader whom another tab deleted tears after the next press', async ({ page }) => {
  await openLedger(page, 'readers=12')
  await takeOut(page, 'reader5')
  await page.evaluate(() => { window.room.changeAccountElsewhere('reader5', null) })
  await word(page, 'Turn on').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strips(page)).toHaveCount(11)
  await expect(strip(page, 'reader5')).toHaveCount(0)
})

test('the box "Other libraries" is only there with a domain, and one press changes it', async ({ page }) => {
  await openLedger(page, 'readers=3&domain=1')
  await takeOut(page, 'reader2')
  const box = card(page).getByRole('switch', { name: 'Other libraries' })
  const isOn = await box.getAttribute('aria-checked')
  await box.click()
  await expect(box).toHaveAttribute('aria-checked', isOn === 'true' ? 'false' : 'true')
  await rest(page)
  await openLedger(page, 'readers=3')
  await takeOut(page, 'reader2')
  await expect(box).toHaveCount(0)
})

test.describe('with a clock that the test holds', () => {
  test.use({ clock: 'counted' })
  test('a second press on the box "Other libraries" below the rubber writes its tick again', async ({ page }) => {
    await openLedger(page, 'readers=3&domain=1')
    await takeOut(page, 'reader2')
    const box = card(page).getByRole('switch', { name: 'Other libraries' })
    if (await box.getAttribute('aria-checked') === 'false') await box.click()
    await rest(page)
    await expect(box).toHaveAttribute('aria-checked', 'true')
    // The rubber takes away only the tick, and the words of the switch are far longer.
    const { x, y } = await stopRubberOver(page, box.locator('.ink-square'), () => box.click())
    expect(await page.locator('.ledger-card-words').evaluate((words) => words.style.mask), 'the rubber hides the words below it').toContain('rubber')
    await page.mouse.click(x, y)
    await goOn(page)
    await expect(box).toHaveAttribute('aria-checked', 'true')
    await rest(page)
    await expect(card(page).locator('[data-written="true"]')).toHaveCount(1)
    await expect(page.locator('mask[id^="rubber"]')).toHaveCount(0)
  })
})

/** The sheet of the envelope with the link for a new password. */
const sheet = (page: Page) => page.getByRole('group', { name: /^Envelope for / })
const onSheet = (page: Page, name: string) => sheet(page).getByRole('button', { name })

/** The next copies go to `window.copied` and not to the clipboard of the computer. @param isAllowed without it, the browser gives no clipboard */
const catchCopies = (page: Page, isAllowed = true) => page.evaluate((isAllowed) => {
  const writeText = (text: string) => {
    if (!isAllowed) return Promise.reject(new Error('No clipboard.'))
    Object.assign(window, { copied: text })
    return Promise.resolve()
  }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
}, isAllowed)

/** Takes a blank envelope for a reader, and lets the library write the link. */
async function writeLink(page: Page, user: string) {
  await takeOut(page, user)
  await word(page, 'New password').click()
  await expect(onSheet(page, 'Write the link')).toBeFocused()
  await rest(page)
  await onSheet(page, 'Write the link').click()
  await expect(onSheet(page, 'Copy')).toBeFocused()
}

test('a blank envelope goes back, and no link exists', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await takeOut(page, 'reader2')
  await word(page, 'New password').click()
  await expect(onSheet(page, 'Write the link')).toBeFocused()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(word(page, 'New password')).toBeFocused()
  await expect(word(page, 'Cancel the link')).toHaveCount(0)
})

test('the link for a new password is on its sheet and in the clipboard, and nowhere else', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await catchCopies(page)
  await writeLink(page, 'reader2')
  await onSheet(page, 'Copy').click()
  await expect(sheet(page)).toContainText('Copied')
  const link = await page.evaluate(() => (window as unknown as { copied: string }).copied)
  const secret = link.split('code=')[1] ?? ''
  expect(secret.length).toBeGreaterThan(20)
  const find = () => page.evaluate((secret) => ({
    markup: document.documentElement.outerHTML.includes(secret),
    fields: [...document.querySelectorAll('input, textarea')].some((field) => (field as HTMLInputElement).value.includes(secret)),
    address: location.href.includes(secret) || JSON.stringify(history.state).includes(secret),
    storage: JSON.stringify([localStorage, sessionStorage]).includes(secret),
    hook: JSON.stringify(window.desk.keeper).includes(secret),
  }), secret)
  const nowhere = { markup: false, fields: false, address: false, storage: false, hook: false }
  expect(await find()).toEqual(nowhere)
  await rest(page)
  await onSheet(page, 'Seal it').click()
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await expect(card(page)).toContainText('A link for a new password works until')
  await expect(word(page, 'New password')).toBeFocused()
  expect(await find()).toEqual(nowhere)
})

test('a sheet whose link nobody copied closes only after the second press', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await writeLink(page, 'reader2')
  await rest(page)
  await onSheet(page, 'Seal it').dblclick()
  await expect(sheet(page).getByRole('alert')).toContainText('copy the link yet')
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await expect(word(page, 'Cancel the link')).toBeVisible()
})

test('without a clipboard, the complete link is selected in a field, and the field goes with the sheet', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await catchCopies(page, false)
  await writeLink(page, 'reader2')
  await onSheet(page, 'Copy').click()
  const field = page.getByRole('textbox', { name: 'Link for a new password' })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(/\/password#code=/)
  expect(await field.evaluate((element: HTMLTextAreaElement) => element.selectionEnd - element.selectionStart === element.value.length)).toBe(true)
  await rest(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
})

test('two motions cancel a link: the envelope comes out from behind its strip, and it tears', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await writeLink(page, 'reader2')
  await rest(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await word(page, 'Cancel the link').click()
  await expect(word(page, 'Tear the envelope')).toBeFocused()
  await rest(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await expect(card(page)).toContainText('A link for a new password works until')
  await rest(page)
  await word(page, 'Cancel the link').click()
  await expect(word(page, 'Tear the envelope')).toBeFocused()
  await rest(page)
  await word(page, 'Tear the envelope').click()
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await expect(word(page, 'Cancel the link')).toHaveCount(0)
  await expect(word(page, 'New password')).toBeFocused()
})

test('the strip of a reader with an open link says when it ends, and a press on its envelope takes it', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await expect(strip(page, 'reader2')).not.toContainText('link until')
  await writeLink(page, 'reader2')
  await rest(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await rest(page)
  await word(page, 'Put back').click()
  await expect(card(page)).toHaveCount(0)
  await expect(strip(page, 'reader2')).toContainText('link until')
  await expect(strip(page, 'reader2')).toHaveAttribute('aria-label', /, link until /)
  await expect(strip(page, 'reader2')).toBeFocused()
  await rest(page)
  // The envelope sticks out at the outer edge of the left page.
  const box = await strip(page, 'reader2').boundingBox()
  if (!box) throw new Error('The strip has no place.')
  await page.mouse.click(box.x - box.height / 4, box.y + box.height / 2)
  await expect(word(page, 'Cancel the link')).toBeVisible()
  await rest(page)
  await word(page, 'Cancel the link').click()
  await expect(word(page, 'Tear the envelope')).toBeFocused()
  await rest(page)
  await word(page, 'Tear the envelope').click()
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await word(page, 'Put back').click()
  await expect(card(page)).toHaveCount(0)
  await expect(strip(page, 'reader2')).not.toContainText('link until')
})

test('when the hour of a link is over, its seal breaks, the envelope goes, and a pen line goes through the time', async ({ page }) => {
  // The demo has an open link of this reader.
  await openLedger(page, 'readers=5')
  await expect(strip(page, 'reader4')).toContainText('link until')
  await passHour(page)
  await expect(strip(page, 'reader4')).toHaveAttribute('aria-label', /, link is too old$/)
  await rest(page)
  await expect(strip(page, 'reader4').locator('.ledger-state')).toHaveAttribute('data-struck', /wet|dry/)
  await expect(strip(page, 'reader4')).toContainText('link until')
  expect(await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map(({ textContent }) => textContent).join(' ').split('too old').length)).toBe(2)
  await takeOut(page, 'reader4')
  await expect(card(page)).toContainText('The link for reader4 is too old now.')
  await expect(word(page, 'Cancel the link')).toHaveCount(0)
})

test('a link that ends while its strip is in the hand changes the words on the strip', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await takeOut(page, 'reader4')
  await expect(card(page)).toContainText('A link for a new password works until')
  await passHour(page)
  await expect(card(page)).toContainText('The link for reader4 is too old now.')
  await expect(word(page, 'Cancel the link')).toHaveCount(0)
})

/** The words of the strip and of the pages that the sheet or the envelope covers only in part. */
const cutWords = (page: Page) => page.evaluate(() => {
  const paper = document.querySelector('.ledger-envelope')?.getBoundingClientRect()
  if (!paper) throw new Error('No envelope is in the hand.')
  return [...document.querySelectorAll('.ledger-card-words button, .ledger-foot button')].filter((button) => {
    const box = button.getBoundingClientRect()
    const isApart = box.right <= paper.left || box.left >= paper.right || box.bottom <= paper.top || box.top >= paper.bottom
    const isInside = box.left >= paper.left && box.right <= paper.right && box.top >= paper.top && box.bottom <= paper.bottom
    return !isApart && !isInside
  }).map(({ textContent }) => textContent)
})

for (const [width, height] of [[1440, 860], [820, 600], [844, 390], [667, 375], [420, 760]] as const) {
  test(`the sheet with the link cuts no word of the strip in half at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openLedger(page, 'readers=9')
    await writeLink(page, 'reader3')
    await rest(page)
    expect(await cutWords(page)).toEqual([])
  })
}

test('while the sheet is in the hand, no press and no key reaches the strip or the pages', async ({ page }) => {
  await openLedger(page, 'readers=20')
  await writeLink(page, 'reader3')
  await rest(page)
  for (const name of ['New password', 'Cancel the link', 'Turn off', 'Put back']) {
    const box = await page.locator('.ledger-card-words').getByText(name, { exact: true }).boundingBox()
    if (!box) throw new Error(`The strip has no word "${name}".`)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  await expect(sheet(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Turn reader3 off' })).toHaveCount(0)
  await onSheet(page, 'Copy').focus()
  for (let key = 0; key < 12; key++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('.ledger-card, .ledger-side') === null)).toBe(true)
  }
})

test('a press on the sealed envelope reaches no strip below it', async ({ page }) => {
  await openLedger(page, 'readers=20')
  await writeLink(page, 'reader12')
  await rest(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await word(page, 'Cancel the link').click()
  await expect(word(page, 'Tear the envelope')).toBeFocused()
  await rest(page)
  const below = await page.evaluate(() => {
    const paper = document.querySelector('.ledger-envelope')?.getBoundingClientRect()
    return [...document.querySelectorAll('.ledger-strip')].map((strip) => strip.getBoundingClientRect())
      .map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))
      .filter(({ x, y }) => paper && x > paper.left && x < paper.right && y > paper.top && y < paper.bottom)
  })
  expect(below.length).toBeGreaterThan(2)
  for (const { x, y } of below) await page.mouse.click(x, y)
  await expect(page.getByRole('group', { name: /^Paper strip of / })).toHaveCount(1)
  await expect(page.getByRole('group', { name: 'Paper strip of reader12' })).toBeVisible()
  await expect(word(page, 'Tear the envelope')).toBeVisible()
})

test('the envelope goes through nothing on its complete way', async ({ page }) => {
  await openLedger(page, 'readers=5')
  await catchCopies(page)
  await page.evaluate(() => { window.room.watchCollisions() })
  await writeLink(page, 'reader2')
  await onSheet(page, 'Copy').click()
  await rest(page)
  await onSheet(page, 'Seal it').click()
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  await word(page, 'Cancel the link').click()
  await expect(word(page, 'Tear the envelope')).toBeFocused()
  await rest(page)
  await word(page, 'Tear the envelope').click()
  await expect(page.locator('.ledger-envelope')).toHaveCount(0)
  const report = await page.evaluate(() => window.room.stopCollisions())
  expect(report?.samples).toBeGreaterThan(100)
  expect(report?.collisions.filter(({ first, second }) => `${first} ${second}`.includes('ledger-envelope'))).toEqual([])
})

test('without the 3D scene, the keyboard writes a link, seals it, and cancels it', async ({ page }) => {
  await openWithoutScene(page, '/?readers=5')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await strip(page, 'reader2').click()
  await expect(word(page, 'New password')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(onSheet(page, 'Write the link')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(onSheet(page, 'Copy')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet(page).getByRole('alert')).toContainText('copy the link yet')
  await page.keyboard.press('Escape')
  await expect(card(page)).toContainText('A link for a new password works until')
  await word(page, 'Cancel the link').click()
  await word(page, 'Tear the envelope').click()
  await expect(word(page, 'Cancel the link')).toHaveCount(0)
})

test('without the 3D scene, the time of a link that is too old is struck at once', async ({ page }) => {
  await openWithoutScene(page, '/?readers=5')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(strip(page, 'reader4')).toContainText('link until')
  await passHour(page)
  await expect(strip(page, 'reader4').locator('[data-struck] .crossed-strokes')).toHaveCount(1)
  await expect(strip(page, 'reader4')).toHaveAttribute('aria-label', /, link is too old$/)
})

const tab = (page: Page, name: string) => page.locator('.ledger-side:not([inert])').getByRole('button', { name: name === 'Invites' ? name : `Readers with ${name}`, exact: true })

test('the strips are in the order of the user names, and a thumb tab goes to the first one with its letter in one turn', async ({ page }) => {
  await openLedger(page, 'names=1&invites=3')
  expect((await strips(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')?.split(', ')[0]))).slice(0, 4)).toEqual(['4th_floor', 'ada', 'agnes', 'alma'])
  await tab(page, 'P').click()
  await rest(page)
  await expect(strip(page, 'paula')).toBeFocused()
  // The tab went over with its leaf, and the first tab is at the other edge now.
  await tab(page, '#').click()
  await rest(page)
  await expect(strip(page, '4th_floor')).toBeFocused()
  await expect(tab(page, 'Q')).toHaveCount(0)
})

test('the tab "Invites" opens the page of the slips, and no reader is on it', async ({ page }) => {
  await openLedger(page, 'names=1&invites=3')
  await tab(page, 'Invites').focus()
  await page.keyboard.press('Enter')
  await rest(page)
  await expect(slips(page).first()).toBeFocused()
  const side = page.locator('.ledger-side:not([inert])').filter({ hasText: 'Open invite' })
  await expect(side).toHaveCount(1)
  await expect(side.locator('.ledger-strip')).toHaveCount(3)
})

test('where the ledger shows one page, all tabs stay at its edge, also those of the turned pages', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await openLedger(page, 'names=1&invites=3')
  const names = () => page.locator('.ledger-side:not([inert]) .ledger-tab').evaluateAll((tabs) => tabs.map(({ textContent }) => textContent))
  const first = await names()
  expect(first).toEqual(expect.arrayContaining(['#', 'Invites']))
  await tab(page, 'Invites').click()
  await rest(page)
  await expect(slips(page).first()).toBeFocused()
  expect(await names()).toEqual(first)
  for (const box of await page.locator('.ledger-side:not([inert]) .ledger-tab').evaluateAll(boxesOf)) expect(box.right).toBeLessThanOrEqual(667)
  await tab(page, '#').click()
  await rest(page)
  await expect(strip(page, '4th_floor')).toBeFocused()
})

test('while a strip is in the hand, a press on a tab turns no page', async ({ page }) => {
  await openLedger(page, 'names=1&invites=3')
  const [box] = await tab(page, 'W').evaluateAll(boxesOf)
  if (!box) throw new Error('The tab has no place.')
  await takeOut(page, 'bruno')
  await expect(tab(page, 'W')).toHaveCount(0)
  await expect(page.locator('.ledger-tab').filter({ hasText: 'W' })).toBeVisible()
  await page.mouse.click((box.left + box.right) / 2, (box.top + box.bottom) / 2)
  await rest(page)
  await expect(page.locator('.ledger-strip[aria-label^="bruno, "]')).toHaveCount(1)
  await expect(page.locator('.ledger-strip[aria-label^="walter, "]')).toHaveCount(0)
})

test('without the 3D scene, the tabs are buttons at the edge of the page', async ({ page }) => {
  await openWithoutScene(page, '/?names=1&invites=3')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await tab(page, 'P').click()
  await expect(strip(page, 'paula')).toBeFocused()
  await tab(page, 'Invites').click()
  await expect(slips(page).first()).toBeFocused()
})

const newWord = (page: Page) => page.locator('.ledger-side:not([inert])').getByRole('button', { name: / new$/ })

test('a reader who came after the last look is new during one complete look, and not at the next one', async ({ page }) => {
  await openLedger(page, 'names=1')
  await expect(newWord(page)).toHaveText('8 new')
  await expect(strip(page, 'beatrice')).toHaveAttribute('aria-label', /, New$/)
  await expect(strip(page, 'ada')).not.toContainText('New')
  await newWord(page).click()
  await rest(page)
  await expect(strip(page, 'beatrice')).toBeFocused()
  await newWord(page).click()
  await rest(page)
  await expect(strip(page, 'edith')).toBeFocused()
  // A change during the look doesn't end it.
  await takeOut(page, 'edith')
  await word(page, 'Turn off').click()
  // The second motion starts only after the first one ends.
  await rest(page)
  await word(page, 'Turn edith off').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strip(page, 'edith')).toHaveAttribute('aria-label', /, New, Off$/)
  await page.keyboard.press('Escape')
  await expect(ledger(page)).toHaveCount(0)
  await rest(page)
  await page.locator('[data-object="keeper-ledger"]').press('Enter')
  await expect(ledger(page)).toHaveAttribute('data-open', 'true')
  await rest(page)
  await expect(newWord(page)).toHaveCount(0)
  await expect(strip(page, 'beatrice')).not.toContainText('New')
})

test('without the 3D scene, a reader is new during one look too', async ({ page }) => {
  await openWithoutScene(page, '/?names=1')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(newWord(page)).toHaveText('8 new')
  await page.keyboard.press('Escape')
  await expect(ledger(page)).toHaveCount(0)
  await page.locator('[data-object="keeper-ledger"]').press('Enter')
  await expect(strip(page, 'beatrice')).toBeVisible()
  await expect(newWord(page)).toHaveCount(0)
})

/** The slips of the open invites, on the pages after the readers. */
const slips = (page: Page) => strips(page).filter({ hasText: 'Open invite' })

test('a slip of an open invite says its end and its maker, and it can go back without a change', async ({ page }) => {
  await openLedger(page, 'readers=3&invites=2')
  await expect(strips(page)).toHaveCount(5)
  await expect(slips(page)).toHaveCount(2)
  await expect(slips(page).first()).toHaveAccessibleName(/^Open invite, until .+, made by reader$/)
  await slips(page).first().click()
  await expect(word(page, 'Cancel this invite')).toBeFocused()
  await rest(page)
  await word(page, 'Put back').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(slips(page)).toHaveCount(2)
  await expect(slips(page).first()).toBeFocused()
})

test('two motions cancel an invite: the slip comes out and tears, and the next one moves up', async ({ page }) => {
  await openLedger(page, 'readers=9&invites=3')
  await expect(strips(page)).toHaveCount(12)
  await slips(page).first().click()
  await expect(word(page, 'Cancel this invite')).toBeFocused()
  await rest(page)
  await word(page, 'Cancel this invite').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(slips(page)).toHaveCount(2)
  await expect(slips(page).first()).toBeFocused()
  await expect(strips(page)).toHaveCount(11)
})

test('the slip of an invite that somebody used tears after the next press', async ({ page }) => {
  await openLedger(page, 'readers=3&invites=1')
  await slips(page).click()
  await expect(word(page, 'Cancel this invite')).toBeFocused()
  await page.evaluate(() => { window.room.useInvitesElsewhere() })
  await rest(page)
  await word(page, 'Cancel this invite').click()
  await expect(card(page)).toHaveCount(0)
  await rest(page)
  await expect(strips(page)).toHaveCount(3)
})

test('without the 3D scene, two presses cancel an invite too', async ({ page }) => {
  await openWithoutScene(page, '/?readers=3&invites=2')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await slips(page).first().click()
  await word(page, 'Cancel this invite').click()
  await expect(card(page)).toHaveCount(0)
  await expect(slips(page)).toHaveCount(1)
})

test('without the 3D scene, two presses delete a reader too', async ({ page }) => {
  await openWithoutScene(page, '/?readers=12')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await strip(page, 'reader5').click()
  await word(page, 'Delete').click()
  await word(page, 'Delete reader5 for good').click()
  await expect(card(page)).toHaveCount(0)
  await expect(strips(page)).toHaveCount(11)
  await expect(strip(page, 'reader6')).toBeFocused()
})

test('without the 3D scene, the ledger has the same strips and gives the focus back', async ({ page }) => {
  await openWithoutScene(page, '/?readers=14')
  for (const name of ['desk-call', 'keeper-key', 'keeper-ledger']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
  }
  await expect(strips(page)).toHaveCount(14)
  await expect(strip(page, 'reader')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(ledger(page)).toHaveCount(0)
  await expect(page.locator('[data-object="keeper-ledger"]')).toBeFocused()
})
