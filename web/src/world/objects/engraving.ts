import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'

const PLATE_LIGHT = 0.85

export interface EngravedWord {
  text: string
  /** The middle of the word, from the left edge of the plate in millimeters. */
  x: number
  size: number
}

/** The picture of a metal plate with engraved words. The material gives it the color of the metal. @param density pixels for one millimeter */
export function engrave(words: readonly EngravedWord[], width: number, height: number, density: number): Texture {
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
    for (const { text, x, size } of words) {
      context.font = `600 ${String(size)}px "${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
      // The lower edge of a cut takes the light.
      context.fillStyle = 'white'
      context.fillText(text, x, height / 2 + size * 0.045)
      context.fillStyle = tokens['color.ink.print']
      context.fillText(text, x, height / 2)
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
