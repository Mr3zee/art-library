import { BufferAttribute, BufferGeometry } from 'three'
import type { ItemBox } from '../../src/world/books/itemKind.ts'

/** A can of the tests, in millimeters. */
export const CAN = { diameter: 184, thickness: 19 }
const RADIUS = CAN.diameter / 2

/** The angles around the can, from its back point over the front to the same point. The back is in the cabinet, so it has fewer parts. */
function anglesOf(front: number, back: number): number[] {
  const half = Array.from({ length: back / 2 }, (_, index) => -Math.PI + (index / back) * Math.PI)
  const middle = Array.from({ length: front + 1 }, (_, index) => -Math.PI / 2 + (index / front) * Math.PI)
  return [...half, ...middle, ...half.map((angle) => -angle).reverse()]
}

/** A short cylinder in the coordinates of an item. The numbers have the meaning of `caseGeometry.ts`: `part` is 0 for the rim, 1 for the lid, and 2 for the bottom. */
export function createCan(front: number, back: number): BufferGeometry {
  const angles = anglesOf(front, back)
  const [anchors, normals, parts, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  const point = (x: number, angle: number, normal: readonly [number, number, number], part: number) => {
    anchors.push(x, (1 + Math.sin(angle)) / 2, (1 - Math.cos(angle)) / 2, 0)
    normals.push(...normal)
    parts.push(part, 1, 0)
    return anchors.length / 4 - 1
  }
  const [left = [], right = []] = [0, 1].map((x) => angles.map((angle) => point(x, angle, [0, Math.sin(angle), Math.cos(angle)], 0)))
  for (let index = 0; index + 1 < angles.length; index++) {
    const [a = 0, b = 0, c = 0, d = 0] = [left[index], right[index], right[index + 1], left[index + 1]]
    indices.push(a, b, c, a, c, d)
  }
  for (const [x, side] of [[0, -1], [1, 1]] as const) {
    const corners = angles.slice(0, -1).map((angle) => point(x, angle, [side, 0, 0], x === 1 ? 1 : 2))
    // A strip from edge to edge has less thin triangles than a fan.
    let [low, high] = [0, corners.length - 1]
    for (let isLow = true; high - low > 1; isLow = !isLow) {
      const [a = 0, b = 0, c = 0] = (isLow ? [low, low + 1, high] : [low, high - 1, high]).map((index) => corners[index])
      indices.push(...(side > 0 ? [a, c, b] : [a, b, c]))
      if (isLow) low++
      else high--
    }
  }
  const geometry = new BufferGeometry()
  const count = anchors.length / 4
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 4))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(parts), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2))
  geometry.setIndex(indices)
  return geometry
}

const halfChordAt = (y: number) => Math.sqrt(Math.max(0, RADIUS ** 2 - (y - RADIUS) ** 2))
const LEVELS = [2, 6, 16, 34, 62, 122, 150, 168, 178, 182]

/** Boxes inside of the round can, one over the other. So a can in a groove doesn't touch its sides. */
export const canBoxes = (thickness: number): readonly ItemBox[] =>
  LEVELS.slice(1).map((high, index): ItemBox => {
    const low = LEVELS[index] ?? 0
    const half = Math.min(halfChordAt(low), halfChordAt(high))
    return [[0, low, -RADIUS - half], [thickness, high, -RADIUS + half]]
  })
