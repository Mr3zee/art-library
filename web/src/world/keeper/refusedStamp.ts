import { tokens } from '../../design/design.ts'

/** The print of a rubber stamp on the tag, in millimeters: its middle from the left upper corner of the tag, and its size. A hand is never exact, so it is turned a little. */
export const STAMP = { x: 24.2, y: 31, width: 33, height: 12.6, round: 2, turn: -0.055 } as const
/** The key in the stamp, from the middle: the ring, the shaft, and the bit. It has the form of the brass key. */
const KEY = { bow: -10.4, leaf: 2.35, end: 13.2, line: 1.9, bit: [8.4, 12.2], long: 4.4 } as const
/** The line through the middle of the shaft. It is steep, so the ring and the bit stay whole. */
const LINE = { x: 3.7, y: 4.8, width: 1.9, gap: 0.95 } as const
/** Places where the rubber had no ink: X and Y from the middle, and the radius. */
const BARE = [[-15.1, 4.6, 0.18], [-14.2, -5.2, 0.13], [-5.2, -4.4, 0.2], [-6.1, 4.1, 0.12], [5.6, 4.7, 0.16], [6.7, -3.9, 0.21], [14.9, -4.6, 0.17], [15.3, 2.1, 0.12], [10.3, -5.1, 0.11]] as const

/**
 * Prints the second mark of the tag: a stamp with a key that is struck out. Only "Key refused" has it, because the other causes are something to
 * do, and this one is a key that doesn't open the lock.
 *
 * @param context one unit is one millimeter, and the origin is the left upper corner of the tag
 */
export function printRefusedStamp(context: CanvasRenderingContext2D) {
  const { width, height, round } = STAMP
  const ink = tokens['color.ink.stamp']
  const paper = tokens['color.leather.light']
  context.save()
  context.translate(STAMP.x, STAMP.y)
  context.rotate(STAMP.turn)
  context.fillStyle = ink
  context.beginPath()
  context.roundRect(-width / 2, -height / 2, width, height, round)
  context.fill()

  // The rubber has a hole in the form of the key, so the key has the color of the paper.
  context.strokeStyle = paper
  context.lineWidth = KEY.line
  context.lineCap = 'butt'
  for (const [x, y] of [[-2.5, 0], [0.4, -2.4], [0.4, 2.4]] as const) {
    context.beginPath()
    context.arc(KEY.bow + x, y, KEY.leaf - KEY.line / 2 + 0.3, 0, Math.PI * 2)
    context.stroke()
  }
  context.beginPath()
  context.moveTo(KEY.bow + 1.2, 0)
  context.lineTo(KEY.end, 0)
  for (const x of KEY.bit) {
    context.moveTo(x, 0)
    context.lineTo(x, KEY.long)
  }
  context.stroke()

  // Ink on both sides keeps the line off the key.
  for (const [color, wide] of [[ink, LINE.width + 2 * LINE.gap], [paper, LINE.width]] as const) {
    context.strokeStyle = color
    context.lineWidth = wide
    context.beginPath()
    context.moveTo(-LINE.x, LINE.y)
    context.lineTo(LINE.x, -LINE.y)
    context.stroke()
  }

  context.fillStyle = paper
  for (const [x, y, radius] of BARE) {
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}
