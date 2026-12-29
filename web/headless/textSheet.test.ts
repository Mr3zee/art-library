import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anything } from './fakeBrowser.ts'

const { TextSheet } = await import('../src/world/objects/TextSheet.ts')
const WORDS = { text: 'Films', width: 40, height: 12, size: 8, font: 'font.label', lines: 1, isInkCentered: true } as const

/** How many times a new sheet fills a place that no paper has. Each paper paints inside its own clip. */
function fillsBesidePapers(build: () => unknown) {
  let fills = 0
  let isInPaper = false
  const own = anything({
    clip: () => { isInPaper = true },
    restore: () => { isInPaper = false },
    fillRect: () => { if (!isInPaper) fills++ },
    measureText: (text: string) => ({ width: text.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
  })
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document') ?? {}
  Object.defineProperty(globalThis, 'document', { ...before, value: { createElement: () => anything({ width: 300, height: 150, getContext: () => own }) } })
  try { build() } finally { Object.defineProperty(globalThis, 'document', before) }
  return fills
}

void test('the places beside the papers of a sheet are clear, so a sign with its ink in the middle shows no line at its edge', () => {
  assert.equal(fillsBesidePapers(() => new TextSheet([WORDS, { ...WORDS, text: 'Books' }], 2)), 0)
})

void test('a sheet for a thing with blank sides has the color of paper beside its papers too', () => {
  assert.equal(fillsBesidePapers(() => new TextSheet([WORDS], 2, { hasGround: true })), 1)
})
