import { expect } from '@playwright/test'
import { Api } from './api.ts'
import { ENGINE, enter, expectWelcome, handIn, item, openBook, ringBell, test } from './story.ts'

test('the session cookie is only for the API, and no script can read it', { tag: ENGINE }, async ({ page, reader }) => {
  await enter(page)
  expect(await page.context().cookies(`${new URL(page.url()).origin}/api/v1/`)).toEqual([
    expect.objectContaining({ name: 'art_library_session', httpOnly: true, sameSite: 'Strict', path: '/api', secure: false }),
  ])
  expect(await page.evaluate(() => document.cookie)).toBe('')
  expect(reader.userName).toBeTruthy()
})

test('no password and no session is in the page, its storage, or its addresses', { tag: ENGINE }, async ({ page, reader }) => {
  const addresses: string[] = []
  page.on('request', (request) => { addresses.push(request.url()) })
  await page.context().clearCookies()
  await enter(page)
  await handIn(page, reader)
  await expectWelcome(page, reader)
  await ringBell(page)
  const token = (await page.context().cookies(`${new URL(page.url()).origin}/api/v1/`))[0]?.value ?? ''
  expect(token.length).toBeGreaterThan(20)
  const { storage, databases, caches } = await page.evaluate(async () => ({
    storage: JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
    databases: (await indexedDB.databases()).length,
    caches: 'caches' in window ? (await window.caches.keys()).length : 0,
  }))
  for (const text of [storage, await page.content(), addresses.join('\n')]) {
    expect(text).not.toContain(token)
    expect(text).not.toContain(reader.password)
    expect(text).not.toContain(encodeURIComponent(reader.password))
  }
  // Only the settings of this device are in the storage, and nothing about the reader.
  expect(storage).not.toContain(reader.userName)
  expect([databases, caches]).toEqual([0, 0])
})

test('the server refuses a change that another site sends, and the room sends what the server needs', { tag: ENGINE }, async ({ page, api }) => {
  await api.addBook('The Lighthouse', (await api.library()).shelves[0]?.name ?? '')
  await enter(page)
  const book = await openBook(page, 'The Lighthouse')
  const change = page.waitForRequest((request) => request.method() === 'PUT')
  await book.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('button', { name: 'Reading', exact: true }).click()
  expect((await (await change).allHeaders())['content-type']).toBe('application/json')
  await expect.poll(async () => (await api.itemOf('The Lighthouse')).status).toMatchObject({ status: 'IN_PROGRESS' })
  const url = new URL((await change).url()).pathname
  const data = { status: { type: 'BUILT_IN', status: 'DROPPED' } }
  for (const site of ['cross-site', 'same-site']) {
    expect((await api.context.put(url, { headers: { 'Sec-Fetch-Site': site }, data })).status()).toBe(403)
  }
  // A form of another site can't send this type without a question of the browser to the server, and the server never agrees.
  expect((await api.context.put(url, { headers: { 'Content-Type': 'text/plain' }, data: JSON.stringify(data) })).status()).toBe(415)
  expect((await api.context.fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'PUT' } })).headers()['access-control-allow-origin']).toBeUndefined()
  expect((await api.itemOf('The Lighthouse')).status).toMatchObject({ status: 'IN_PROGRESS' })
})

test('a form on another site can\'t sign the reader out', { tag: ENGINE }, async ({ page, api, troubles }) => {
  // The browser shows the answer of the API as a page. The policy of the API lets it load nothing, also no icon and no style of the browser.
  troubles.allowed = ['403', 'favicon.ico', 'Refused to apply a stylesheet', '127.0.0.1']
  await api.library()
  await enter(page)
  const { origin, port } = new URL(page.url())
  // For the browser, this address is another site.
  const other = `http://127.0.0.1:${port}/other`
  await page.route(other, (route) => route.fulfill({ contentType: 'text/html', body: `<form method="post" action="${origin}/api/v1/auth/logout"><button>Win a book</button></form>` }))
  await page.goto(other)
  const answer = page.waitForResponse((response) => response.url().endsWith('/auth/logout'))
  await page.getByRole('button', { name: 'Win a book' }).click()
  expect((await answer).status()).toBe(403)
  expect((await page.context().request.get(`${origin}/api/v1/auth/me`)).status()).toBe(200)
  // The answer comes before the browser shows its page. WebKit refuses to leave a page that isn't there yet.
  await page.waitForURL(`${origin}/api/v1/auth/logout`)
  await page.goto('about:blank')
})

test('the page has its policy, and a script that is no part of the app doesn\'t run', { tag: ENGINE }, async ({ page, reader, troubles }) => {
  const response = await page.goto('/')
  const policy = response?.headers()['content-security-policy'] ?? ''
  expect(policy).toContain('default-src \'none\'')
  expect(policy).toContain('script-src \'self\'')
  expect(policy).not.toContain('unsafe-eval')
  expect(response?.headers()['x-frame-options']).toBe('DENY')
  await expect(page.locator('#first')).toHaveCount(0, { timeout: 60_000 })
  // Until here, the room broke no rule. Now the page shows that this check sees a violation.
  expect(await page.evaluate(() => window.violations)).toEqual([])
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.isBroken = true'
    document.body.append(script)
  })
  expect(await page.evaluate(() => 'isBroken' in window)).toBe(false)
  await expect.poll(() => page.evaluate(() => window.violations.length)).toBe(1)
  await page.evaluate(() => { window.violations.length = 0 })
  troubles.allowed = ['script-src', 'Content Security Policy', 'Content-Security-Policy']
  expect(reader.userName).toBeTruthy()
})

test('the server takes only small pictures as covers', async ({ api }) => {
  const upload = (type: string, data: Buffer) => api.context.post('/api/v1/covers', { headers: { 'Content-Type': type }, data }).then((response) => response.status())
  expect(await upload('image/png', Buffer.alloc(2 * 1024 * 1024 + 1))).toBe(413)
  expect(await upload('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(415)
  expect(await upload('image/png', Buffer.from('<html></html>'))).toBe(400)
  expect((await (await Api.create()).context.post('/api/v1/covers', { headers: { 'Content-Type': 'image/png' }, data: Buffer.from('x') })).status()).toBe(401)
})

test('a title with markup is only text', async ({ page, api }) => {
  const title = '<img src=x onerror="window.isBroken=true">'
  await api.addBook(title, (await api.library()).shelves[0]?.name ?? '')
  await enter(page)
  await expect(item(page, title)).toBeAttached()
  await openBook(page, title)
  expect(await page.evaluate(() => 'isBroken' in window)).toBe(false)
})
