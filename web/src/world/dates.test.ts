import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { dateOrderOf, localDay } from './dates.ts'

const zone = process.env['TZ']
afterEach(() => {
  if (zone === undefined) delete process.env['TZ']
  else process.env['TZ'] = zone
})

void test('the locale decides if the day or the month is first', () => {
  for (const language of ['en-GB', 'de', 'ru', 'fr-FR', 'pt-BR']) assert.equal(dateOrderOf(language), 'DAY_FIRST', language)
  for (const language of ['en-US', 'ja', 'sv-SE', 'en-CA', 'zh-CN']) assert.equal(dateOrderOf(language), 'MONTH_FIRST', language)
})

void test('today is the day in the time zone of the user', () => {
  const moment = new Date('2026-12-31T23:30:00Z')
  process.env['TZ'] = 'Asia/Tokyo'
  assert.equal(localDay(moment), '2027-01-01')
  process.env['TZ'] = 'America/New_York'
  assert.equal(localDay(moment), '2026-12-31')
  assert.equal(localDay(new Date('2026-03-05T12:00:00Z')), '2026-03-05')
})
