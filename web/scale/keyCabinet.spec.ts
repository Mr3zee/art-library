import { expect, type Page } from '@playwright/test'
import { serve } from './keeperServer.ts'
import { openWithoutScene, press, rest, START_LIMIT, test } from './room.ts'
import { openHome } from './visits.ts'
import { expectSolid } from './watch.ts'

/** The key cabinet at the keeper's side, see "The key cabinet" in `docs/admin-room.md`. */

const OLD = 'abcdefghijklmnopqrstuvwxyz'
const NEW = 'zyxwvutsrqponmlkjihgfedcba'
const inGroups = (id: string) => id.match(/.{1,4}/g)?.join(' ') ?? ''

const face = (page: Page) => page.getByRole('group', { name: 'Key cabinet', exact: true })
const part = (page: Page, name: 'IN_USE' | 'COPY' | 'NEXT' | 'DOCUMENT') => face(page).locator(`[data-part="${name}"]`)
const status = (page: Page) => face(page).getByRole('status')
const slip = (page: Page) => page.getByRole('group', { name: 'Slip at the key cabinet' })
const word = (page: Page, name: string) => slip(page).getByRole('button', { name, exact: true })
const sheet = (page: Page) => page.getByRole('group', { name: 'Document of this library' })
const cabinet = (page: Page) => page.evaluate(() => (window.desk.keeper as unknown as { cabinet: { door: number; keys: { inUse: number; copy: number; next: number }; tag: string; document: number } }).cabinet)
const cover = (page: Page) => page.evaluate(() => (window.desk.keeper as unknown as { box: { cover: number } }).box.cover)

async function goNear(page: Page) {
  await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await rest(page)
  await press(page, 'desk-call')
  await rest(page)
  for (const name of ['keeper-key', 'keeper-cabinet']) {
    await page.locator(`[data-object="${name}"]`).focus()
    await page.keyboard.press('Enter')
    await rest(page)
  }
}

interface Key { id: string; backupConfirmed: boolean; rotationWaits: boolean; nextKeyId: string | null; document: string; currentSince: string }

/** Another library with this key. `calls` has each call that changes something, and `refuse` refuses the next one with a reason. */
async function serveKey(page: Page, start: Partial<Key> = {}, more: Record<string, unknown> = {}) {
  const forbid = { status: 403, json: { code: 'FORBIDDEN', message: 'No.' } }
  const server = { account: await serve(page), calls: [] as string[], refuse: null as string | null, isDown: false, answers: Promise.resolve() }
  const key: Key = { id: OLD, backupConfirmed: false, rotationWaits: false, nextKeyId: null, document: '{"domain":"books.example"}', currentSince: '2026-12-23T10:00:00Z', ...start }
  const settings = { domain: 'books.example', mode: 'OPEN', rules: [], knownInstances: [], endpoint: 'books.example:443', endpointsVersion: 1, proxy: 'NO_PROBLEM', key, ...more }
  const changes: Record<string, () => void> = {
    'key/backup': () => { key.backupConfirmed = true },
    'key/rotation': () => { Object.assign(key, { id: NEW, backupConfirmed: false }) },
    'key/rotation/finish': () => { Object.assign(key, { id: key.nextKeyId, rotationWaits: false, nextKeyId: null, backupConfirmed: false }) },
  }
  await page.route('**/api/v1/admin/federation**', async (route) => {
    if (server.account.role !== 'ADMINISTRATOR') return route.fulfill(forbid)
    if (server.isDown) return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'No.' } })
    return route.fulfill({ json: settings })
  })
  await page.route('**/api/v1/admin/federation/key/**', async (route) => {
    const name = new URL(route.request().url()).pathname.replace(/^.*federation\//, '')
    if (server.account.role !== 'ADMINISTRATOR') return route.fulfill(forbid)
    server.calls.push(`${name} ${(route.request().postDataJSON() as { keyId: string }).keyId}`)
    await server.answers
    const reason = server.refuse
    server.refuse = null
    if (reason !== null) return route.fulfill({ status: 409, json: { code: 'CONFLICT', message: 'No.', reason } })
    changes[name]?.()
    return route.fulfill({ json: settings })
  })
  await page.reload()
  await goNear(page)
  return server
}

test('the copy needs two motions: the first one sends nothing, and Escape takes it back', async ({ page }) => {
  const server = await serveKey(page)
  expect(await cabinet(page)).toMatchObject({ door: 1, keys: { inUse: 2, copy: 0, next: 0 }, tag: inGroups(OLD) })
  await expect(status(page)).toHaveText(`The key ${inGroups(OLD)} is in use. There is no copy.`)
  await part(page, 'COPY').click()
  await rest(page)
  await expect(slip(page)).toContainText('Run backup.sh on the server.')
  expect((await cabinet(page)).keys.copy).toBe(1)
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await cabinet(page)).keys.copy).toBe(0)
  await expect(part(page, 'COPY')).toBeFocused()
  expect(server.calls).toEqual([])
  await part(page, 'COPY').click()
  await word(page, 'I have the copy').click()
  await rest(page)
  expect(server.calls).toEqual([`key/backup ${OLD}`])
  expect((await cabinet(page)).keys.copy).toBe(2)
  await expect(slip(page)).toHaveCount(0)
  await expect(part(page, 'COPY')).toHaveCount(0)
  await expect(status(page)).toHaveText(`The key ${inGroups(OLD)} is in use. There is a copy.`)
})

test('a new key goes to the hook with its own tag, the hook "Copy" is empty again, and a double click makes one key', async ({ page }) => {
  const server = await serveKey(page, { backupConfirmed: true })
  await part(page, 'IN_USE').click()
  await rest(page)
  expect((await cabinet(page)).keys).toEqual({ inUse: 1, copy: 2, next: 0 })
  let answer: () => void = () => undefined
  server.answers = new Promise((done) => { answer = done })
  await word(page, 'Make the new key').dblclick()
  await expect.poll(() => server.calls.length).toBe(1)
  // While the server decides, Escape doesn't lay the key back.
  await page.keyboard.press('Escape')
  await expect(slip(page)).toHaveCount(1)
  expect((await cabinet(page)).tag).toBe(inGroups(OLD))
  answer()
  await expect(slip(page)).toHaveCount(0)
  await rest(page)
  expect(server.calls).toEqual([`key/rotation ${OLD}`])
  expect(await cabinet(page)).toMatchObject({ keys: { inUse: 2, copy: 0, next: 0 }, tag: inGroups(NEW) })
})

test('a new key that waits hangs on the third hook, and the keeper ends the change', async ({ page }) => {
  const server = await serveKey(page, { rotationWaits: true, nextKeyId: NEW })
  expect((await cabinet(page)).keys.next).toBe(2)
  await expect(part(page, 'IN_USE')).toHaveCount(0)
  await part(page, 'NEXT').click()
  await expect(slip(page)).toContainText('Look at it from another network first.')
  await word(page, 'The document has the new key').click()
  await rest(page)
  expect(server.calls).toEqual([`key/rotation/finish ${NEW}`])
  expect(await cabinet(page)).toMatchObject({ keys: { inUse: 2, next: 0 }, tag: inGroups(NEW) })
})

test('a refusal says its reason, and the key goes back to its hook', async ({ page }) => {
  const server = await serveKey(page)
  server.refuse = 'MODE_OFF'
  await part(page, 'IN_USE').click()
  await word(page, 'Make the new key').click()
  await expect(slip(page).getByRole('alert')).toContainText('The lever of the signal box is at None')
  await rest(page)
  expect(await cabinet(page)).toMatchObject({ keys: { inUse: 2 }, tag: inGroups(OLD) })
  await word(page, 'Put back').click()
  await rest(page)
  await expect(part(page, 'IN_USE')).toBeFocused()
})

test('a key that all known libraries refuse says so before a new one', async ({ page }) => {
  await serveKey(page, {}, { ownKeyRejectedSince: '2026-12-23' })
  await part(page, 'IN_USE').click()
  await expect(slip(page)).toContainText('All known libraries refuse this key.')
  await expect(slip(page)).toContainText('Do this when somebody else can have your key.')
})

test('the document comes from the door into the hand, and it goes back', async ({ page }) => {
  await serveKey(page)
  await part(page, 'DOCUMENT').click()
  await rest(page)
  await expect(sheet(page).locator('code')).toHaveText('{"domain":"books.example"}')
  expect((await cabinet(page)).document).toBe(1)
  await page.keyboard.press('Escape')
  await rest(page)
  await expect(sheet(page)).toHaveCount(0)
  expect((await cabinet(page)).document).toBe(0)
  await expect(part(page, 'DOCUMENT')).toBeFocused()
  await page.keyboard.press('Escape')
  await rest(page)
  expect((await cabinet(page)).door).toBe(0)
  await expect(page.locator('[data-object="keeper-cabinet"]')).toBeFocused()
})

test('the cloth comes over the cabinet only when its door is shut, and the door opens when the cloth is gone', async ({ page }) => {
  const server = await serveKey(page)
  await page.evaluate(() => {
    const both: [number, number][] = []
    const keeper = () => window.desk.keeper as unknown as { cabinet: { door: number }; box: { cover: number } }
    Object.assign(window, { both })
    const look = () => {
      const { cabinet, box } = keeper()
      both.push([cabinet.door, box.cover])
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  server.isDown = true
  await part(page, 'IN_USE').click()
  await word(page, 'Leave it').click()
  await page.keyboard.press('Escape')
  await page.locator('[data-object="keeper-cabinet"]').press('Enter')
  await expect(slip(page)).toContainText('The contact service doesn’t answer.')
  await rest(page)
  expect(await cover(page)).toBe(1)
  await expect(part(page, 'IN_USE')).toHaveCount(0)
  server.isDown = false
  await word(page, 'Try again').click()
  await expect(part(page, 'IN_USE')).toHaveCount(1)
  await rest(page)
  expect([await cover(page), (await cabinet(page)).door]).toEqual([0, 1])
  const both = await page.evaluate(() => (window as unknown as { both: [number, number][] }).both)
  expect(both.filter(([door, cover]) => door > 0 && cover > 0)).toEqual([])
})

test('nothing goes through another thing while the keys move', async ({ page }) => {
  await page.goto('/?readers=5&domain=1')
  await goNear(page)
  await page.keyboard.press('Escape')
  await rest(page)
  await expectSolid(page, 'the door opens', () => press(page, 'keeper-cabinet'))
  await expectSolid(page, 'the copy comes', () => part(page, 'COPY').click())
  await expectSolid(page, 'the copy hangs', () => word(page, 'I have the copy').click())
  await expectSolid(page, 'the key leaves its hook', () => part(page, 'IN_USE').click())
  await expectSolid(page, 'the new key comes', () => word(page, 'Make the new key').click())
  await expectSolid(page, 'the door shuts', () => page.keyboard.press('Escape'))
})

test('without an address, the cabinet has no key and says why', async ({ page }) => {
  await page.goto('/?readers=5&domain=0')
  await goNear(page)
  await expect(slip(page)).toContainText('This library has no address of its own')
  expect((await cabinet(page)).keys).toEqual({ inUse: 0, copy: 0, next: 0 })
  await word(page, 'Put back').click()
  await rest(page)
  await expect(face(page)).toHaveCount(0)
})

test('a keeper who loses the role has no cabinet any more, and nothing of the key is in the page', async ({ page }) => {
  const { account, calls } = await serveKey(page)
  account.role = 'MEMBER'
  await part(page, 'COPY').click()
  await word(page, 'I have the copy').click()
  await expect(face(page)).toHaveCount(0)
  await expect(page.locator('[data-object="keeper-cabinet"]')).toHaveCount(0)
  expect(calls).toEqual([])
  await rest(page)
  expect(await page.content()).not.toContain(inGroups(OLD))
})

test('with less motion, the keys are at their places at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await serveKey(page)
  await part(page, 'COPY').click()
  await word(page, 'I have the copy').click()
  await rest(page)
  expect((await cabinet(page)).keys.copy).toBe(2)
})

test('without the 3D scene, the keyboard confirms the copy and reads the document', async ({ page }) => {
  await openWithoutScene(page, '/?readers=5&domain=1')
  for (const name of ['desk-call', 'keeper-key', 'keeper-cabinet']) await page.locator(`[data-object="${name}"]`).press('Enter')
  await part(page, 'COPY').press('Enter')
  await word(page, 'I have the copy').press('Enter')
  await expect(status(page)).toContainText('There is a copy.')
  await part(page, 'DOCUMENT').press('Enter')
  await expect(sheet(page)).toContainText('a.example')
})

for (const room of ['books', 'films']) test(`the letter about the key leads to the cabinet, in the room of the ${room}`, async ({ page }) => {
  await openHome(page, `each=0&readers=5&room=${room}`)
  await page.waitForFunction(() => 'desk' in window && window.desk.keeper !== null, null, { timeout: START_LIMIT })
  await press(page, room === 'books' ? 'letters' : 'friends')
  await rest(page)
  if (room === 'films') {
    // The leaflet about the friends comes first with its question.
    for (let step = 0; step < 2 && (await page.locator('.friend-card').count()) > 0; step++) {
      await page.keyboard.press('Escape')
      await rest(page)
    }
    await page.locator('.friends-set [data-card][aria-label^="Letter: The key of this library"]').first().focus()
    await rest(page)
    await page.keyboard.press('Enter')
    await rest(page)
  }
  await page.getByRole('button', { name: 'To the key cabinet', exact: true }).last().click()
  await expect(face(page)).toHaveCount(1)
  await rest(page)
  expect((await cabinet(page)).door).toBe(1)
  await expect(part(page, 'IN_USE')).toBeFocused()
})
