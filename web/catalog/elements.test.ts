import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readAudit, readLeft, readShared } from './audit.ts'
import { ELEMENTS } from './elements.ts'
import { ROOMS } from './types.ts'

const SOURCES = new URL('../src/', import.meta.url)
const WORLD = new URL('world/', SOURCES)
/** The folders with the things, the items, and the papers of the world. */
const FOLDERS = ['objects', 'books', 'films', 'papers', 'friends', 'visit', 'keeper', 'figures', 'rooms/books', 'rooms/films', 'rooms/films/set', 'rooms/films/table', 'rooms/games']

/** These have a class or words, but the reader never sees them as a thing of their own. */
const NO_ELEMENT: Readonly<Record<string, string>> = {
  'world/books/LinesAhead.ts': 'It prepares pictures before the reader needs them.',
  'world/books/InkPicture.ts': 'It draws the words on the pages, and the open book has them.',
  'world/books/noItems.ts': 'It is the empty hand.',
  'world/films/GlassPicture.ts': 'It brings another picture onto the glass of the light table.',
  'world/films/posterPicture.ts': 'It has the picture for the lid, for the cans, and for the light table. Each of them shows it.',
  'world/objects/LiveForm.ts': 'It is a surface that bends. The address book and the envelope have such surfaces.',
  'world/objects/bookForms.ts': 'It has the shapes of the pages and of the spine for the address book.',
  'world/objects/VisibleRows.ts': 'It chooses the triangles of the boards that the graphics card gets.',
  'world/objects/handled.ts': 'It moves a thing in a hand.',
  'world/objects/PartsMesh.ts': 'It keeps many small things in one drawing. The cartridges are such things.',
  'world/objects/TrolleyLoader.ts': 'It sends the picture and the forms of the trolley to the graphics card, and draws nothing.',
  'world/objects/PaintedSheet.ts': 'It is an empty picture for the words on the trolley and on the delivery card.',
  'world/papers/Papers.ts': 'It moves the papers. Each paper is an element.',
  'world/papers/finePaper.ts': 'It bends the papers that two hands tear. The letter and the old label are elements.',
  'world/papers/PaperLayer.tsx': 'It is the empty sheet of each paper.',
  'world/figures/PaintedBuilder.ts': 'It collects the painted parts of a figure.',
}

/** A module that adds something to the world: an object of a room, the furniture of a room, a 3D class, or a component with words on a paper. */
const isPart = (file: string, text: string) => /\bdefineObject\(/.test(text) || (file.startsWith('world/rooms/') && /^export (const|function) (build\w*|\w+Pieces)\b/m.test(text)) || /^(export )?class \w+/m.test(text) || (file.endsWith('.tsx') && /className=/.test(text))

const parts = FOLDERS.flatMap((folder) => readdirSync(new URL(`${folder}/`, WORLD)).map((name) => `world/${folder}/${name}`))
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
  .filter((file) => isPart(file, readFileSync(new URL(file, SOURCES), 'utf8')))
const named = new Set(ELEMENTS.flatMap(({ files }) => files))

void test('each part of the world has an entry in the catalog', () => {
  assert.ok(parts.length > 50)
  const missing = parts.filter((file) => !named.has(file) && !(file in NO_ELEMENT))
  assert.deepEqual(missing, [], 'Add an element to web/catalog/list/, or say in this test why the reader never sees it alone.')
})

void test('each role of a room has an element that shows it', () => {
  const roles = [...readFileSync(new URL('objects/roles.ts', WORLD), 'utf8').matchAll(/^ {2}(\w+)\??: Public</gm)].map(([, role]) => role)
  assert.ok(roles.length > 15)
  const shown = new Set(ELEMENTS.flatMap(({ parts, states, motions }) => [parts, ...states.map((each) => each.parts ?? []), ...motions.map((each) => each.parts ?? [])]).flat().map((path) => /^objects\.\w+/.exec(path)?.[0]))
  assert.deepEqual(roles.filter((role) => !shown.has(`objects.${String(role)}`)), [])
})

void test('the files of each element exist', () => {
  const lost = ELEMENTS.flatMap(({ id, files }) => (files.length === 0 ? [`${id} has no file`] : files.filter((file) => !existsSync(new URL(file, SOURCES))).map((file) => `${id}: ${file}`)))
  assert.deepEqual(lost, [])
})

void test('a reason for a file without an element is still necessary', () => {
  assert.deepEqual(Object.keys(NO_ELEMENT).filter((file) => !parts.includes(file) || named.has(file)), [])
})

void test('the pointer starts each state and each motion, and never a key', () => {
  // P-214. The pen on a paper still writes words, with `written` and `filled` of drives.ts.
  const lists = readdirSync(new URL('list/', import.meta.url)).map((name) => [name, readFileSync(new URL(`list/${name}`, import.meta.url), 'utf8')] as const)
  assert.ok(lists.length >= ROOMS.length)
  const wrong = lists.flatMap(([name, text]) => [...text.matchAll(/.*(?:keyboard|\.press\(|\.focus\(|[Pp]ress (?:R|Enter|Escape|Space)\b|arrow).*/g)].map(([line]) => `${name}: ${line.trim().slice(0, 120)}`))
  assert.deepEqual(wrong, [], 'Use a click, a right click, a drag, or the wheel, as in catalog/drives.ts.')
})

void test('a state under the pointer has the frame of the state at rest', () => {
  const wrong = ELEMENTS.flatMap(({ id, states }) => states.filter(({ name, pointer }) => name === 'Under the pointer' && !pointer).map(() => id))
  assert.deepEqual(wrong, [], 'Give the state its `pointer`, and not only `go`.')
})

void test('each element has its own ID, a room, and a state', () => {
  const ids = ELEMENTS.map(({ id }) => id)
  assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index || !/^[a-z]+(-[a-z]+)*$/.test(id)), [])
  for (const { id, room, states, motions } of ELEMENTS) {
    assert.ok(ROOMS.includes(room), id)
    assert.ok(states.length > 0, `${id} has no state`)
    for (const names of [states, motions].map((all) => all.map(({ name }) => name))) assert.equal(new Set(names).size, names.length, `${id} has two states or motions with one name`)
  }
})

void test('a thing that furniture carries has the furniture in its pictures', () => {
  const carriers = /^(piece:|objects\.(wheel|desk\.furniture|desk)$)/
  const carried = ELEMENTS.filter(({ id, zone, ground, parts }) => (parts[0] === 'objects.friendsSet' && ground === 'wall') || (/^(objects\.desk\.cards|objects\.(doors|labels|drawers|lever|sign)\b)/.test(parts[0] ?? '') && zone !== 'Floor' && id !== 'desk'))
  assert.ok(carried.length >= 12, String(carried.length))
  const wrong = carried.flatMap(({ id, parts, states, motions }) => [...states, ...motions].filter((shown) => !(shown.parts ?? parts).some((part) => carriers.test(part))).map(({ name }) => `${id}: ${name}`))
  assert.deepEqual(wrong, [], 'Without it, the shadow of the thing falls on nothing. Write the furniture into `parts`, and the thing into `fit`.')
})

void test('a bookcase in front of the wall of its room has its back', () => {
  const open = ELEMENTS.flatMap(({ id, ground, parts, states, motions }) => [...states, ...motions].filter((shown) => {
    const all: readonly string[] = shown.parts ?? parts
    return ['wall', 'floor'].includes(shown.ground ?? ground) && all.includes('piece:bookcase') && !all.includes('piece:bookcase boards')
  }).map(({ name }) => `${id}: ${name}`))
  assert.deepEqual(open, [], 'The boards are the back. Without them, the wall behind gets a shadow that the room never has. Add `piece:bookcase boards`.')
})

void test('the audit has one row for each element, with the same name', () => {
  assert.deepEqual([...readAudit().values()].map(({ id, name }) => `${id}: ${name}`), ELEMENTS.map(({ id, name }) => `${id}: ${name}`))
})

void test('an element that left the catalog is in no list anymore', () => {
  const left = readLeft()
  assert.deepEqual(left.filter((id, index) => left.indexOf(id) !== index), [])
  const used = new Set([...ELEMENTS.map(({ id }) => id), ...readAudit().keys(), ...readShared().flatMap(({ elements }) => elements)])
  assert.deepEqual(left.filter((id) => used.has(id)), [], 'Remove it from the lists and from the other tables of docs/visual-audit.md. A new element needs a new ID.')
})

/** An element that the stakeholder sent back has open findings too. */
const hasOpenFindings = (state: string | undefined) => state === 'Findings open' || state === 'Sent back by the stakeholder'

void test('a shared fault names only elements with open findings', () => {
  const audit = readAudit()
  assert.deepEqual(readShared().flatMap(({ name, elements }) => elements.filter((id, index) => !hasOpenFindings(audit.get(id)?.state) || elements.indexOf(id) !== index).map((id) => `${name}: ${id}`)), [],
    'The element is unknown, or its findings are fixed. Remove it from the shared fault in docs/visual-audit.md.')
})

void test('the state of an element agrees with its findings', () => {
  const wrong = [...readAudit().values()].filter(({ state, findings }) => hasOpenFindings(state) !== findings.length > 0)
  assert.deepEqual(wrong.map(({ id, state }) => `${id}: ${state}`), [], 'Only an element with open findings has findings in its row.')
})

void test('no picture has an empty signal box or an empty key cabinet', () => {
  // The mesh of the ledger also has their wooden bodies.
  const together = ['extras.keeper.ledger', 'extras.keeper.box', 'extras.keeper.cabinet']
  const halves = ELEMENTS.flatMap(({ id, parts, states, motions }) => [parts, ...[...states, ...motions].map((shown) => shown.parts ?? [])]
    .filter((chosen) => together.some((part) => chosen.includes(part)) && !together.every((part) => chosen.includes(part))).map(() => id))
  assert.deepEqual(halves, [])
})
