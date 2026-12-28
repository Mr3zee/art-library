import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import { widthOfText, writeLabel } from '../letters.ts'
import { placeWords } from './wordPlaces.ts'

const PLATE_LIGHT = 0.85

/** The smallest space between two words, in parts of the size of the letters. */
const GAP = 0.5

export interface EngravedWord {
  text: string
  /** The place for the middle of the word, from the left edge of the plate in millimeters. A long word moves away from the other ones. */
  x: number
}

export interface Engraving {
  texture: Texture
  /** The size of the letters in millimeters. It is smaller than the wanted one only when all words together are too long. */
  size: number
  /** The left and the right end of each word, in millimeters. */
  words: { text: string; left: number; right: number }[]
}

/** The picture of a metal plate with engraved words. The material gives it the color of the metal. @param size the size of the letters in millimeters. @param density pixels for one millimeter */
export function engrave(words: readonly EngravedWord[], size: number, width: number, height: number, density: number): Engraving {
  const engraved: Pick<Engraving, 'size' | 'words'> = { size, words: [] }
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * density)
  canvas.height = Math.ceil(height * density)
  const context = canvas.getContext('2d')
  if (context) {
    context.scale(canvas.width / width, canvas.height / height)
    // The plate is darker than white, so the edge of a cut can be brighter.
    context.fillStyle = 'black'
    context.fillRect(0, 0, width, height)
    context.fillStyle = 'white'
    context.globalAlpha = PLATE_LIGHT
    context.fillRect(0, 0, width, height)
    context.globalAlpha = 1
    const family = tokens['font.print']
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const letters = { family: `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`, weight: 600 }
    const widths = words.map(({ text }) => widthOfText(letters, text) * size)
    const { places, scale } = placeWords(words.map(({ x }, index) => ({ x, width: widths[index] ?? 0 })), width, size * GAP)
    engraved.size = size * scale
    words.forEach(({ text }, index) => {
      const x = places[index] ?? 0
      const half = ((widths[index] ?? 0) * scale) / 2
      engraved.words.push({ text, left: x - half, right: x + half })
      // The lower edge of a cut takes the light.
      context.fillStyle = 'white'
      writeLabel(context, letters, engraved.size, text, x, height / 2 + engraved.size * 0.045, width)
      context.fillStyle = tokens['color.ink.print']
      writeLabel(context, letters, engraved.size, text, x, height / 2, width)
    })
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return { ...engraved, texture }
}
