import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'

/** The print of a rubber stamp on the tag, in millimeters: its middle from the left upper corner of the tag, and its size. A hand is never exact, so it is turned a little. */
export const STAMP = { x: 24.2, y: 31, width: 33, height: 12.6, round: 2, turn: -0.055 } as const
/** The key in the stamp, from the middle: the ring, the shaft, and the bit. It has the form of the brass key. */
const KEY = { bow: -10.4, leaf: 2.35, end: 13.2, line: 1.9, bit: [8.4, 12.2], long: 4.4 } as const
/** The line through the middle of the shaft. It is steep, so the ring and the bit stay whole. */
const LINE = { x: 3.7, y: 4.8, width: 1.9, gap: 0.95 } as const
/** The free space around the stamp on its own canvas, in millimeters. */
const SPACE = 1
/** The ink of a rubber stamp is thin in the middle, and the pressure makes a darker line at its edge. */
const INK = { middle: 0.8, edge: 0.55, line: 0.7 }
/** The rubber doesn't take the ink evenly: the number of the pale spots, and of the ones without ink. */
const SPOTS = { pale: 420, bare: 26 }
/** The paper drinks the ink at the outline, so the outline isn't straight. One notch for each part of it, in millimeters. */
const NOTCH = 0.3

/**
 * Prints the second mark of the tag: a stamp with a key that is struck out. Only "Key refused" has it, because the other causes are something to
 * do, and this one is a key that doesn't open the lock.
 *
 * @param context one unit is one millimeter, and the origin is the left upper corner of the tag
 * @param scale the pixels for one millimeter
 */
export function printRefusedStamp(context: CanvasRenderingContext2D, scale: number) {
  const { width, height } = STAMP
  const [wide, high] = [width + 2 * SPACE, height + 2 * SPACE]
  // The stamp has holes, and the paper shows through them. So it needs a canvas of its own.
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(wide * scale), height: Math.ceil(high * scale) })
  const stamp = canvas.getContext('2d')
  if (!stamp) return
  stamp.scale(scale, scale)
  stamp.translate(wide / 2, high / 2)
  drawKey(stamp)
  wearInk(stamp)
  context.save()
  context.translate(STAMP.x, STAMP.y)
  context.rotate(STAMP.turn)
  context.drawImage(canvas, -wide / 2, -high / 2, canvas.width / scale, canvas.height / scale)
  context.restore()
}

/** The origin is the middle of the stamp. */
function drawKey(stamp: CanvasRenderingContext2D) {
  const { width, height, round } = STAMP
  stamp.fillStyle = stamp.strokeStyle = tokens['color.ink.stamp']
  stamp.beginPath()
  stamp.roundRect(-width / 2, -height / 2, width, height, round)
  stamp.globalAlpha = INK.middle
  stamp.fill()
  stamp.save()
  stamp.clip()
  stamp.globalAlpha = INK.edge
  stamp.lineWidth = 2 * INK.line
  stamp.stroke()
  stamp.restore()

  // The rubber has a hole in the form of the key, so the key has the color of the paper.
  stamp.globalAlpha = 1
  stamp.globalCompositeOperation = 'destination-out'
  stamp.lineWidth = KEY.line
  stamp.lineCap = 'butt'
  for (const [x, y] of [[-2.5, 0], [0.4, -2.4], [0.4, 2.4]] as const) {
    stamp.beginPath()
    stamp.arc(KEY.bow + x, y, KEY.leaf - KEY.line / 2 + 0.3, 0, Math.PI * 2)
    stamp.stroke()
  }
  stamp.beginPath()
  stamp.moveTo(KEY.bow + 1.2, 0)
  stamp.lineTo(KEY.end, 0)
  for (const x of KEY.bit) {
    stamp.moveTo(x, 0)
    stamp.lineTo(x, KEY.long)
  }
  stamp.stroke()

  // Ink on both sides keeps the line off the key.
  for (const [mode, line] of [['source-over', LINE.width + 2 * LINE.gap], ['destination-out', LINE.width]] as const) {
    stamp.globalCompositeOperation = mode
    stamp.lineWidth = line
    stamp.beginPath()
    stamp.moveTo(-LINE.x, LINE.y)
    stamp.lineTo(LINE.x, -LINE.y)
    stamp.stroke()
  }
}

/** Takes ink away: pale spots, spots without ink, and small notches at the outline. */
function wearInk(stamp: CanvasRenderingContext2D) {
  const { width, height } = STAMP
  stamp.globalCompositeOperation = 'destination-out'
  const spot = (x: number, y: number, radius: number, alpha: number) => {
    stamp.globalAlpha = alpha
    stamp.beginPath()
    stamp.ellipse(x, y, radius, radius * 0.7, x * 7, 0, Math.PI * 2)
    stamp.fill()
  }
  for (let index = 0; index < SPOTS.pale + SPOTS.bare; index++) {
    const [across, down, size, thin] = [hash(index, 31, 5), hash(index, 37, 5), hash(index, 41, 5), hash(index, 43, 5)]
    const isBare = index >= SPOTS.pale
    spot((across - 0.5) * width, (down - 0.5) * height, isBare ? 0.07 + 0.16 * size * size : 0.15 + 0.6 * size * size, isBare ? 0.75 : 0.05 + 0.17 * thin)
  }
  const [long, tall] = [Math.round(width / NOTCH), Math.round(height / NOTCH)]
  for (let index = 0; index < 2 * (long + tall); index++) {
    const side = index % 2 === 0 ? -1 : 1
    const place = Math.floor(index / 2)
    const [x, y] = place < long ? [(place / long - 0.5) * width, (side * height) / 2] : [(side * width) / 2, ((place - long) / tall - 0.5) * height]
    spot(x, y, 0.05 + 0.13 * hash(index, 47, 5), 0.8)
  }
}
