import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Formats, isRegion, regionOf, toCapitals } from './Formats.ts'

const of = (region: string) => new Formats('en-US', region)

void test('the region of a browser is the one of its language, or the usual one', () => {
  assert.deepEqual(['en-US', 'en-GB', 'de', 'ja', 'en', 'en-RU', 'pt', 'zh-Hant', 'not a tag'].map(regionOf), ['US', 'GB', 'DE', 'JP', 'US', 'RU', 'BR', 'TW', 'US'])
  assert.deepEqual(['US', 'DE', '419', 'us', 'USA', '', 'D3'].map(isRegion), [true, true, true, false, false, false, false])
})

void test('dates, numbers, and the typed date have the form of the region, and the words are English', () => {
  assert.deepEqual(['US', 'GB', 'DE', 'JP'].map((region) => [of(region).shortDate('2026-12-24'), of(region).dateForm, of(region).dateOrder, of(region).number(8.75), of(region).number(12345)]), [
    ['12/24/2026', 'month-first', 'MONTH_FIRST', '8.75', '12,345'],
    ['24/12/2026', 'day-first', 'DAY_FIRST', '8.75', '12,345'],
    ['24.12.2026', 'day-first', 'DAY_FIRST', '8,75', '12.345'],
    ['2026/12/24', 'year-first', 'MONTH_FIRST', '8.75', '12,345'],
  ])
  assert.deepEqual([of('DE').month(12), of('JP').month(3, 'short')], ['December', 'Mar'])
})

void test('a region decides if the day or the month is first in a typed date', () => {
  for (const region of ['GB', 'DE', 'RU', 'FR', 'BR']) assert.equal(of(region).dateOrder, 'DAY_FIRST', region)
  for (const region of ['US', 'JP', 'SE', 'CA', 'CN']) assert.equal(of(region).dateOrder, 'MONTH_FIRST', region)
})

void test('the digits and the calendar are always the same', () => {
  assert.equal(of('EG').number(1234).replace(/\D/g, ''), '1234')
  assert.match(of('TH').shortDate('2026-12-24'), /2026/)
  assert.match(of('SA').shortDate('2026-12-24'), /2026/)
})

void test('a list and the alphabet have the rules of the language in each region', () => {
  const names = ['Zoe', 'Åsa', 'adam', 'Book 10', 'Book 9', 'Émile', 'Emma', 'Ян', 'Анна']
  for (const region of ['US', 'GB', 'DE', 'JP', 'SE']) {
    assert.equal(of(region).list(['Ann', 'Ben', 'Cem']), 'Ann, Ben, and Cem')
    assert.deepEqual([...names].sort(of(region).compare), ['adam', 'Åsa', 'Book 9', 'Book 10', 'Émile', 'Emma', 'Zoe', 'Анна', 'Ян'], region)
  }
  assert.equal(of('US').compare('le guin', 'Le Guin'), 0)
  assert.equal(of('US').compare('E\u0301mile', 'emile'), 0)
})

void test('Greek capitals have no accents, and the other scripts keep theirs', () => {
  assert.equal(toCapitals('Οδύσσεια, Καζαντζάκης'), 'ΟΔΥΣΣΕΙΑ, ΚΑΖΑΝΤΖΑΚΗΣ')
  assert.equal(toCapitals('Μάιος, ρολόι, προϊόν, Ὀδύσσεια, Émile'), 'ΜΑΪΟΣ, ΡΟΛΟΪ, ΠΡΟΪΟΝ, ΟΔΥΣΣΕΙΑ, ÉMILE')
  for (const text of ['Tõde ja õigus', 'Émile, Straße', 'Їжак і ґава', 'Ёлка', 'İstanbul fix']) assert.equal(toCapitals(text), text.toUpperCase())
})

void test('a time has the form of the region', () => {
  const millis = new Date(2026, 11, 28, 15, 40).getTime()
  // Some regions have a narrow space before "PM".
  assert.equal(new Formats('en-US', 'US').time(millis).replace(/\s/u, ' '), '3:40 PM')
  assert.equal(new Formats('en-US', 'DE').time(millis), '15:40')
})
