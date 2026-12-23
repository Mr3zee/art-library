import { CanvasTexture, SRGBColorSpace } from 'three'
import { hash } from '../../design/noise.ts'

/** One feather: a shaft with many fine barbs. Some of them are apart, so the outline is soft. The tone is white. */
export function createFeatherPicture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  const [width, height] = [128, 512]
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  if (!context) return texture
  const middle = width / 2
  context.lineCap = 'round'
  for (let index = 0; index < 340; index++) {
    const along = index / 340
    const y = height * (0.05 + along * 0.9)
    for (const side of [-1, 1]) {
      const noise = hash(index, side + 2, 7)
      // Narrow at the quill, wide in the middle, and round at the end.
      const outline = Math.sin((0.07 + along * 0.86) * Math.PI) ** 0.6
      const reach = middle * 0.94 * outline * (0.86 + noise * 0.14) * (hash(index >> 3, side + 5, 9) > 0.86 ? 0.72 : 1)
      const light = 0.78 + noise * 0.22
      context.globalAlpha = 0.92
      context.strokeStyle = toGray(light)
      context.lineWidth = 1.5
      context.beginPath()
      context.moveTo(middle, y)
      context.quadraticCurveTo(middle + side * reach * 0.6, y + 6, middle + side * reach, y + 26 + noise * 8)
      context.stroke()
    }
  }
  context.globalAlpha = 1
  context.strokeStyle = toGray(1)
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(middle, 0)
  context.lineTo(middle, height * 0.93)
  context.stroke()
  return texture
}

function toGray(light: number): string {
  const byte = Math.round(light * 255).toString(16).padStart(2, '0')
  return `#${byte}${byte}${byte}`
}
