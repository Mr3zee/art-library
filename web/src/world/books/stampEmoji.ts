/** The widths of an emoji go up to whole pixels at each size, so a scaled one would have another place. */
export const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u20E3]/u

let sheet: CanvasRenderingContext2D | null = null

/**
 * The share of the ink for one pixel of an emoji. A binder has one ink, so the stamp shows the dark parts of the picture and its lines.
 *
 * @param light from 0 to 1, in comparison with the lightest and the darkest place of the text
 * @param edge how much the light or the outline changes beside the pixel, from 0 to 1
 */
export function inkOf(alpha: number, light: number, edge: number): number {
  const tone = 0.15 + 1.25 * (1 - light)
  return alpha * Math.min(1, Math.max(tone, edge * 2.2))
}

/**
 * Draws a line of text with emoji in one ink, as a stamp in the cloth. The system has only colored pictures for them. The letters of the line
 * stay as they are. All values of the context are the ones for `fillText` at the origin.
 *
 * @param width the width of the line in units of the context
 */
export function stampText(context: CanvasRenderingContext2D, text: string, size: number, width: number) {
  const place = context.getTransform()
  const scale = Math.hypot(place.a, place.b)
  const [half, margin] = [Math.ceil(size * scale), 4]
  const wide = Math.ceil(width * scale) + 2 * (half + margin)
  const high = 2 * half + 2 * margin
  sheet ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!sheet || wide < 1 || high < 1) return
  // A new size also resets the state, so the ink is black.
  const { canvas } = sheet
  canvas.width = wide
  canvas.height = high
  sheet.font = context.font
  sheet.direction = context.direction
  sheet.letterSpacing = context.letterSpacing
  sheet.textAlign = context.textAlign
  sheet.textBaseline = context.textBaseline
  const start = context.textAlign === 'left' ? half + margin : context.textAlign === 'right' ? wide - half - margin : wide / 2
  sheet.setTransform(scale, 0, 0, scale, start, high / 2)
  sheet.fillText(text, 0, 0)
  const picture = sheet.getImageData(0, 0, wide, high)
  toInk(picture)
  sheet.setTransform(1, 0, 0, 1, 0, 0)
  sheet.putImageData(picture, 0, 0)
  sheet.globalCompositeOperation = 'source-in'
  sheet.fillStyle = context.fillStyle
  sheet.fillRect(0, 0, wide, high)
  sheet.globalCompositeOperation = 'source-over'
  context.drawImage(canvas, -start / scale, -high / 2 / scale, wide / scale, high / scale)
}

/** Changes the colors of a picture into the alpha of one ink. */
export function toInk({ data, width, height }: { data: Uint8ClampedArray; width: number; height: number }) {
  const count = width * height
  const lights = new Float32Array(count)
  const alphas = new Float32Array(count)
  for (let at = 0; at < count; at++) {
    const [red = 0, green = 0, blue = 0, alpha = 0] = [data[at * 4], data[at * 4 + 1], data[at * 4 + 2], data[at * 4 + 3]]
    lights[at] = (0.3 * red + 0.59 * green + 0.11 * blue) / 255
    alphas[at] = alpha / 255
  }
  const seen = (at: number) => (alphas[at] ?? 0) * (1 - (lights[at] ?? 0) * 0.8)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      const alpha = alphas[at] ?? 0
      if (alpha === 0) continue
      const [left, right] = [x > 0 ? seen(at - 1) : 0, x + 1 < width ? seen(at + 1) : 0]
      const [above, below] = [y > 0 ? seen(at - width) : 0, y + 1 < height ? seen(at + width) : 0]
      data[at * 4 + 3] = Math.round(255 * inkOf(alpha, lights[at] ?? 0, Math.hypot(right - left, below - above)))
    }
  }
}
