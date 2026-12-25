import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'vite'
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
  assert.equal(scripts.length, 1)
  assert.match(scripts[0] ?? '', / src="\/assets\/[^"]+\.js"/)
  assert.match(page, /<script[^>]*><\/script>/)
  for (const [, address = ''] of page.matchAll(/url\(([^)]+)\)/g)) assert.match(address, /^(data:image\/webp;base64,|#)/)
  assert.doesNotMatch(page, /javascript:|https?:/)
  assert.ok(page.length < 19_000, `The page has ${String(page.length)} bytes.`)
})

void test('only a page with demo data has the choice between the signs of progress', async () => {
  assert.doesNotMatch(await buildPage('http'), /slats'|first-bar/)
  assert.match(await buildPage('demo'), /first-bar\.js/)
})

void test('only a page with demo data has the shutter of a closed room', async () => {
  assert.doesNotMatch(await buildPage('http'), /data-room|first-curtain|first-fold/)
  const page = await buildPage('demo')
  assert.match(page, /html\[data-room='films'\]/)
  assert.equal(page.match(/class="first-lamp"/g)?.length, 12)
  // The policy of the gateway allows no `style` attribute, so each fold gets its number from the style sheet.
  assert.doesNotMatch(page, /<i[^>]*\sstyle=/)
})
