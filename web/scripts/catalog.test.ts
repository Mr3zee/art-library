import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { brotliDecompressSync } from 'node:zlib'
import { formatPattern } from '../src/texts/pattern.ts'
import { ACCENTS, isOfKeeper, readCatalog, readMessage, readTexts, toModule, toTestLanguage } from './catalog.ts'
import { loadCatalog } from './messages.ts'

const FORMS = ['one', 'other']
const NAMES = /^[a-z-]+(\.[a-z-]+)+$/
const read = (text: string) => readMessage('a.b', text, FORMS)
const rules = { number: String, plural: (value: number) => (value === 1 ? 'one' : 'other') }

void test('the catalog of the repository is correct', () => {
  assert.ok(loadCatalog().length > 50)
})

/**
 * The view models had these sentences before they came into the catalog, and their papers have space for them in English. The list only gets
 * shorter: another language needs a shorter text or more space on the paper (D-REASONCODES-2).
 */
const LONG: Record<string, string[]> = {
  problem: ['changed-elsewhere', 'unconfirmed', 'not-sent'],
  book: ['line-removed', 'has-lines'],
  catalog: ['book.isbn-not-found', 'book.sources-skipped', 'book.finish-card-first'],
  friends: ['no-address-book', 'lock-changed', 'friend-limit', 'unconfirmed', 'invite-used', 'wrong-domain', 'wrong-user-name'],
  visit: ['changing', 'incompatible'],
  refusal: ['has-lines', 'has-episodes', 'not-new', 'crate-full', 'ring-changed', 'card-full'],
  value: ['author.wrong-character', 'height.range', 'width.range', 'thickness.range', 'isbn.wrong-character', 'isbn.wrong-check-digit', 'password-link.used'],
}

void test('a note of the reader\'s card has space on two lines, also when a translation is longer', () => {
  const texts = JSON.parse(readFileSync(new URL('../../shared/messages/en-US.json', import.meta.url), 'utf8')) as Record<string, string>
  const long = Object.entries(texts).filter(([name, text]) => name.startsWith('client.') && text.replace(/, number}/, '}').length > 60).map(([name]) => name)
  assert.deepEqual(long.sort(), Object.entries(LONG).flatMap(([group, names]) => names.map((name) => `client.${group}.${name}`)).sort())
})

void test('the app uses each message', () => {
  const root = new URL('../../', import.meta.url)
  const codeOf = (directory: string, end: RegExp) =>
    readdirSync(new URL(directory, root), { recursive: true, encoding: 'utf8' }).filter((file) => end.test(file)).map((file) => readFileSync(new URL(`${directory}/${file}`, root), 'utf8')).join('\n')
  const web = codeOf('web/src', /(?<!\.gen|\.test)\.tsx?$/)
  const client = codeOf('shared/client/src/commonMain', /\.kt$/)
  const unused = loadCatalog().map(({ name }) => name).filter((name) => {
    if (!name.startsWith('client.')) return !web.includes(`'${name}'`) && !web.includes(`\`${name.replace(/[^.]+$/, '')}\${`)
    const [, ...words] = name.split(/[.-]/)
    return !client.includes(`ClientMessages.${words.map((word, index) => (index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))).join('')}(`)
  })
  assert.deepEqual(unused, [])
})

void test('a form that the formatter doesn\'t know stops the build', () => {
  for (const [text, problem] of [
    ['{count, plural, other {# lines}}', /no form "one"/],
    ['{count, plural, one {# line}}', /syntax is wrong \(MISSING_OTHER_CLAUSE/],
    ['{count, plural, one {#} few {#} other {#}}', /no plural form "few"/],
    ['{count, plural, offset:1 one {#} other {#}}', /offset/],
    ['{count, selectordinal, one {#st} other {#th}}', /selectordinal/],
    ['{a, select, x {{b, plural, one {#} other {#}}} other {}}', /inside of another/],
    ['{day, date}', /is a date/],
    ['{hour, time, short}', /is a date or a time/],
    ['{part, number, percent}', /can't have a style/],
    ['Read <b>this</b>', /<b> isn't possible/],
    ['{a} and {a, number}', /two types/],
    ['{user_name}', /valid name of a parameter/],
    ['{name', /syntax is wrong/],
  ] as const) {
    assert.throws(() => read(text), problem, text)
  }
})

void test('each message has a valid name, a text, and a note about its parameters', () => {
  const catalog = (texts: string, notes: string) => readCatalog(readTexts(texts, 'texts', NAMES), readTexts(notes, 'notes', NAMES), 'en-US')
  assert.equal(catalog('{ "$schema": "x", "a.b": "Hi {name}" }', '{ "a.b": "{name} is a reader." }').length, 1)
  assert.throws(() => catalog('{ "a.b": "Hi" }', '{}'), /no note/)
  assert.throws(() => catalog('{ "a.b": "Hi {name}" }', '{ "a.b": "A greeting" }'), /doesn't explain \{name\}/)
  assert.throws(() => catalog('{}', '{ "a.b": "Old" }'), /isn't a message/)
  assert.throws(() => catalog('{ "Title": "Hi" }', '{}'), /isn't a valid name/)
  assert.throws(() => catalog('{ "a.b": " " }', '{}'), /has no text/)
  assert.throws(() => catalog('{\n  "a.b": "One",\n  "a.b": "Two"\n}', '{}'), /there twice/)
})

void test('the types have the parameters of each message', () => {
  const texts = new Map([['a.plain', 'Hi'], ['a.all', '{name} {count, plural, one {#} other {#}} {kind, select, x {} other {}}']])
  const code = toModule(readCatalog(texts, new Map([['a.plain', 'Note'], ['a.all', '{name} {count} {kind}']]), 'en-US'))
  assert.match(code, /"a\.plain": null/)
  assert.match(code, /"a\.all": \{ name: string; count: number; kind: "x" \| "other" \}/)
})

void test('the texts of the keeper\'s side are in a file of their own', () => {
  const [own, all] = [loadCatalog().filter(isOfKeeper), loadCatalog().filter((each) => !isOfKeeper(each))]
  assert.ok(own.length > 100)
  assert.match(toModule(own, 'keeperEnglish', 'KeeperMessages'), /export interface KeeperMessages \{[^]*export const keeperEnglish/)
  assert.doesNotMatch(toModule(all), /"keeper\./)
})

void test('the test language is longer, has brackets, and keeps the parameters', () => {
  const write = (text: string, values = {}) => formatPattern(toTestLanguage(read(text).pattern), values, rules)
  assert.equal(write('Calm'), '[Çåłm ~]')
  assert.equal(write('Welcome, {name}. The library opens.', { name: 'Ada' }), '[Wéłçömé, Ada. Thé łîbrårý öpéñš. ~~~~~~ ~~]')
  assert.equal(write('{count, plural, one {# line} other {# lines}}', { count: 2 }), '[2 łîñéš ~]')
  for (const { text, pattern } of loadCatalog()) {
    if (typeof pattern !== 'string' || pattern.length < 8) continue
    const { length } = toTestLanguage(pattern)
    assert.ok(length >= text.length * 1.35 && length <= text.length * 1.4 + 6, `${text} has ${String(length)} letters`)
  }
  // The pattern of a date has no words, and the reader can edit a written date.
  assert.equal(write('{month} {day}, {year}', { month: 'May', day: '1', year: '2026' }), 'May 1, 2026')
})

/** The code points in a WOFF2 file. Its table `cmap` isn't transformed, so it is a plain part of the compressed data. */
function lettersOf(file: string): Set<number> {
  const font = readFileSync(new URL(`../node_modules/${file}`, import.meta.url))
  let at = 48
  const readLength = () => {
    let value = 0
    for (;;) {
      const byte = font.readUInt8(at++)
      value = value * 128 + (byte & 127)
      if (byte < 128) return value
    }
  }
  let offset = 0
  let start = -1
  for (let table = 0; table < font.readUInt16BE(12); table++) {
    const flags = font.readUInt8(at++)
    if ((flags & 63) === 63) at += 4
    const original = readLength()
    // The tables 10 (glyf) and 11 (loca) are transformed in version 0, and all other ones in another version.
    const isTransformed = [10, 11].includes(flags & 63) ? flags >> 6 === 0 : flags >> 6 !== 0
    const length = isTransformed ? readLength() : original
    if ((flags & 63) === 0) start = offset
    offset += length
  }
  const cmap = brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20))).subarray(start)
  const letters = new Set<number>()
  for (let index = 0; index < cmap.readUInt16BE(2); index++) {
    const table = cmap.subarray(cmap.readUInt32BE(4 + index * 8 + 4))
    if (table.readUInt16BE(0) !== 4) continue
    const count = table.readUInt16BE(6) / 2
    for (let segment = 0; segment < count; segment++) {
      const [end, first] = [table.readUInt16BE(14 + segment * 2), table.readUInt16BE(16 + (count + segment) * 2)]
      for (let code = first; code <= end && code < 0xffff; code++) letters.add(code)
    }
  }
  return letters
}

void test('the fonts of the papers have all letters of the test language', () => {
  for (const name of ['@fontsource/special-elite/files/special-elite-SET-400-normal.woff2', '@fontsource-variable/caveat/files/caveat-SET-wght-normal.woff2', '@fontsource-variable/eb-garamond/files/eb-garamond-SET-wght-normal.woff2']) {
    const letters = new Set(['latin', 'latin-ext'].flatMap((set) => [...lettersOf(name.replace('SET', set))]))
    assert.ok(letters.has(0x41) && !letters.has(0x4e00), name)
    assert.deepEqual([...Object.values(ACCENTS), '[', ']', '~'].filter((letter) => !letters.has(letter.codePointAt(0) ?? 0)), [], name)
  }
})
