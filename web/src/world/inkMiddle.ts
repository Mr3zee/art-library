/** The size at which a text is drawn to find its ink. */
const MEASURE_PX = 100

/** Where the middle of the ink of a text is, in em, seen from the point of `fillText` with a centered text on its baseline. */
export interface InkMiddle {
  x: number
  y: number
}

const known = new Map<string, InkMiddle>()

/**
 * Finds the middle of the ink of a text: the eye judges the ink, not the advance width or the middle of the line. It draws
 * the text and looks at the pixels, because WebKit measures the sides of a text by its advance width and not by its ink.
 *
 * @param font the weight and the family
 */
export function inkMiddle(text: string, weight: string, family: string): InkMiddle {
  const font = `${weight} ${String(MEASURE_PX)}px ${family}`
  const key = `${font}|${text}`
  const before = known.get(key)
  if (before) return before
  const canvas = document.createElement('canvas')
  const width = (canvas.width = MEASURE_PX * (text.length + 1))
  const height = (canvas.height = MEASURE_PX * 2)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const middle = { x: 0, y: 0 }
  if (!context) return middle
  const [originX, baseline] = [width / 2, MEASURE_PX * 1.4]
  context.font = font
  context.textAlign = 'center'
  context.fillText(text, originX, baseline)
  const data = context.getImageData(0, 0, width, height).data
  let [left, right, top, bottom] = [width, 0, height, 0]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // A pixel that is at least half covered is ink.
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 128) continue
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
    }
  }
  if (right === 0) return middle
  middle.x = ((left + right) / 2 - originX) / MEASURE_PX
  middle.y = ((top + bottom) / 2 - baseline) / MEASURE_PX
  // Before the font is there, the letters are the ones of another font.
  if (document.fonts.check(font)) known.set(key, middle)
  return middle
}
