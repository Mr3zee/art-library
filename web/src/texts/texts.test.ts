import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createBookcaseViewModel, createInMemoryGateway, createOpenBookViewModel, createReaderCardViewModel } from 'art-library-client'
import { formats, say, setPatterns, setRegion, t, writeDate, writeDay } from './texts.ts'
import { english } from './english.gen.ts'
import { testLanguage } from './testLanguage.gen.ts'

afterEach(() => {
  setRegion('US')
  setPatterns(english)
})

void test('a written date has the order of the region', () => {
  const written = ['US', 'GB', 'DE', 'JP'].map((region) => {
    setRegion(region)
    return [writeDate('2026-12-24'), writeDate('2026-12-04', 'short'), writeDate('2026-12'), writeDate('2026'), writeDay('2026-12-31')]
  })
  assert.deepEqual(written, [
    ['December 24, 2026', 'Dec 4, 2026', 'December 2026', '2026', 'December 31'],
    ['24 December 2026', '4 Dec 2026', 'December 2026', '2026', '31 December'],
    ['24 December 2026', '4 Dec 2026', 'December 2026', '2026', '31 December'],
    ['2026 December 24', '2026 Dec 4', 'December 2026', '2026', 'December 31'],
  ])
})

void test('the test language writes the same dates, and changes the messages of the view models', () => {
  setRegion('US')
  setPatterns(testLanguage)
  assert.equal(writeDate('2026-12-24'), 'December 24, 2026')
  assert.equal(t('desk.motion.calm'), '[Çåłm ~]')
  assert.match(say({ id: 'client.card.password.too-short', args: { min: 10 } }), /^\[.* 10 .*~\]$/)
  assert.equal(say({ id: '', args: { text: 'Not in the catalog' } }), 'Not in the catalog')
  assert.equal(say(null), null)
})

void test('a message of a view model comes through the client package with its parameters', async () => {
  const model = createReaderCardViewModel(createInMemoryGateway(0, false, 0, 'OPEN', false))
  const stop = model.subscribe(() => undefined)
  while (!model.getSnapshot().form) await new Promise((resolve) => setTimeout(resolve, 5))
  model.submit()
  assert.equal(say(model.getSnapshot().form?.fields[0]?.problem), 'Write your user name.')
  model.openForm('REGISTER')
  model.type('PASSWORD', 'short')
  model.submit()
  const wrong = model.getSnapshot().form?.fields.find(({ field }) => field === 'PASSWORD')
  assert.deepEqual(wrong?.problem?.args, { min: 10 })
  assert.match(say(wrong?.problem) ?? '', / 10 /)
  stop()
  model.close()
})

void test('the app can read each date that it writes, in each region', async () => {
  const gateway = createInMemoryGateway(0, true, 0, 'OPEN', false)
  const shelves = createBookcaseViewModel(gateway)
  const stop = shelves.subscribe(() => undefined)
  while (!shelves.getSnapshot().isLoaded) await new Promise((resolve) => setTimeout(resolve, 5))
  const itemId = shelves.getSnapshot().shelves.flatMap(({ books }) => books)[0]?.book.itemId ?? ''
  for (const region of ['US', 'DE', 'JP']) {
    setRegion(region)
    const model = createOpenBookViewModel(gateway, formats().dateOrder, writeDate)
    const end = model.subscribe(() => undefined)
    model.pullOut(itemId)
    model.writeEntry('')
    for (let day = 0; day < 366; day++) {
      const date = new Date(Date.UTC(2024, 0, 1 + day)).toISOString().slice(0, 10)
      for (const width of ['long', 'short'] as const) {
        model.typeDate(writeDate(date, width))
        assert.equal(model.getSnapshot().entry?.understoodDate, writeDate(date), `${region}, ${date}`)
      }
    }
    end()
    model.close()
  }
  stop()
  shelves.close()
})
