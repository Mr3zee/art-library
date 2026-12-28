import { CanvasTexture, Color, SRGBColorSpace, type Texture } from 'three'
import { tokens } from '../../../design/design.ts'
import { LIGHTS, type Light } from './boxLook.ts'

const PIXELS = 160
/** The rings of the glass, as in the lamp of a signal, in parts of its radius. */
const RINGS = [0.36, 0.56, 0.74, 0.9]

/** The part of the picture with a lens in this light. */
export const rectOfLight = (light: Light) => [LIGHTS.indexOf(light) / LIGHTS.length, 0, 1 / LIGHTS.length, 1] as const

/** A lens in each of its lights, side by side. A lamp that shines is brightest in its middle, and a dark one shows the room on its glass. */
export function paintLenses(): Texture {
  const canvas = document.createElement('canvas')
  canvas.width = PIXELS * LIGHTS.length
  canvas.height = PIXELS
  const context = canvas.getContext('2d')
  const css = (color: Color) => `#${color.getHexString()}`
  const [white, black] = [new Color(tokens['color.paper.light']), new Color(tokens['color.shadow'])]
  const glass: Readonly<Record<Light, Color>> = {
    DARK: new Color(tokens['color.pad.steel']).lerp(black, 0.62),
    GREEN: new Color(tokens['color.ribbon.finished']),
    YELLOW: new Color(tokens['color.ribbon.in_progress']),
    RED: new Color(tokens['color.ribbon.dropped']),
  }
  if (context) {
    for (const [index, light] of LIGHTS.entries()) {
      const color = glass[light]
      const isDark = light === 'DARK'
      context.save()
      context.translate(index * PIXELS, 0)
      context.beginPath()
      context.rect(0, 0, PIXELS, PIXELS)
      context.clip()
      const half = PIXELS / 2
      const fill = context.createRadialGradient(half, half * (isDark ? 0.8 : 1), 0, half, half, half)
      const steps = isDark
        ? [[0, color.clone().lerp(white, 0.16)], [0.6, color], [1, color.clone().lerp(black, 0.6)]] as const
        : [[0, color.clone().lerp(white, 0.72)], [0.3, saturated(color, 1.5)], [0.8, saturated(color, 1.15)], [1, color.clone().lerp(black, 0.35)]] as const
      for (const [at, tone] of steps) fill.addColorStop(at, css(tone))
      context.fillStyle = fill
      context.fillRect(0, 0, PIXELS, PIXELS)
      // Each ring of the glass has a dark groove and a bright edge.
      for (const ring of RINGS) {
        for (const [away, tone, strength] of [[0, black, 0.34], [3, white, 0.2]] as const) {
          context.globalAlpha = strength
          context.strokeStyle = css(tone)
          context.lineWidth = 3
          context.beginPath()
          context.arc(half, half, half * ring - away, 0, 2 * Math.PI)
          context.stroke()
        }
      }
      // The window of the room on the round glass.
      context.globalAlpha = isDark ? 0.5 : 0.34
      context.strokeStyle = css(white)
      context.lineCap = 'round'
      context.lineWidth = PIXELS * 0.05
      context.beginPath()
      context.arc(half, half, half * 0.8, Math.PI * 1.14, Math.PI * 1.42)
      context.stroke()
      context.restore()
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function saturated(color: Color, light: number): Color {
  const own = { h: 0, s: 0, l: 0 }
  color.getHSL(own)
  return new Color().setHSL(own.h, Math.min(1, own.s * 1.35), Math.min(0.62, own.l * light))
}
