import assert from 'node:assert/strict'
import { test } from 'node:test'
import { t } from '../../../texts/texts.ts'
import { bookShelfWords as books } from '../books/shelfWords.ts'
import { filmShelfWords as films } from './shelfWords.ts'

void test('the ring names the things of its room, one or more of them', () => {
  assert.equal(films.label('Long evenings', 14), 'Long evenings, 14 titles')
  assert.equal(films.label('Long evenings', 1), 'Long evenings, 1 title')
  assert.equal(books.label('Classics', 14), 'Classics, 14 books')
  assert.equal(books.label('Classics', 1), 'Classics, 1 book')
  assert.equal(films.comesBack('Long evenings', 14), 'Long evenings comes back with its titles, but not with the ones that you moved since.')
  assert.equal(films.comesBack('Long evenings', 1), 'Long evenings comes back with its title, but not with the ones that you moved since.')
  assert.equal(films.isLost('Long evenings', 14), 'Long evenings can’t come back after this. Its titles stay where they are.')
  assert.equal(books.isLost('Classics', 1), 'Classics can’t come back after this. Its book stays where it is.')
  assert.equal(films.isBack('Long evenings'), 'Long evenings is back in the cabinet.')
  assert.equal(books.isBack('Classics'), 'Classics is back in the bookcase.')
})

void test('the paper of a shelf asks for the things of its room', () => {
  assert.equal(films.where(8), 'Where do its 8 titles go?')
  assert.equal(films.where(1), 'Where does its title go?')
  assert.equal(books.where(8), 'Where do its 8 books go?')
  assert.equal(films.whereSpoken(), 'Shelves for the titles')
})

void test('no line of the ring in the film room has a word of the book room', () => {
  const name = 'Long evenings'
  for (const count of [0, 1, 2]) {
    const all = [
      films.label(name, count), films.comesBack(name, count), films.isBack(name), films.isLost(name, count), films.where(count), films.whereSpoken(),
      t('ring.spoken', { count }), t('ring.fan.spoken'), t('ring.hang-up'), t('ring.throw'), t('ring.throw.tear'), t('ring.throw.keep'), t('ring.throw.done', { name }), t('ring.gone-to', { name }), t('ring.full'), t('ring.changed'),
    ]
    for (const text of all) assert.doesNotMatch(text, /book/i)
  }
})
