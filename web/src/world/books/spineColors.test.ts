import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseDesign } from '../../design/validate.ts'
import { chromaOf, contrast, linearChannels, luminance, READABLE_CONTRAST } from '../../design/contrast.ts'
import { colorsOfSpine, dye } from './spineColors.ts'

const file = new URL('../../design/warm-study.design.json', import.meta.url)
const { tokens } = parseDesign(JSON.parse(readFileSync(file, 'utf8')))

const kotlin = readFileSync(
  new URL('../../../../shared/domain/src/commonMain/kotlin/io/github/mr3zee/artlibrary/domain/BookLook.kt', import.meta.url),
  'utf8',
)
const clothPalette = [...(kotlin.split('val clothPalette')[1] ?? '').matchAll(/0x([0-9a-f]{6}), \/\//g)].map(
  ([, color = '']) => `#${color}`,
)

/** The rule of `readableTextColor` in `BookLook.kt`. */
function textColorOn(cloth: string): string {
  const best = (colors: string[]) => colors.sort((a, b) => contrast(b, cloth) - contrast(a, cloth))[0] ?? ''
  const soft = best(['#f7f0e0', '#1f1a14'])
  return contrast(soft, cloth) >= READABLE_CONTRAST ? soft : best(['#ffffff', '#000000'])
}

const levels = ['00', '33', '66', '99', 'cc', 'ff']
const grid = levels.flatMap((red) => levels.flatMap((green) => levels.map((blue) => `#${red}${green}${blue}`)))

void test('each text of a spine is readable on the cloth and on the panel', () => {
  assert.equal(clothPalette.length, 10)
  const looks = [...clothPalette, ...grid].map((spineColor) => ({ spineColor, textColor: textColorOn(spineColor) }))
  looks.push({ spineColor: tokens['color.placeholder.cloth'], textColor: tokens['color.placeholder.text'] })
  for (const look of looks) {
    for (const binding of ['CLOTH', 'PAPER', 'LEATHER']) {
      const { cloth, ink, panel } = colorsOfSpine({ ...look, binding }, tokens)
      // RULES, DOUBLE_RULES, RAISED_BANDS, and NONE have the cloth behind the text. PANEL has the panel.
      for (const background of [cloth, panel]) {
        assert.ok(contrast(ink, background) >= READABLE_CONTRAST, `${ink} on ${background}, ${binding}`)
      }
    }
  }
})

void test('dark cloth and leather have gold text, and paper does not', () => {
  const look = { spineColor: '#2b3f5c', textColor: '#f7f0e0' }
  assert.equal(colorsOfSpine({ ...look, binding: 'CLOTH' }, tokens).ink, tokens['color.ink.gold'])
  assert.equal(colorsOfSpine({ ...look, binding: 'PAPER' }, tokens).ink, look.textColor)
})

void test('cloth and leather have no stronger color than a dye, with the same lightness, and a printed cover keeps its color', () => {
  const max = tokens['color.cloth.max-chroma']
  for (const spineColor of grid) {
    const look = { spineColor, textColor: textColorOn(spineColor) }
    assert.equal(colorsOfSpine({ ...look, binding: 'PAPER' }, tokens).cloth, spineColor)
    for (const binding of ['CLOTH', 'LEATHER']) {
      const { cloth } = colorsOfSpine({ ...look, binding }, tokens)
      assert.ok(chromaOf(linearChannels(cloth)) <= max + 0.004, `${spineColor} becomes ${cloth}`)
      assert.ok(Math.abs(luminance(cloth) - luminance(spineColor)) < 0.01, `${spineColor} becomes ${cloth}`)
    }
  }
})

void test('the largest limit changes no color, and a color below the limit stays', () => {
  for (const color of grid) assert.equal(dye(color, 0.4), color)
  assert.equal(dye('#7a2e2a', tokens['color.cloth.max-chroma']), '#7a2e2a')
})
