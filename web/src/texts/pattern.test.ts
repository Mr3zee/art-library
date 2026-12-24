import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readMessage } from '../../scripts/catalog.ts'
import { formatPattern, type Values } from './pattern.ts'

const rulesOf = (language: string) => {
  const plurals = new Intl.PluralRules(language)
  return { number: (value: number) => new Intl.NumberFormat(language).format(value), plural: (value: number) => plurals.select(value) }
}
const formsOf = (language: string) => new Intl.PluralRules(language).resolvedOptions().pluralCategories

const write = (text: string, values: Values = {}, language = 'en-US') => formatPattern(readMessage('a.b', text, formsOf(language)).pattern, values, rulesOf(language))

void test('a text without parameters stays as it is, also with an apostrophe', () => {
  assert.equal(write('Leave it'), 'Leave it')
  assert.equal(write('It isn\'t there, and it isn’t here.'), 'It isn\'t there, and it isn’t here.')
  assert.equal(write('Two braces: \'{}\', and one quote: \'\''), 'Two braces: {}, and one quote: \'')
})

void test('a parameter is a text, and a number has the form of the region', () => {
  assert.equal(write('Welcome, {name}.', { name: 'Ada {x}' }), 'Welcome, Ada {x}.')
  assert.equal(write('Below {max, number}', { max: 12345 }), 'Below 12,345')
  assert.equal(write('Below {max, number}', { max: 12345 }, 'de-DE'), 'Below 12.345')
})

void test('a name from right to left doesn\'t turn the words around it', () => {
  assert.equal(write('{name}, 2 books', { name: 'ספרים' }), '\u2068ספרים\u2069, 2 books')
})

void test('a plural has the forms of its language, and an exact number is stronger', () => {
  const english = '{count, plural, =0 {No lines} one {# line} other {# lines}} of {name}'
  assert.deepEqual([0, 1, 2, 2000].map((count) => write(english, { count, name: 'A' })), ['No lines of A', '1 line of A', '2 lines of A', '2,000 lines of A'])
  const russian = '{count, plural, one {# книга} few {# книги} many {# книг} other {# книги}}'
  assert.deepEqual([1, 3, 5, 21, 112].map((count) => write(russian, { count }, 'ru')), ['1 книга', '3 книги', '5 книг', '21 книга', '112 книг'])
  const arabic = '{count, plural, zero {zero} one {one} two {two} few {few} many {many} other {other}}'
  assert.deepEqual([0, 1, 2, 3, 11, 100].map((count) => write(arabic, { count }, 'ar')), ['zero', 'one', 'two', 'few', 'many', 'other'])
})

void test('a select chooses one text, and an unknown value gets the last one', () => {
  const text = '{field, select, title {The title} other {This text}} has more than {max, number} characters.'
  assert.equal(write(text, { field: 'title', max: 10 }), 'The title has more than 10 characters.')
  assert.equal(write(text, { field: 'constructor', max: 10 }), 'This text has more than 10 characters.')
})
