import { BufferAttribute, BufferGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from 'three'
import { Coil, loft } from './forms.ts'

/** The half of the receiver, as a line in its middle. It rises from an ear piece, turns over a round shoulder, and goes on in a flat arch. The unit is a millimeter. */
const LINE = { cap: 45, shoulder: 20, turn: (75 * Math.PI) / 180 } as const
/** The radius of the arch between the two shoulders. */
const ARCH = (LINE.cap - LINE.shoulder + LINE.shoulder * Math.cos(LINE.turn)) / Math.cos(LINE.turn)
/** The radius of the receiver at an ear piece and at its handle, and its size to the reader at the ear piece, as a part of its width. */
const THICK = { cap: 16.1, handle: 8.2, flat: 0.72 } as const
/** The gap above the lid of an ear piece: the body gets to its full width on this way. */
const LIP = { height: 0.9, inset: 0.8 } as const
/** The handle lies on two chrome buttons, one at each side of the middle. `y` is the height of the buttons above the top of the cabinet, and `z` is from the front of the phone. */
export const CRADLE = { x: 20, y: 78, z: -44 } as const
const DEEP = { cap: CRADLE.z - 3, handle: CRADLE.z } as const
const slope = Math.asin(CRADLE.x / ARCH)
/** The lower end of the line of the receiver. */
const LOW = CRADLE.y + THICK.handle - LINE.shoulder * Math.sin(LINE.turn) - ARCH * (Math.cos(slope) - Math.sin(LINE.turn))
/** The middle of the lid of the left ear piece, where the cord begins. */
export const EAR = { x: LINE.cap, y: LOW - 3.9, z: DEEP.cap, flat: THICK.flat } as const

const smooth = (share: number) => share * share * (3 - 2 * share)

/** The middle of the receiver at a place from 0 at the left ear piece to 1 in the middle of the arch, and its half width and half depth there. */
function sectionAt(place: number) {
  const onShoulder = Math.min(1, place * 1.5)
  const angle = onShoulder * LINE.turn
  const wide = THICK.handle + (THICK.cap - THICK.handle) * (0.5 + Math.cos(onShoulder * Math.PI) / 2)
  const lip = Math.min(1, (LINE.shoulder * Math.sin(angle)) / LIP.height)
  const half = wide - LIP.inset * (1 - Math.sqrt(lip * (2 - lip)))
  const [flat, z] = [THICK.flat + (1 - THICK.flat) * smooth(onShoulder), DEEP.cap + (DEEP.handle - DEEP.cap) * smooth(onShoulder)]
  if (place <= 2 / 3) return { x: -LINE.cap + LINE.shoulder * (1 - Math.cos(angle)), y: LOW + LINE.shoulder * Math.sin(angle), turn: Math.PI / 2 - angle, half, flat, z }
  // The arch starts with the direction of the shoulder and is level in the middle.
  const rest = (1 - (place - 2 / 3) * 3) * (Math.PI / 2 - LINE.turn)
  const end = LOW + LINE.shoulder * Math.sin(LINE.turn)
  return { x: -ARCH * Math.sin(rest), y: end + ARCH * (Math.cos(rest) - Math.sin(LINE.turn)), turn: rest, half, flat, z }
}

/** The handle and the bodies of the two ear pieces: one casting, so no edge is between them. Its shadow needs fewer steps. */
export function receiverBody({ steps: count, around: columns } = { steps: 34, around: 34 }): BufferGeometry {
  const steps = [0, 0.004, 0.012, 0.026, ...Array.from({ length: count }, (_, step) => 0.05 + (step / count) * 0.95)]
  const places = [...steps, 1, ...steps.toReversed().map((place) => 2 - place)]
  return loft(places, columns, (place, around) => {
    const isRight = place > 1
    const { x, y, turn, half, flat, z } = sectionAt(isRight ? 2 - place : place)
    const angle = around * Math.PI * 2
    const across = Math.cos(angle) * half
    const left = x - Math.sin(turn) * across
    return [isRight ? -left : left, y + Math.cos(turn) * across, z + Math.sin(angle) * half * flat]
  })
}

/** The cord hangs from the plug of the receiver, lies on the top of the cabinet beside the phone, and ends in the left side of the case. */
export const CORD = [[-EAR.x, EAR.y - 7.4, EAR.z], [-EAR.x - 1, EAR.y - 15, EAR.z + 1], [-53, 35, -43], [-59.6, 19, -38], [-66, 7.6, -35], [-74, 4.2, -42], [-75, 4.2, -55], [-68, 5, -63], [-57.4, 7, -62]] as const

/**
 * The case at some heights: its half width, its front, and its back. It leans back for the dial, and it is narrow at the top, so an ear piece hangs at each side of it.
 */
const CASE = [[2, 54.6, -1.4, -73.4], [3.4, 56.8, 0.2, -75.4], [6, 57.2, 0, -75.8], [10, 55.8, -1.8, -75], [20, 52, -5.4, -73], [34, 45.4, -11, -70], [46, 36.4, -16.4, -67], [53, 30.2, -19.6, -65], [58, 27, -21.8, -63.6], [66, 25.6, -25, -61.6], [72, 25, -27.6, -60], [74.6, 23.4, -29.6, -58.4], [75.8, 20, -32.6, -55.6], [76, 11, -38, -50], [76, 0.1, -43.9, -44.1]] as const
const front = new CatmullRomCurve3(CASE.map(([, wide, deep]) => new Vector3(wide, deep, 0)), false, 'centripetal')
const back = new CatmullRomCurve3(CASE.map(([y, , , deep]) => new Vector3(y, deep, 0)), false, 'centripetal')
/** How round the corners of the case are. With 1, a section is an ellipse, and with 0 it is a rectangle. */
const ROUND = 0.42
const rounded = (value: number) => Math.sign(value) * Math.abs(value) ** ROUND

/** The case of the phone. Its shadow needs fewer steps. */
export function phoneCase({ steps, around: columns } = { steps: 3, around: 64 }): BufferGeometry {
  const count = Math.round((CASE.length - 1) * steps)
  return loft(Array.from({ length: count + 1 }, (_, step) => step / count), columns, (place, around) => {
    const [{ x: wide, y: near }, { x: y, y: far }] = [front.getPoint(place), back.getPoint(place)]
    const angle = around * Math.PI * 2
    return [rounded(Math.sin(angle)) * wide, y, (near + far) / 2 + (rounded(Math.cos(angle)) * (near - far)) / 2]
  })
}

/** The bell in the phone shakes the receiver: it rocks from one button of the cradle to the other one, and each time it is lower, until it lies still. */
export const ROCK = { tilt: 0.1, swings: 7, seconds: 1.1, grows: 0.24 } as const

/** @returns the angle of the receiver so long after the start of the ring. The first swings get larger, so nothing jumps. */
export function rockAfter(seconds: number): number {
  const way = seconds / ROCK.seconds
  if (way <= 0 || way >= 1) return 0
  return ROCK.tilt * smooth(Math.min(1, way / ROCK.grows)) * (1 - way) ** 1.5 * Math.sin(way * ROCK.swings * Math.PI * 2)
}

/** The part of the cord in each plug and right after it, where it has no coils. */
const STRAIGHT = 0.085
const COILS = { turns: 32, radius: 2.7, thick: 0.95, steps: 20, around: 7 } as const
/** Above this point of the cord, it hangs from the receiver and goes with it. Below it, the cord lies on the top of the cabinet and never moves. */
const HINGE = CORD[3]

/**
 * The coil of the cord in two parts, which meet at the hinge.
 *
 * @returns `lying` at its place beside the phone, `hanging` with its origin at the hinge, and the place of the hinge
 */
export function cordParts(): { hanging: BufferGeometry; lying: BufferGeometry; hinge: Vector3 } {
  const line = new CatmullRomCurve3(CORD.map(([x, high, deep]) => new Vector3(x, high, deep)), false, 'centripetal')
  line.arcLengthDivisions = 400
  const { turns, radius, thick, steps, around } = COILS
  const coil = new Coil(line, turns, radius, STRAIGHT)
  // Without so many divisions, the points of the tube are not at even distances, and the coils get corners.
  coil.arcLengthDivisions = turns * 60
  const whole = new TubeGeometry(coil, turns * steps, thick, around)
  const position = whole.getAttribute('position')
  const ring = around + 1
  const hinge = new Vector3(...HINGE)
  const highOf = (place: number) => position.getY(place * ring)
  // The first complete turn that is below the hinge ends the hanging part.
  let end = 0
  while (end < turns * steps && Array.from({ length: steps }, (_, step) => highOf(end + step)).reduce((sum, high) => sum + high, 0) / steps > hinge.y) end++
  end += steps / 2
  const hanging = ringsOf(whole, ring, 0, end).translate(-hinge.x, -hinge.y, -hinge.z)
  const lying = ringsOf(whole, ring, end, turns * steps)
  whole.dispose()
  return { hanging, lying, hinge }
}

/** The part of a tube between two of its rings. */
function ringsOf(tube: TubeGeometry, ring: number, from: number, to: number): BufferGeometry {
  const part = new BufferGeometry()
  for (const [name, { array, itemSize }] of Object.entries(tube.attributes)) part.setAttribute(name, new BufferAttribute(array.slice(from * ring * itemSize, (to + 1) * ring * itemSize), itemSize))
  // Each step from ring to ring has two triangles for each side of the tube.
  const step = (ring - 1) * 6
  return part.setIndex([...(tube.getIndex()?.array ?? [])].slice(from * step, to * step).map((point) => point - from * ring))
}

/** The place of the upper end of the cord when the receiver has this angle. */
function plugAt(angle: number): readonly [x: number, y: number] {
  const [[x, y], sin, cos] = [CORD[0], Math.sin(angle), Math.cos(angle)]
  return [x * cos - (y - CRADLE.y) * sin, CRADLE.y + liftOf(angle) + x * sin + (y - CRADLE.y) * cos]
}

/** The hanging part of the cord goes from the hinge to the plug of the receiver at each angle: first it gets longer along Y, and then it leans. */
export function cordAt(angle: number): { stretch: number; lean: number } {
  const [[x, y], [toX, toY]] = [plugAt(0), plugAt(angle)].map(([right, up]) => [right - HINGE[0], up - HINGE[1]]) as [[number, number], [number, number]]
  const stretch = Math.sqrt(toX ** 2 + toY ** 2 - x ** 2) / y
  return { stretch, lean: Math.atan2(toY, toX) - Math.atan2(y * stretch, x) }
}

/** How high the middle of the receiver is above the cradle at an angle: it always lies on one of the two buttons. */
export const liftOf = (angle: number): number => Math.abs(Math.sin(angle)) * CRADLE.x
