import { BufferAttribute, BufferGeometry } from 'three'
import { smooth } from '../../books/pose.ts'
import { nearTurned } from '../../objects/nearTurned.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { facing } from '../../objects/parts.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { GRAIN_TILE, SolidBuilder } from '../../objects/SolidBuilder.ts'
import { CABINET, DOOR } from '../cabinet/cabinetPlan.ts'
import { BOX, CRANK, LEVER } from './boxPlan.ts'

/** The key cabinet beside the box, as the box sees it. */
const BESIDE = CABINET.x - BOX.x
/**
 * The linen cloth over the box and over the key cabinet, in millimeters. Both have the same height and the same cause for the cloth, and they stand too near
 * to each other for two cloths. It lies on their lids, and its hem hangs in front of the lower bar.
 */
export const CLOTH = { hem: 92, over: BOX.height + 1.4, left: -BOX.width / 2 - 9, right: BESIDE + CABINET.width / 2 + 12, front: 13, back: -BOX.depth - 7, corner: 8, edge: 5 } as const
/** The paper on the cloth, with the words. `y` is its upper edge. */
export const NOTICE = { width: 134, height: 40, y: 176, text: 10.5 } as const

/** What stands out of the face pushes the cloth to the reader: the guard with the knob of the lever, the crank, and the knob of the cabinet's door. `top` is the height where it starts. */
const BUMPS = [{ x: LEVER.x, half: 14, wide: 28, top: 191, out: 34 }, { x: CRANK.x, half: 12, wide: 24, top: 146, out: 13 }, { x: BESIDE - CABINET.width / 2 + 4.8, half: 6, wide: 22, top: DOOR.glass + 11, out: 9 }] as const
/** The cloth slopes from the lid to a bump on this height. */
const SLOPE = 26
/** The way from the front of the cloth to a bump, at a height. Below the bump, the cloth hangs down from it. */
export function pushOut(x: number, y: number): number {
  return Math.max(...BUMPS.map(({ x: middle, half, wide, top, out }) => out * (1 - smooth(half, half + wide, Math.abs(x - middle))) * (1 - smooth(top, top + SLOPE, y))))
}

/** The pins are of dark steel. */
const PIN_TINT = 0.22
const [ROUND, DOWN, RINGS] = [260, 22, 6]
const MIDDLE = (CLOTH.left + CLOTH.right) / 2
/** The folds count from the left end of the front, so the part over the cabinet changes none over the box. The way passes the width three times before it. */
const FIRST_FOLD = 3 * MIDDLE
/** This part of the hanging cloth is the round edge of the lid. */
const ROUNDED = 0.12

/** The outline of the lid from above, from the middle of its back to the right: a point, and the direction to the outside. */
function outlineAt(share: number): { x: number; z: number; nx: number; nz: number; way: number } {
  const { left, right, front, back, corner } = CLOTH
  const [wide, deep] = [(right - left) / 2 - corner, (front - back) / 2 - corner]
  const arc = (Math.PI / 2) * corner
  const sides = [wide, arc, 2 * deep, arc, 2 * wide, arc, 2 * deep, arc, wide]
  const way = share * sides.reduce((sum, side) => sum + side, 0)
  let [rest, index] = [way, 0]
  while (index < sides.length - 1 && rest > (sides[index] ?? 0)) rest -= sides[index++] ?? 0
  const middle = (front + back) / 2
  // The corners in the order of the way: right back, right front, left front, left back.
  const [cx, cz] = ([[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]] as const)[index] ?? [0, -1]
  if (index % 2 === 1) {
    const turn = (index - 1) / 2 * (Math.PI / 2) + (rest / arc) * (Math.PI / 2)
    const [nx, nz] = [Math.sin(turn), -Math.cos(turn)]
    return { x: MIDDLE + cx * wide + nx * corner, z: middle + cz * deep + nz * corner, nx, nz, way }
  }
  const along = index === 0 ? rest : index === 2 ? rest - deep : index === 4 ? wide - rest : index === 6 ? deep - rest : rest - wide
  return cx === 0 ? { x: MIDDLE + along, z: middle + cz * (deep + corner), nx: 0, nz: cz, way } : { x: MIDDLE + cx * (wide + corner), z: middle + along, nx: cx, nz: 0, way }
}

/** The folds of the hanging part: they start below the lid and get deeper to the hem. At the four corners, the cloth has too much width, so they are the deepest there. */
function foldAt(way: number, isCorner: number, down: number): number {
  const wave = 0.5 + 0.5 * Math.sin(way / 9.5 + 0.8 * Math.sin(way / 41)) * Math.cos(way / 67 + 0.6)
  return down * (1.1 + wave * 6 + isCorner * 7)
}

type Place = readonly [x: number, y: number, z: number]
type OnOutline = ReturnType<typeof outlineAt>

/** On the lid, the rings go to the line in its middle. @param share from 0 there to 1 at the edge */
function onLid({ x, z, nx, nz }: OnOutline, share: number): Place {
  const middle = (CLOTH.front + CLOTH.back) / 2
  const [across, along] = [MIDDLE + (x - MIDDLE - nx * CLOTH.edge) * share, middle + (z - middle - nz * CLOTH.edge) * share]
  return [across, CLOTH.over + 0.5 * Math.sin(across / 23 + 1) * Math.sin(along / 17) * share, along]
}

/** The first rows go around the edge of the lid, and the others hang down to the hem. @param down from 0 on the lid to 1 at the hem */
function hanging({ x, z, nx, nz }: OnOutline, way: number, down: number): Place {
  const { over, hem, edge } = CLOTH
  const turn = Math.min(1, down / ROUNDED) * (Math.PI / 2)
  const uneven = 2.4 * Math.sin(way / 57 + 1.1) + 1.3 * Math.sin(way / 23)
  const y = down < ROUNDED ? over - edge * (1 - Math.cos(turn)) : over - edge - ((down - ROUNDED) / (1 - ROUNDED)) * (over - edge - hem - uneven)
  const isCorner = Math.min(1, 2 * Math.abs(nx * nz))
  const aside = -edge * (1 - Math.sin(turn)) + foldAt(way, isCorner, smooth(0.1, 1, down))
  return [x + nx * aside, y, z + nz * aside + Math.max(0, nz) * pushOut(x, y)]
}

/** The cloth as it lies over the closed box and the closed cabinet: the part on the lid, the round edge, and the part that hangs. */
export function buildCloth(): BufferGeometry {
  const [positions, uvs, tints, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const { over, hem, corner } = CLOTH
  const levels = [
    ...Array.from({ length: RINGS }, (_, ring) => ({ inset: 1 - ring / RINGS, down: 0 })),
    ...Array.from({ length: DOWN + 1 }, (_, row) => ({ inset: 0, down: row / DOWN })),
  ]
  for (const level of levels) {
    for (let step = 0; step <= ROUND; step++) {
      const at = outlineAt((step % ROUND) / ROUND)
      const way = (step === ROUND ? outlineAt(0.999999).way : at.way) - FIRST_FOLD
      const [x, y, z] = level.inset > 0 ? onLid(at, 1 - level.inset) : hanging(at, way, level.down)
      positions.push(x, y, z)
      uvs.push(way / GRAIN_TILE.length, (level.inset > 0 ? level.inset * corner * 8 : -level.down * (over - hem)) / GRAIN_TILE.width)
      tints.push(1)
    }
  }
  const wide = ROUND + 1
  for (let row = 0; row + 1 < levels.length; row++) {
    for (let step = 0; step < ROUND; step++) {
      const a = row * wide + step
      indices.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide)
    }
  }
  const cloth = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['uv', uvs, 2], ['tint', tints, 1]] as const) cloth.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  cloth.setIndex(indices)
  cloth.computeVertexNormals()
  // The first and the last column are the same line of the cloth.
  const normal = cloth.getAttribute('normal')
  for (let row = 0; row < levels.length; row++) {
    const [first, last] = [row * wide, row * wide + ROUND]
    const [x, y, z] = [normal.getX(first) + normal.getX(last), normal.getY(first) + normal.getY(last), normal.getZ(first) + normal.getZ(last)]
    const long = Math.hypot(x, y, z) || 1
    for (const index of [first, last]) normal.setXYZ(index, x / long, y / long, z / long)
  }
  return cloth
}

/** The paper lies before the folds of the cloth. Its two sides come forward with the cloth over the guard and over the crank. */
const PAPER = { front: CLOTH.front + 5.6, curl: 9 } as const

/** The paper with the words, and the heads of the two pins that hold it. The upper edge of the paper is the origin. @param rect its words in the picture of the papers */
export function buildNotice(rect: readonly [number, number, number, number]): BufferGeometry {
  const { width, height } = NOTICE
  const paper = createPaper(width, height, rect, { thickness: 0.5, corner: 1.2, curl: PAPER.curl }).translate(0, 0, PAPER.front)
  const pins = new SolidBuilder()
  const aside = width / 2 - 7
  for (const x of [-aside, aside]) pins.add(nearTurned([[2.3, 0], [2.4, 0.8], [1.7, 1.8], [0, 2.3]], 3), facing(x, -5, PAPER.front + PAPER.curl * (aside / (width / 2)) ** 2 + 0.4), PIN_TINT)
  return joinGeometries([paper, pins.build()])
}
