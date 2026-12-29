import { BufferAttribute, BufferGeometry, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { nearTurned } from '../../objects/nearTurned.ts'
import { addGrain, createPaper } from '../../objects/paperSheet.ts'
import { addFrame, addScrew, at, facing } from '../../objects/parts.ts'
import { tube } from '../../objects/shapes.ts'
import { crownNormal, SolidBuilder } from '../../objects/SolidBuilder.ts'
import { BOX, CRANK, FACE, LAMPS, LEVER, PAPERS, placeOfLamp, SLOT, SLOTS, WHEEL, WINDOW } from './boxPlan.ts'

type Rect = readonly [left: number, low: number, right: number, high: number]

const HALF = BOX.width / 2
const BAR = 10
/** The wood behind the holes of the face. No light comes there. */
const INSIDE = 0.16
const LAMP_COUNT = 10
/** The plate has a point at least each so many millimeters, so the light flows over it. */
const NET = 12

const windowOf = (index: number): Rect => {
  const { x, y } = placeOfLamp(index)
  return [x - WINDOW.width / 2, y - WINDOW.top - WINDOW.height, x + WINDOW.width / 2, y - WINDOW.top]
}
const slotOfLever: Rect = [LEVER.x - LEVER.slot.width / 2, LEVER.slot.low, LEVER.x + LEVER.slot.width / 2, LEVER.slot.high]
const paperSlots = PAPERS.map((name): Rect => {
  const { x, width } = SLOTS[name]
  return [x - width / 2, SLOT.y - SLOT.height / 2, x + width / 2, SLOT.y + SLOT.height / 2]
})
/** The openings of the brass face. */
export const HOLES: readonly Rect[] = [slotOfLever, ...Array.from({ length: LAMP_COUNT }, (_, index) => windowOf(index)), ...paperSlots]

/** The base with a panel, the body with the bars around the face, and the boards inside of it. */
export function buildBoxWood(): BufferGeometry {
  const wood = new SolidBuilder()
  const { foot, height, depth } = BOX
  wood.block({ x: 1 - HALF, y: 0, z: -depth, width: BOX.width - 2, height: foot - 8, depth: depth - 2, bevel: 1, grain: 'x', seed: 1001 })
  for (const [y, tall, seed] of [[0, 15, 1002], [foot - 18, 11, 1003]] as const) wood.block({ x: 0.6 - HALF, y, z: -3, width: BOX.width - 1.2, height: tall, depth: 4, bevel: 1.2, grain: 'x', seed })
  for (const [x, seed] of [[0.6 - HALF, 1004], [HALF - 16.6, 1005]] as const) wood.block({ x, y: 14.6, z: -3, width: 16, height: foot - 32.2, depth: 3.8, bevel: 1.2, grain: 'y', seed })
  // The molding between the base and the body.
  wood.block({ x: -HALF - 3, y: foot - 9, z: -depth - 1, width: BOX.width + 6, height: 8.6, depth: depth + 8, bevel: 2.4, grain: 'x', seed: 1006 })
  const low = foot - 0.8
  for (const [x, seed] of [[-HALF, 1007], [HALF - BAR, 1008]] as const) wood.block({ x, y: low, z: -depth, width: BAR, height: height - low - 6, depth: depth + 4, bevel: 1.3, grain: 'y', seed })
  for (const [y, tall, seed] of [[low, FACE.low - low, 1009], [FACE.high, height - 6 - FACE.high, 1010]] as const) wood.block({ x: BAR - HALF - 0.4, y, z: -depth, width: BOX.width - 2 * BAR + 0.8, height: tall, depth: depth + 3.4, bevel: 1.1, grain: 'x', seed })
  wood.block({ x: -HALF - 3, y: height - 7, z: -depth - 1, width: BOX.width + 6, height: 7, depth: depth + 8, bevel: 2.2, grain: 'x', seed: 1011 })
  wood.block({ x: BAR - HALF - 1, y: low, z: -depth, width: BOX.width - 2 * BAR + 2, height: height - low - 6, depth: 5, bevel: 0.6, grain: 'x', seed: 1012, tint: INSIDE })
  // Behind the windows of the flaps. The lever needs the space at the left of it.
  const [ends, top] = [paperSlots.flatMap(([from, , to]) => [from, to]), SLOT.y + SLOT.height / 2 + 2]
  wood.block({ x: LAMPS.first - 16, y: top, z: -17, width: LAMPS.step * (LAMPS.columns - 1) + 32, height: FACE.high - top + 1, depth: 3, bevel: 0.4, grain: 'x', seed: 1013, tint: INSIDE })
  // One board behind all paper slots, so no slot shows a joint.
  wood.block({ x: Math.min(...ends) - 4, y: FACE.low - 1, z: -17, width: Math.max(...ends) - Math.min(...ends) + 8, height: top - FACE.low + 1, depth: 3, bevel: 0.4, grain: 'x', seed: 1014, tint: INSIDE })
  return wood.build()
}

/** The ring around a lens, from the plate to the glass. */
const BEZEL = [[LAMPS.bezel, 0], [LAMPS.bezel, 0.9], [LAMPS.bezel - 0.5, 1.7], [LAMPS.bezel - 1.2, 2.3], [LAMPS.lens + 0.5, 2.4], [LAMPS.lens, 1.9], [LAMPS.lens - 0.1, 0]] as const
const DISC = [[CRANK.disc, 0], [CRANK.disc, 1], [CRANK.disc - 0.8, 1.8], [CRANK.disc - 2.4, 2], [CRANK.disc - 3, 1.5], [6, 1.5], [5.4, 2.2], [5, 5], [4.2, 5.6], [0, 5.6]] as const
const BEARING = [[4, 0], [4, 0.8], [2.6, 1.6], [2.2, 5.4], [0, 5.4]] as const

/** All brass that never moves: the rings of the lamps, the frames of the openings, the disc of the crank, and the screws. */
export function buildBoxBrass(): BufferGeometry {
  const brass = new SolidBuilder()
  const frame = ([left, low, right, high]: Rect, rim: number) => { addFrame(brass, left - rim, low - rim, -0.2, right - left + 2 * rim, high - low + 2 * rim, rim) }
  for (let index = 0; index < LAMP_COUNT; index++) {
    const { x, y } = placeOfLamp(index)
    brass.add(nearTurned(BEZEL, 2), facing(x, y, 0))
    frame(windowOf(index), 1)
  }
  frame(slotOfLever, 1.8)
  for (const slot of paperSlots) frame(slot, 1.4)
  brass.add(nearTurned(DISC, 1.5), facing(CRANK.x, CRANK.y, 0))
  brass.add(nearTurned(BEARING, 2), facing(WHEEL.x, WHEEL.y, 0))
  for (const [index, [x, y]] of ([[FACE.left + 4.5, FACE.low + 4.5], [FACE.right - 4.5, FACE.low + 4.5], [FACE.left + 4.5, FACE.high - 4.5], [FACE.right - 4.5, FACE.high - 4.5]] as const).entries()) addScrew(brass, x, y, 0, 2.5, 0.5 + index * 1.1)
  // The two eyes of the guard.
  for (const y of [LEVER.y - LEG - 2.5, LEVER.y + LEG - 2.5]) brass.block({ x: GUARD.hinge - 2.4, y, z: -0.1, width: 4.8, height: 5, depth: 4.6, bevel: 0.8, grain: 'y', seed: 1 })
  return brass.build()
}

/** The brass plate with its openings. Its picture has the engraved words. The openings are free cells of a net, so the light flows over the plate as over one piece. */
export function buildFace(): BufferGeometry {
  const { left, right, low, high } = FACE
  const [width, height] = [right - left, high - low]
  const lines = (from: number, to: number, edges: readonly number[]) => {
    const sorted = [...new Set([from, ...edges, to])].sort((a, b) => a - b)
    return sorted.flatMap((start, index) => {
      const end = sorted[index + 1]
      if (end === undefined) return [start]
      const parts = Math.ceil((end - start) / NET)
      return Array.from({ length: parts }, (_, part) => start + ((end - start) * part) / parts)
    })
  }
  const xs = lines(left, right, HOLES.flatMap(([a, , b]) => [a, b]))
  const ys = lines(low, high, HOLES.flatMap(([, a, , b]) => [a, b]))
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  for (const y of ys) {
    for (const x of xs) {
      const [across, up] = [(x - left) / width, (y - low) / height]
      positions.push(x, y, 0)
      uvs.push(across, up)
      normals.push(...crownNormal(across - 0.5, up - 0.5, 0.05).toArray())
    }
  }
  const isOpen = (x: number, y: number) => HOLES.some(([a, b, c, d]) => x > a && x < c && y > b && y < d)
  for (let row = 0; row + 1 < ys.length; row++) {
    for (let column = 0; column + 1 < xs.length; column++) {
      if (isOpen(((xs[column] ?? 0) + (xs[column + 1] ?? 0)) / 2, ((ys[row] ?? 0) + (ys[row + 1] ?? 0)) / 2)) continue
      const first = row * xs.length + column
      indices.push(first, first + 1, first + xs.length + 1, first, first + xs.length + 1, first + xs.length)
    }
  }
  const count = positions.length / 3
  const geometry = new BufferGeometry()
  const parts = [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', Array.from({ length: count }, () => 1), 1], ['pictureRect', Array.from({ length: count }, () => [0, 0, 1, 1]).flat(), 4]] as const
  for (const [name, values, size] of parts) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  return addGrain(geometry.setIndex(indices))
}

/** The guard in front of the lever: a frame of thick wire with two bars, as the cage of a lamp. Its hinge is at its left side. */
const GUARD = { hinge: LEVER.x - 10.5, width: 21, low: 111, high: 189, out: 38, wire: 1.15 } as const
/** The legs of the guard are so far above and below its middle. */
const LEG = 14.4

/** The parts of the box that move. Each one has the point that it turns around as its origin. */
export const MOVING = ['lever', 'guard', 'crank', 'wheel', 'pin'] as const
export type MovingPart = (typeof MOVING)[number]

/** The lever, along Z from its axis. */
function buildLever(): BufferGeometry {
  const brass = new SolidBuilder()
  const { long } = LEVER
  const way = facing(0, 0, 0)
  brass.add(nearTurned([[2.5, 0], [2.4, long - 12], [3.1, long - 11.4], [3.3, long - 10], [2.6, long - 9], [2.4, long - 8], [4.6, long - 6], [6.3, long - 2.6], [6.6, long + 0.6], [5.9, long + 3.6], [4, long + 5.6], [0, long + 6.4]], 2), way)
  return brass.build()
}

function buildGuard(): BufferGeometry {
  const { width, low, high, out, wire } = GUARD
  const brass = new SolidBuilder()
  const [middle, half] = [width / 2, (high - low) / 2]
  // Two legs on each side carry a round frame with a bar in front of the lever. They are between the words of the positions.
  for (const y of [-LEG, LEG]) {
    for (const x of [0, width]) brass.add(tube([[x, y, 1.4], [x, y, out * 0.5], [x, y, out]], wire, 4, 12), at(0, 0, 0))
  }
  const round = middle
  const frame = Array.from({ length: 33 }, (_, step) => {
    const angle = (step / 32) * 2 * Math.PI
    return [middle + Math.sin(angle) * round, Math.cos(angle) * round + Math.sign(Math.cos(angle)) * (half - round), out] as const
  })
  brass.add(tube(frame, wire, 3, 12), at(0, 0, 0))
  brass.add(tube([[middle, -half, out], [middle, 0, out + 0.6], [middle, half, out]], wire * 0.85, 8, 12), at(0, 0, 0))
  brass.add(nearTurned([[0, 0], [1.7, 0.4], [1.7, 2 * LEG + 9.6], [0, 2 * LEG + 10]], 2), at(0, -LEG - 5, 2.4))
  return brass.build()
}

function buildCrank(): BufferGeometry {
  const brass = new SolidBuilder()
  const { arm } = CRANK
  const shape = tube([[0, 0, 0], [arm * 0.5, 0, 0.8], [arm, 0, 0]], 1.9, 6, 14)
  brass.add(shape, at(0, 0, 6.6))
  brass.add(nearTurned([[3.6, 0], [3.6, 2.4], [2.8, 3.4], [0, 3.6]], 3), facing(0, 0, 5))
  // The handle.
  brass.add(nearTurned([[2.8, 0], [2.8, 1.4], [1.9, 2], [1.9, 3.4], [3.3, 5], [4, 9], [4.1, 13], [3.2, 16.4], [1.6, 17.6], [0, 17.8]], 3), facing(arm, 0, 5.4))
  return brass.build()
}

function buildWheel(): BufferGeometry {
  const brass = new SolidBuilder()
  const { radius } = WHEEL
  brass.add(nearTurned([[radius - 2.6, 1.6], [radius - 2.6, 0.2], [radius - 0.5, 0], [radius, 0.5], [radius, 1.3], [radius - 0.5, 1.8], [radius - 2.6, 1.6]], 3), facing(0, 0, 0))
  for (let index = 0; index < 5; index++) {
    const turn = new Matrix4().makeRotationZ((index * 2 * Math.PI) / 5)
    brass.add(tube([[2, 0, 0.9], [radius * 0.5, 0.7, 0.9], [radius - 2.2, 0, 0.9]], 0.75, 5, 10), turn)
  }
  brass.add(nearTurned([[3, 0], [3, 1.6], [2.2, 2.4], [0, 2.6]], 3), facing(0, 0, 0))
  return brass.build()
}

/** The pin that locks the guard: a rod through its middle bar, with a ring for the tag. */
const PIN = { x: GUARD.hinge + GUARD.width / 2, y: 172, z: GUARD.out + 1.6, ring: 5 } as const
/** The hole of the tag is at the lower point of the ring. */
const EYE = { y: 2 - 2 * PIN.ring, down: 3.6, radius: 1.7 } as const
/** The tag on the ring of the pin. */
export const TAG = { width: 34, height: 22, head: 7.6, cut: 4.6 } as const

function buildPin(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(nearTurned([[0, 0], [1, 0.6], [1.1, 15], [1.9, 15.4], [1.9, 16.6], [0, 17.2]], 3), at(0, 0, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2)).multiply(at(0, -14.4, 0)))
  const { ring } = PIN
  // The ring goes through the hole, so its lower half is in front of the tag at one side only.
  const around = Array.from({ length: 25 }, (_, step) => {
    const angle = (step / 24) * 2 * Math.PI
    return [Math.sin(angle) * ring, Math.cos(angle) * ring - ring + 2, 1.7 + 0.8 * Math.sin(angle)] as const
  })
  brass.add(tube(around, 0.6, 3, 10), at(0, 0, 0))
  // The eyelet, and the dark hole in it.
  brass.add(nearTurned([[EYE.radius + 0.9, 0], [EYE.radius + 0.8, 0.4], [EYE.radius + 0.1, 0.5], [EYE.radius, 0.1]], 4), facing(0, EYE.y, 1.3))
  brass.add(nearTurned([[EYE.radius, 0], [0, 0.05]], 4), facing(0, EYE.y, 1.32), 0.05)
  return brass.build()
}

/** The tag with its two upper corners cut off, as on a suitcase. @param rect its words in the picture of the papers */
export function buildTag(rect: readonly [number, number, number, number]): BufferGeometry {
  const tag = createPaper(TAG.width, TAG.height, rect, { thickness: 0.5, corner: 0.9 })
  cutOff(tag, TAG.width, (x, y) => Math.abs(x) - TAG.width / 2 + TAG.cut + y)
  return tag.applyMatrix4(at(0, EYE.y + EYE.down, 1.25))
}

/** The moving parts, in the order of `MOVING`. */
export const buildMoving = (): BufferGeometry[] => [buildLever(), buildGuard(), buildCrank(), buildWheel(), buildPin()]

const [GONE, WHOLE] = [new Vector3(0, 0, 0), new Vector3(1, 1, 1)]
/** How far the guard opens to the left. */
const OPEN = 1.9

/** The place of a moving part. @param at the lever from 0 to 2, the guard from 0 to 1 when it is open, the pin from 0 to 1 when it is there, or the turn of the crank or of the wheel in radians */
export function poseOf(part: MovingPart, value: number): Matrix4 {
  switch (part) {
    case 'lever': return at(LEVER.x, LEVER.y, LEVER.axis).multiply(new Matrix4().makeRotationX(-(value - 1) * LEVER.step))
    case 'guard': return at(GUARD.hinge, (GUARD.low + GUARD.high) / 2, 0).multiply(new Matrix4().makeRotationY(-value * OPEN))
    // Without a lock, the pin and the tag aren't there. They come with a turn, so their thin side is the first one that the reader sees.
    case 'pin': return at(PIN.x, PIN.y, PIN.z).multiply(new Matrix4().makeRotationY((1 - value) * (Math.PI / 2))).scale(value === 0 ? GONE : WHOLE)
    case 'crank': return at(CRANK.x, CRANK.y, 0).multiply(new Matrix4().makeRotationZ(-value))
    case 'wheel': return at(WHEEL.x, WHEEL.y, 5.6).multiply(new Matrix4().makeRotationZ(-value))
  }
}

/** The glass of a lamp: a round lens that stands out of its ring. Its picture is a square around it. */
export function buildLens(): BufferGeometry {
  const { lens } = LAMPS
  const [rings, around] = [5, 28]
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const [high, foot] = [3.2, 0.6]
  for (let ring = 0; ring <= rings; ring++) {
    const reach = ring / rings
    for (let step = 0; step <= around; step++) {
      const angle = (step / around) * 2 * Math.PI
      const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach]
      positions.push(x * lens, y * lens, foot + high * Math.sqrt(1 - reach * reach * 0.96))
      const slope = 0.62 * reach
      normals.push(x * slope, y * slope, Math.sqrt(1 - slope * slope * reach * reach))
      uvs.push(0.5 + x * 0.48, 0.5 + y * 0.48)
      if (ring === rings || step === around) continue
      const first = ring * (around + 1) + step
      indices.push(first, first + around + 1, first + around + 2, first, first + around + 2, first + 1)
    }
  }
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  const { count } = geometry.getAttribute('position')
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(count).fill(1), 1))
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(count * 4), 4))
  return geometry.setIndex(indices)
}

/** The forms of a flap: the second sign beside the color of the lens. */
export const FLAPS = ['ROUND', 'CORNER', 'SQUARE', 'PAPER'] as const
export type FlapForm = (typeof FLAPS)[number]
export const FLAP = { width: WINDOW.width - 1.2, height: WINDOW.height - 1 } as const
const ROUND: Readonly<Record<FlapForm, number>> = { ROUND: FLAP.height / 2, CORNER: 0.5, SQUARE: 0.5, PAPER: 1.4 }

/** A flap that hangs from its upper edge, the origin. @param rect its words in the picture of the papers */
export function buildFlap(form: FlapForm, rect: readonly [number, number, number, number]): BufferGeometry {
  const paper = createPaper(FLAP.width, FLAP.height, rect, { thickness: 0.6, corner: ROUND[form] })
  if (form === 'CORNER') cutOff(paper, FLAP.width, (x, y) => x - FLAP.width / 2 + FLAP.height / 2 - (y + FLAP.height))
  return paper
}

/** Cuts off corners: each point beyond the cut goes back to it, to the middle of the paper. @param beyond how far a point is beyond the cut */
function cutOff(paper: BufferGeometry, width: number, beyond: (x: number, y: number) => number) {
  const [position, uv] = [paper.getAttribute('position'), paper.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index)
    const back = Math.sign(x) * Math.max(0, beyond(x, position.getY(index)))
    position.setX(index, x - back)
    uv.setX(index, uv.getX(index) - back / width)
  }
}

/** The place of a flap. @param drop from 0, where it lies below the upper edge of its window, to 1, where it hangs in the window */
export function poseOfFlap(index: number, drop: number): Matrix4 {
  const [left, , right, high] = windowOf(index)
  return at((left + right) / 2, high - 0.7, -1.6).multiply(new Matrix4().makeRotationX(((1 - drop) * Math.PI) / 2))
}

/** The soft shadow of the box on the desk top. */
export function buildBoxShade(): BufferGeometry {
  return new PlaneGeometry(BOX.width + 40, BOX.depth + 36).rotateX(-Math.PI / 2).translate(0, 0.3, -BOX.depth / 2 + 4)
}

