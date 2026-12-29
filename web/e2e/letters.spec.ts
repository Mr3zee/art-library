import { expect, type Page } from '@playwright/test'
import { Api, invite, newReader, type Reader } from './api.ts'
import { enter, ENGINE, expectOpen, isPlain, object, press, test } from './story.ts'

/** Two readers of the same library ask for the friendship, and Robin the first asks first. */
async function askTwice({ userName }: Reader) {
  for (const displayName of ['Robin the first', 'Robin the second']) {
    const other = await Api.create()
    await other.register({ ...newReader(), displayName }, await invite())
    await other.send('POST', 'friends/requests', { address: userName })
    await other.context.dispose()
  }
}

const letter = (page: Page) => page.locator('.letter-text:not([inert])')
const openedLetters = async (api: Api) => (await api.send<{ ids: string[] }>('GET', 'auth/opened-letters')).ids

/** Takes the front letter out of the rack. The letters that nobody opened are in front, the oldest one first. */
async function expectInFront(page: Page, name: string) {
  await press(object(page, 'letters'))
  await expect(letter(page)).toHaveAccessibleName(`Letter from ${name}`)
}

test('an opened letter stays opened after a reload', { tag: ENGINE }, async ({ page, reader, api }) => {
  await askTwice(reader)
  await enter(page)
  await expectInFront(page, 'Robin the first')
  await expect.poll(() => openedLetters(api)).toHaveLength(1)
  await page.reload()
  await expectOpen(page)
  await expectInFront(page, 'Robin the second')
  await expect.poll(() => openedLetters(api)).toHaveLength(2)
})

test('a letter that another device opened is behind the unopened one, and its ID goes away with the answer', async ({ page, reader, api }) => {
  await askTwice(reader)
  const { letters } = await api.send<{ letters: { id: string; displayName: string }[] }>('GET', 'friends')
  const first = letters.find(({ displayName }) => displayName === 'Robin the first')?.id ?? ''
  await api.send('POST', 'auth/opened-letters', { opened: [first] })
  await enter(page)
  await expectInFront(page, 'Robin the second')

  await api.send('POST', `friends/letters/${first}/decline`)
  await page.reload()
  await expect.poll(() => openedLetters(api)).not.toContain(first)
})

test('the television in the film room knows which letters another device opened', { tag: ENGINE }, async ({ page }) => {
  // This reader has only the room of the films, so the app starts there.
  const reader = newReader()
  const device = new Api(page.context().request)
  await device.send('POST', 'auth/register', { ...reader, inviteCode: await invite() })
  await device.send('PUT', 'library/wings/VIDEO')
  await askTwice(reader)
  await enter(page)
  const television = object(page, 'friends')
  await expect(television).toHaveAccessibleName('Television: your friends. A letter waits.')
  // The lists have a button for the letters, and the near view of the television has them in its row.
  const row = page.locator('.friends-set[data-open="true"] [data-card][aria-label^="Letter: "]')
  const openFirst = async (name: string) => {
    if (isPlain) return expectInFront(page, name)
    await press(television)
    await expect(row.first()).toHaveAccessibleName(new RegExp(name))
    await press(row.first())
  }
  await openFirst('Robin the first')
  await expect.poll(() => openedLetters(device)).toHaveLength(1)

  await page.reload()
  await expectOpen(page)
  await expect(television).toHaveAccessibleName('Television: your friends. A letter waits.')
  await openFirst('Robin the second')
  await expect.poll(() => openedLetters(device)).toHaveLength(2)

  const { letters } = await device.send<{ letters: { id: string }[] }>('GET', 'friends')
  await device.send('POST', 'auth/opened-letters', { opened: letters.map(({ id }) => id) })
  await page.reload()
  await expectOpen(page)
  await expect(television).toHaveAccessibleName('Television: your friends')
})
