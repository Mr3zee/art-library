import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzip as compress } from 'pako'
import { build } from 'vite'

type Limits = Record<string, [raw: number, gzip: number]>

/**
 * The most that each script of the first view has, in thousands of bytes: without compression, because the browser reads all of it, and with gzip,
 * as the gateway sends it. `pako` is zlib in JavaScript, so it finds the same size on each computer. `node:zlib` doesn't: Node can use the zlib of the
 * system, and the one of macOS makes most scripts up to 0.4 percent smaller than the one of the runners. The bounds are at most 2 percent above the size of today, and the ones of the smallest scripts are round numbers.
 */
const FIRST: Limits = {
  /** Also the code that takes the secret of a password link out of the address bar. It must run before all other code. */
  index: [9.4, 4.5],
  design: [23.9, 8],
  /** The engine, the papers, and the desk: everything that all rooms share. */
  World: [446.3, 158.9],
  /** What the rooms share with the engine and with the late scripts, see `scripts/sharedParts.ts`. Also the lathe and the light on metal of all things. */
  parts: [231.6, 88.7],
  /** The objects that more than one room has. */
  things: [324, 108.4],
  /** The room that the reader sees first. */
  bookRoom: [45.1, 17.8],
  client: [2082, 560],
  three: [954.9, 249.1],
  react: [222.2, 68.5],
  'rolldown-runtime': [2, 1],
  /** The measures of the desk and of the figures on it. The engine, the keeper's side, and the figures of the rooms share them. */
  withoutBack: [3.3, 1.8],
  /** The texts of all rooms. The ones of the keeper's side are in `keeperRoom`, see D-TXT-1. */
  texts: [84.7, 20],
}
/**
 * The scripts that the first view doesn't need, so the page doesn't name them. `BookPages`, also with the papers of the letters, and each
 * further room load after the shutter is gone, see `src/world/useLateScripts.ts`. Only a browser without a graphics card needs `NoCard`, the note.
 */
const LATE: Limits = {
  NoCard: [2, 1],
  BookPages: [28.3, 11.1],
  /** The words of the cartridges at the television set. Only a reader who goes near to the set loads them. */
  SetPapers: [28.4, 10.7],
  /** The papers that `BookPages` and `SetPapers` share. */
  friendPapers: [40.6, 13.5],
  /** The order of the names, for the film room and for `BookPages`. */
  friendParts: [4.1, 2],
  /** What only the address book and the ledger of the keeper's side share, for example the envelope. The papers that the television needs too are in `friendPapers`. */
  Envelope3D: [10.3, 4.6],
  /** Only a reader with films loads it. 31 kB of it is the table with the sizes of the letters on the cans. */
  filmRoom: [209.9, 78.3],
  /** What the film room shares with its papers and with its small figure on the desk, for example the forms of the projector, see `scripts/sharedParts.ts`. */
  filmParts: [63.4, 25.7],
  /** The papers of an open film can and of the open case of a series, and the card catalog. They load after the shutter is gone, or with the first press on a can or on a drawer. */
  filmPapers: [42.6, 14],
  /** The words and the window of the light table, also as a plain page. They load with the first press on "Move the picture". */
  lightPapers: [10.7, 4.1],
  /** The light table itself, only for a browser with a graphics card. It loads at the same time. */
  roomLightTable: [15.4, 6],
  /** The delivery card, the trolley, and the packing slip. Only the first view of a reader with a delivery waits for them. */
  trolleyRoom: [46.2, 16.7],
  /** The objects and the texts of the keeper's side of the desk. Only an administrator loads them. */
  keeperRoom: [193.5, 66.6],
  /** The figures of the rooms on the desk, their sign, and the shutter. Only a reader who can open a room or has more than one room loads them. */
  figuresRoom: [36.5, 14.1],
}
/** Each room is a script of its own, and the engine doesn't need any of them to start. */
const ROOMS = ['bookRoom', 'filmRoom']
const LIMITS = { ...FIRST, ...LATE }
/** Only the tests and the catalog use these files, see `src/world/testScript.ts`. No reader loads them. */
const TEST_ONLY = /\/web\/(?:scale|catalog|headless)\/|\/src\/world\/(?:testHook|deskHook|testBoxes|spineProbe|collisions|solids)\.ts$/
const RAISE = 'Load the new code only when somebody needs it, or raise the limit on purpose: see "Performance budgets" in docs/architecture.md.'

void test('each script of the app keeps its limit, and its name changes with its content', async () => {
  process.env['VITE_GATEWAY'] = 'http'
  const result = await build({ root: import.meta.dirname, logLevel: 'silent', build: { write: false } })
  const files = [result].flat().flatMap((each) => ('output' in each ? each.output : []))
  const scripts = files.filter((file) => file.type === 'chunk')
  for (const { name, moduleIds } of scripts) assert.deepEqual(moduleIds.filter((id) => TEST_ONLY.test(id)), [], `"${name}" has files that only the tests use. Load them with \`src/world/testScript.ts\`.`)
  const found = scripts.map(({ name }) => name).sort()
  assert.deepEqual(found, Object.keys(LIMITS).sort(), `The app has other scripts than before. ${RAISE}`)
  for (const { name, fileName, code } of scripts) {
    // The gateway tells the browsers to keep these files for a year.
    assert.match(fileName, /^assets\/[^/]+-[\w-]{8}\.js$/)
    const [raw, gzip] = LIMITS[name] ?? [0, 0]
    const bytes = Buffer.from(code)
    assert.ok(bytes.length <= raw * 1000, `"${name}" has ${(bytes.length / 1000).toFixed(1)} kB, and its limit is ${String(raw)}. ${RAISE}`)
    const sent = compress(bytes, { level: 6 }).length
    assert.ok(sent <= gzip * 1000, `"${name}" has ${(sent / 1000).toFixed(1)} kB with gzip, and its limit is ${String(gzip)}. ${RAISE}`)
  }
  assert.deepEqual(scripts.filter(({ moduleIds }) => moduleIds.some((id) => id.endsWith('keeperEnglish.gen.ts'))).map(({ name }) => name), ['keeperRoom'], 'Each reader loads the texts of the keeper\'s side.')
  // The browser loads all scripts of the first view at the same time as the entry, and no other one.
  const page = files.find(({ fileName }) => fileName === 'index.html')
  assert.ok(page?.type === 'asset')
  const isLate = (name: string) => name in LATE
  for (const { name, fileName } of scripts) assert.equal(String(page.source).includes(`/${fileName}"`), !isLate(name), isLate(name) ? `The page names "${fileName}", so the first view loads it.` : `The page doesn't name "${fileName}".`)
  const late = scripts.filter(({ name }) => isLate(name)).map(({ fileName }) => fileName)
  for (const { name, imports } of scripts) if (!isLate(name)) assert.deepEqual(imports.filter((each) => late.includes(each)), [], `"${name}" needs a late script at once. ${RAISE}`)
  const rooms = scripts.filter(({ name }) => ROOMS.includes(name)).map(({ fileName }) => fileName)
  for (const { name, imports } of scripts) assert.deepEqual(imports.filter((each) => rooms.includes(each)), [], `"${name}" imports the code of a room. Take the shared part out of the files of the room.`)
  const engine = scripts.find(({ name }) => name === 'World')?.fileName ?? ''
  for (const { name, imports } of scripts) if (ROOMS.includes(name)) assert.ok(!imports.includes(engine), `"${name}" imports the engine, so the page can't load both at the same time: see \`scripts/sharedParts.ts\`.`)
})
