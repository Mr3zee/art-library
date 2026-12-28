import { CanvasTexture, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../../design/fonts.ts'
import { widthOfText, writeLabel } from '../../letters.ts'
import { FACE } from './boxPlan.ts'

/** A word on the face. `x` is its left end, or its middle when it is centered. */
export interface FaceWord {
  text: string
  x: number
  y: number
  /** The size of the letters, and the space for the word, in millimeters. A longer word gets smaller. */
  size: number
  width: number
  isCentered: boolean
}

/** An engraved line from one point to another one. */
export type FaceLine = readonly [x: number, y: number, toX: number, toY: number]

/** The plate is darker than white, so the edge of a cut can be brighter. */
const PLATE_LIGHT = 0.85
const LINE_MM = 0.45
const MOST_PIXELS = 4096

/** The picture of the brass face with its engraved words and lines. The material gives it the color of the brass. @param density pixels for one millimeter */
export function engraveFace(words: readonly FaceWord[], lines: readonly FaceLine[], density: number): Texture {
  const [width, height] = [FACE.right - FACE.left, FACE.high - FACE.low]
  const scale = Math.min(density, MOST_PIXELS / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const context = canvas.getContext('2d')
  if (context) {
    context.scale(canvas.width / width, canvas.height / height)
    context.fillStyle = 'black'
    context.fillRect(0, 0, width, height)
    context.fillStyle = 'white'
    context.globalAlpha = PLATE_LIGHT
    context.fillRect(0, 0, width, height)
    context.globalAlpha = 1
    /** The lower edge of a cut takes the light. */
    const cut = (depth: number, draw: () => void) => {
      for (const [color, below] of [['white', depth], [tokens['color.ink.print'], 0]] as const) {
        context.fillStyle = context.strokeStyle = color
        context.save()
        context.translate(0, below)
        draw()
        context.restore()
      }
    }
    const family = tokens['font.print']
    const letters = { family: `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`, weight: 600 }
    context.textBaseline = 'middle'
    for (const { text, x, y, size, width: space, isCentered } of words) {
      const now = size * Math.min(1, space / Math.max(1, widthOfText(letters, text) * size))
      context.textAlign = isCentered ? 'center' : 'left'
      cut(now * 0.05, () => { writeLabel(context, letters, now, text, x - FACE.left, FACE.high - y, space) })
    }
    context.lineWidth = LINE_MM
    context.lineCap = 'round'
    for (const [x, y, toX, toY] of lines) {
      cut(LINE_MM * 0.5, () => {
        context.beginPath()
        context.moveTo(x - FACE.left, FACE.high - y)
        context.lineTo(toX - FACE.left, FACE.high - toY)
        context.stroke()
      })
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
