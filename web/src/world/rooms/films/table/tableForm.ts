import { BufferAttribute, CatmullRomCurve3, CylinderGeometry, Matrix4, PlaneGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three'
import { at, facing } from '../../../objects/parts.ts'
import { SolidBuilder } from '../../../objects/SolidBuilder.ts'
import { turned } from '../../../objects/turned.ts'
import { loft, softPlate } from '../forms.ts'
import type { PartPiece } from '../../../objects/PartsMesh.ts'
import { FOOT, HANDLE, pictureSize, TABLE, type Gate } from './tablePlan.ts'

const SIDES = [-1, 1] as const
const turnZ = (angle: number) => new Matrix4().makeRotationZ(angle)
const alongX = (x: number, y: number, z: number) => at(x, y, z).multiply(turnZ(-Math.PI / 2))
const rod = (radius: number, long: number) => new CylinderGeometry(radius, radius, long, 20)
const made = (build: (to: SolidBuilder) => void): BufferGeometry => {
  const to = new SolidBuilder()
  build(to)
  return to.build()
}

/** The round of the outer edge, the round of the edge at the glass, and the parts of a corner. */
const EDGE = { outer: 3.4, inner: 2, corner: 8, steps: 5, hole: 2.4 }

/** The cream body: a frame around the glass, from one piece of enamelled metal. */
function buildFrame(): BufferGeometry {
  const { width, height, round, tray, front, glass } = TABLE
  const [halfX, halfY] = [width / 2 - tray.out, height / 2 - tray.out]
  /** The same corners at the outside and at the glass, so a ring of points goes from one to the other. */
  const corners = ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sideX, sideY], corner) => Array.from({ length: EDGE.corner + 1 }, (_, step) => {
    const angle = ((corner + step / EDGE.corner) * Math.PI) / 2
    return { sideX, sideY, outX: Math.cos(angle), outY: Math.sin(angle) }
  }))
  const outer = (inset: number) => ({ x: halfX - round, y: halfY - round, radius: round - inset })
  const inner = (inset: number) => ({ x: glass.width / 2 - EDGE.hole, y: glass.height / 2 - EDGE.hole, radius: EDGE.hole + inset })
  const arc = Array.from({ length: EDGE.steps + 1 }, (_, step) => (step / EDGE.steps) * (Math.PI / 2))
  // From the tray up the side, over the front, and down to the glass.
  const rings = [
    { ...outer(0), z: tray.deep - 1 },
    ...arc.map((angle) => ({ ...outer(EDGE.outer * (1 - Math.cos(angle))), z: front - EDGE.outer * (1 - Math.sin(angle)) })),
    { ...outer(EDGE.outer + 1), z: front },
    { ...inner(EDGE.inner + 1), z: front },
    ...arc.map((angle) => ({ ...inner(EDGE.inner * (1 - Math.sin(angle))), z: front - EDGE.inner * (1 - Math.cos(angle)) })),
    { ...inner(0), z: glass.z - 1 },
  ]
  const pointOf = (row: number, column: number) => {
    const ring = rings[Math.min(rings.length - 1, Math.max(0, row))] ?? { ...outer(0), z: 0 }
    const { sideX, sideY, outX, outY } = corners[((column % corners.length) + corners.length) % corners.length] ?? { sideX: 1, sideY: 1, outX: 1, outY: 0 }
    return [sideX * ring.x + outX * ring.radius, sideY * ring.y + outY * ring.radius, ring.z] as const
  }
  const between = (value: number, from: (index: number) => readonly [number, number, number]) => {
    const low = Math.floor(value + 1e-9)
    const [start, end, share] = [from(low), from(low + 1), Math.max(0, value - low)]
    return [start[0] + (end[0] - start[0]) * share, start[1] + (end[1] - start[1]) * share, start[2] + (end[2] - start[2]) * share] as const
  }
  return loft(rings.map((_, row) => row), corners.length, (row, around) => between(row, (whole) => between(around * corners.length, (column) => pointOf(whole, column))))
}

/** A ball from the lathe on a short neck. Its foot is at 0. */
const ball = (radius: number, neck: number) => turned([[0, 0], [neck * 1.5, 0], [neck, 1.4], [neck, 2.6], ...Array.from({ length: 9 }, (_, step) => {
  const angle = 0.42 + (step / 8) * (Math.PI - 0.42)
  return [Math.sin(angle) * radius, 2.6 + radius * (Math.cos(0.42) - Math.cos(angle))] as [number, number]
})])

const screw = () => turned([[0, 0], [2.8, 0], [2.8, 0.5], [2, 1.4], [0, 1.8]])

/** The parts of the table that move by themselves. The first part of each paint is the body, which moves only with the table. */
export const BRASS = ['body', 'upper bar', 'lower bar', 'left side', 'right side', 'upper left joint', 'upper right joint', 'lower left joint', 'lower right joint', 'stem'] as const
export const BLACK = ['body', 'left roller', 'right roller'] as const
export const ORANGE = ['handle', 'grip'] as const
export const CREAM = ['body', 'ball'] as const

const one = (geometry: BufferGeometry): PartPiece[] => [{ geometry, slot: 'all', hasShadow: true }]

/** The enamel of the body, and the ivory ball that makes the window smaller. */
export const creamParts = () => [
  one(made((to) => { to.add(buildFrame(), at(0, 0, 0)) })),
  one(made((to) => { to.add(ball(6.4, 1.8), facing(0, 0, 0)) })),
]

/** The tray, the rubber feet, the inside of the slot, and the rollers. */
export function blackParts() {
  const { width, height, round, tray, film, glass, slot } = TABLE
  const roller = () => one(made((to) => { to.add(rod(3.6, 1), at(0, 0, 0)) }))
  return [
    one(made((to) => {
      to.add(softPlate({ width, height, depth: tray.deep, round: round + 1, bevel: 1.6, corners: 8, steps: 4 }), at(-width / 2, -height / 2, 0))
      for (const side of SIDES) {
        to.add(rod(film.radius, glass.width + 8), alongX(0, side * film.y, TABLE.front + 3.4))
        to.block({ x: width / 2 - 5, y: side * FOOT.y - FOOT.wide / 2, z: FOOT.back, width: 5 + FOOT.out, height: FOOT.wide, depth: 0 - FOOT.back + 0.2, bevel: 1.2, grain: 'z', seed: 1 })
        to.block({ x: width / 2 - tray.out - 0.2, y: side * FOOT.y - FOOT.wide / 2, z: -0.4, width: FOOT.out + tray.out + 0.2, height: FOOT.wide, depth: FOOT.front + 0.4, bevel: 1.2, grain: 'z', seed: 2 })
      }
      to.block({ x: -width / 2 + tray.out - 0.35, y: -slot.half, z: slot.z - 1.3, width: 0.5, height: slot.half * 2, depth: 2.6, bevel: 0.1, grain: 'y', seed: 3, tint: 0.3 })
    })),
    roller(),
    roller(),
  ]
}

export function brassParts() {
  const { width, height, film, glass, rail, bar, slot, tray, front } = TABLE
  const { high, half } = bar
  return [
    one(made((to) => {
      for (const side of SIDES) {
        to.add(rod(rail.radius, rail.end * 2), at(side * rail.x, 0, rail.z))
        for (const end of SIDES) {
          // The ball holds the rail over the front, on a neck.
          to.add(ball(5.2, 2.6), facing(side * rail.x, end * rail.end, front))
          to.add(turned([[0, 0], [5.6, 0], [5.8, 0.6], [5.8, 4.4], [5.2, 5], [0, 5]]), alongX(end * (glass.width / 2 + 4) - 2.5, side * film.y, front + 3.4))
          to.add(screw(), facing(side * (width / 2 - 9), end * (height / 2 - 9), front - 0.1))
          to.add(turned([[0, 0], [5.4, 0], [5.4, 0.8], [4.4, 1.6], [0, 1.6]]), at(-width / 2 + 0.1, end * HANDLE.half, HANDLE.z).multiply(turnZ(Math.PI / 2)))
        }
        // The two lips of the slot.
        to.block({ x: -width / 2 + tray.out - 1, y: -slot.half - 2, z: slot.z + (side === 1 ? 1.2 : -2.6), width: 1.3, height: slot.half * 2 + 4, depth: 1.4, bevel: 0.4, grain: 'y', seed: 5 })
      }
    })),
    ...[0, 1].map((index) => one(made((to) => {
      to.block({ x: -half, y: -high / 2, z: bar.z - 2.3, width: half * 2, height: high, depth: 4.6, bevel: 1.2, grain: 'x', seed: 6 + index, crown: 0.2 })
      for (const side of SIDES) to.plate({ x: side * rail.x - 5.4, y: -6, z: bar.z - 4.2, width: 10.8, height: 12, depth: 8.4, bevel: 1.6, round: 2.4, corners: 5 })
    }))),
    ...[0, 1].map(() => one(made((to) => { to.add(rod(1.8, 1), at(0, 0, bar.z - 0.6)) }))),
    ...[0, 1, 2, 3].map(() => one(made((to) => { to.plate({ x: -2.9, y: -3, z: bar.z - 2.7, width: 5.8, height: 6, depth: 5.8, bevel: 1, round: 1.4, corners: 4 }) }))),
    one(made((to) => {
      to.plate({ x: -2.5, y: -15, z: bar.z - 1, width: 5, height: 15, depth: 3, bevel: 0.8, round: 2.4, corners: 5 })
    })),
  ]
}

/** What the hand takes: the handle, and the ball that moves the window. */
export const orangeParts = () => {
  const { half, out, radius } = HANDLE
  const line = new CatmullRomCurve3([[0, half], [-out * 0.55, half - 0.6], [-out, half - 7], [-out - 0.4, 0], [-out, -half + 7], [-out * 0.55, -half + 0.6], [0, -half]].map(([x = 0, y = 0]) => new Vector3(x, y, 0)), false, 'catmullrom', 0.5)
  return [
    one(made((to) => {
      to.add(new TubeGeometry(line, 40, radius, 14), at(0, 0, 0))
      for (const side of SIDES) to.add(turned([[0, -4.4], [4.4, -4.4], [4.8, -3.6], [4.8, 3.6], [4.4, 4.4], [0, 4.4]]), at(0, side * half, 0))
    })),
    one(made((to) => { to.add(ball(9.6, 2.6), facing(0, 0, 0)) })),
  ]
}

/** The lit glass. It shows the complete picture of its material. */
export function buildGlass(): BufferGeometry {
  const { width, height, z } = TABLE.glass
  const glass = new PlaneGeometry(width, height).translate(0, 0, z)
  const { count } = glass.getAttribute('position')
  glass.setAttribute('tint', new BufferAttribute(new Float32Array(count).fill(1), 1))
  glass.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => [0, 0, 1, 1]).flat()), 4))
  return glass
}

/** The columns of the sheet of the picture. Each edge between two of them has its own light. */
const SHEET_COLUMNS = 40
/** A picture is a sheet of film. This part of its light is there without the lamp behind it. */
const WITHOUT_LAMP = 0.42

/** The sheet of the picture: 1 wide and 1 high. It shows the complete picture of its material. */
export function buildSheet(): BufferGeometry {
  const sheet = new PlaneGeometry(1, 1, SHEET_COLUMNS, 1)
  const { count } = sheet.getAttribute('position')
  sheet.setAttribute('tint', new BufferAttribute(new Float32Array(count).fill(1), 1))
  // The first line of the picture is its upper edge.
  sheet.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => [0, 0, 1, 1]).flat()), 4))
  return sheet
}

/** Only the part over the glass has the lamp behind it. @param width of the picture @param x the middle of the picture @returns `true` when the light changed */
export function lightSheet(sheet: BufferGeometry, width: number, x: number): boolean {
  const [points, tint] = [sheet.getAttribute('position'), sheet.getAttribute('tint')]
  let hasChanged = false
  for (let index = 0; index < points.count; index++) {
    const toGlass = x + points.getX(index) * width + TABLE.glass.width / 2
    const light = WITHOUT_LAMP + (1 - WITHOUT_LAMP) * Math.min(1, Math.max(0, toGlass / 6))
    hasChanged ||= Math.abs(tint.getX(index) - light) > 0.001
    tint.setX(index, light)
  }
  if (hasChanged) tint.needsUpdate = true
  return hasChanged
}

/** The middle of a picture on its way: from the left edge of the window through the slot to the glass. @param share 1 is on the glass */
export function sheetPlace(ratio: number, edge: number, share: number): number {
  return (1 - share) * (edge - pictureSize(ratio).width / 2 - 4)
}

const at0 = () => new Matrix4()
const long = (matrix: Matrix4, length: number) => matrix.multiply(new Matrix4().makeScale(1, length, 1))

/** Where each moving part of the brass is, in the order of `BRASS`. */
export function brassPlaces({ left, right, bottom, top }: Gate): Matrix4[] {
  const { high } = TABLE.bar
  const [over, under] = [top + high / 2, bottom - high / 2]
  const [toLeft, toRight] = [left - 1.7, right + 1.7]
  const [middle, tall] = [(top + bottom) / 2, top - bottom]
  return [at0(), at(0, over, 0), at(0, under, 0), long(at(toLeft, middle, 0), tall), long(at(toRight, middle, 0), tall),
    at(toLeft, over, 0), at(toRight, over, 0), at(toLeft, under, 0), at(toRight, under, 0), at((left + right) / 2, under, 0)]
}

/** The rollers at the sides go up and down with the bars, in the order of `BLACK`. */
export const blackPlaces = ({ bottom, top }: Gate): Matrix4[] =>
  [at0(), ...SIDES.map((side) => long(at(side * TABLE.film.x, (top + bottom) / 2, TABLE.front + 3.8), top - bottom))]

/** @param fold from 0 for the handle in use to 1 for the folded one */
export const orangePlaces = ({ left, right, bottom }: Gate, fold: number): Matrix4[] =>
  [at(HANDLE.x, 0, HANDLE.z).multiply(new Matrix4().makeRotationY((-fold * Math.PI) / 2)), at((left + right) / 2, bottom - TABLE.bar.high - 10, TABLE.bar.z + 1)]

/** The ivory ball is at the upper right corner of the window. */
export const creamPlaces = ({ right, top }: Gate): Matrix4[] => [at0(), at(right + 1.7, top + TABLE.bar.high / 2, TABLE.bar.z + 2.6)]

/** The four pieces of smoked film around the window: their middle and their size. */
export function filmPlaces({ left, right, bottom, top }: Gate): Matrix4[] {
  const [x, y] = [TABLE.glass.width / 2, TABLE.glass.height / 2]
  return ([[-x, x, top, y], [-x, x, -y, bottom], [-x, left, bottom, top], [right, x, bottom, top]] as const)
    .map(([from, to, low, high]) => at((from + to) / 2, (low + high) / 2, TABLE.film.z).multiply(new Matrix4().makeScale(Math.max(to - from, 1e-3), Math.max(high - low, 1e-3), 1)))
}
