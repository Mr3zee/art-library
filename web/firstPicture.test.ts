import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { build } from 'vite'
import { ROOM_SCRIPT } from './firstPicture.ts'
import { pagePolicy } from './scale/csp.ts'

/** The page of a build for the gateway. */
async function buildPage(gateway: string): Promise<string> {
  process.env['VITE_GATEWAY'] = gateway
  // Only the page is interesting, so the build has none of the code of the app.
  const empty = { name: 'empty', enforce: 'pre' as const, load: (id: string) => (id.endsWith('/src/main.tsx') ? 'document.title' : null) }
  const result = await build({ root: import.meta.dirname, logLevel: 'silent', plugins: [empty], build: { write: false } })
  const page = [result].flat().flatMap((each) => ('output' in each ? each.output : [])).find(({ fileName }) => fileName === 'index.html')
  assert.ok(page?.type === 'asset')
  return String(page.source)
}

void test('the page of a build obeys the policy of the gateway', async () => {
  const policy = pagePolicy()
  for (const directive of ["script-src 'self'", "style-src 'self' 'unsafe-inline'", "style-src-attr 'none'", "img-src 'self' data: blob:"]) assert.ok(policy.includes(directive), directive)
  const page = await buildPage('http')
  assert.match(page, /<div id="first">/)
  const tags = page.match(/<[a-z][^>]*>/g) ?? []
  assert.deepEqual(tags.filter((tag) => /\s(style|on[a-z]+)=/.test(tag)), [])
  // Each script is a file of the build, and there is no other one.
  const scripts = tags.filter((tag) => tag.startsWith('<script'))
  assert.equal(scripts.length, 2)
  for (const script of scripts) assert.match(script, / src="\/assets\/[^"]+\.js"/)
  // The browser runs this one before it sees the shutter. A module waits for the end of the page.
  const first = scripts.find((script) => !script.includes('type="module"')) ?? ''
  assert.match(first, /first-room-/)
  assert.doesNotMatch(first, /async|defer/)
  assert.ok(page.indexOf(first) < page.indexOf('id="first"'))
  assert.match(page, /<script[^>]*><\/script>/)
  for (const [, address = ''] of page.matchAll(/url\(([^)]+)\)/g)) assert.match(address, /^(data:image\/webp;base64,|"data:image\/svg\+xml,|#)/)
  assert.doesNotMatch(page, /javascript:|https?:/)
  assert.ok(page.length < 25_500, `The page has ${String(page.length)} bytes.`)
})

void test('only a page with demo data has the choice between the signs of progress', async () => {
  assert.doesNotMatch(await buildPage('http'), /slats'/)
  assert.match(await buildPage('demo'), /slats'/)
})

void test('each page has the shutters of all rooms', async () => {
  for (const gateway of ['http', 'demo']) {
    const page = await buildPage(gateway)
    assert.match(page, /html\[data-room='films'\]/)
    assert.equal(page.match(/class="first-lamp"/g)?.length, 12)
    // The policy of the gateway allows no `style` attribute, so each fold gets its number from the style sheet.
    assert.doesNotMatch(page, /<i[^>]*\sstyle=/)
  }
})

/** Runs the first script with a value in the storage. Returns the ID on the page. */
function roomAfter(getItem: (key: string) => string | null): string | undefined {
  const dataset: { room?: string } = {}
  runInNewContext(ROOM_SCRIPT, { localStorage: { getItem }, document: { documentElement: { dataset } } })
  return dataset.room
}

void test('the first script puts only the ID of a known room on the page', () => {
  assert.equal(roomAfter((key) => (key === 'art-library.room' ? 'films' : null)), 'films')
  for (const value of [null, '', 'attic', 'films"]', '<b>']) assert.equal(roomAfter(() => value), undefined)
  assert.equal(roomAfter(() => { throw new Error('The user blocks the data of the site.') }), undefined)
})
