import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'

type Limits = Record<string, [raw: number, gzip: number]>

/**
 * The most that each script of the app has, in thousands of bytes: without compression, because the browser reads all of it, and with gzip, as the
 * gateway sends it. A bound is about 5 percent above the size of today. The one of the room is only 2 percent above it.
 */
const FIRST: Limits = {
  index: [28, 10],
  World: [589, 203],
  client: [1415, 395],
  three: [980, 255],
  react: [230, 71],
  'rolldown-runtime': [2, 1],
  texts: [25, 7.5],
}
/**
 * The scripts that the first view doesn't need, so the page doesn't name them. `BookPages`, also with the papers of the letters, loads after the shutter is gone, see
 * `src/world/useLateScripts.ts`. Only a browser without a graphics card needs `NoCard`, the note.
 */
const LATE: Limits = {
  NoCard: [2, 1],
  BookPages: [54, 17.7],
}
const LIMITS = { ...FIRST, ...LATE }
const RAISE = 'Load the new code only when somebody needs it, or raise the limit on purpose: see "Performance budgets" in docs/architecture.md.'

void test('each script of the app keeps its limit, and its name changes with its content', async () => {
  process.env['VITE_GATEWAY'] = 'http'
  const result = await build({ root: import.meta.dirname, logLevel: 'silent', build: { write: false } })
  const files = [result].flat().flatMap((each) => ('output' in each ? each.output : []))
  const scripts = files.filter((file) => file.type === 'chunk')
  const found = scripts.map(({ name }) => name).sort()
  assert.deepEqual(found, Object.keys(LIMITS).sort(), `The app has other scripts than before. ${RAISE}`)
  for (const { name, fileName, code } of scripts) {
    // The gateway tells the browsers to keep these files for a year.
    assert.match(fileName, /^assets\/[^/]+-[\w-]{8}\.js$/)
    const [raw, gzip] = LIMITS[name] ?? [0, 0]
    const bytes = Buffer.from(code)
    assert.ok(bytes.length <= raw * 1000, `"${name}" has ${(bytes.length / 1000).toFixed(1)} kB, and its limit is ${String(raw)}. ${RAISE}`)
    const sent = gzipSync(bytes).length
    assert.ok(sent <= gzip * 1000, `"${name}" has ${(sent / 1000).toFixed(1)} kB with gzip, and its limit is ${String(gzip)}. ${RAISE}`)
  }
  // The browser loads all scripts of the first view at the same time as the entry, and no other one.
  const page = files.find(({ fileName }) => fileName === 'index.html')
  assert.ok(page?.type === 'asset')
  const isLate = (name: string) => name in LATE
  for (const { name, fileName } of scripts) assert.equal(String(page.source).includes(`/${fileName}"`), !isLate(name), isLate(name) ? `The page names "${fileName}", so the first view loads it.` : `The page doesn't name "${fileName}".`)
  const late = scripts.filter(({ name }) => isLate(name)).map(({ fileName }) => fileName)
  for (const { name, imports } of scripts) if (!isLate(name)) assert.deepEqual(imports.filter((each) => late.includes(each)), [], `"${name}" needs a late script at once. ${RAISE}`)
})
