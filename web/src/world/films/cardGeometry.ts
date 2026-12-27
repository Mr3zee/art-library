import { BufferAttribute, BufferGeometry } from 'three'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'

/** The thickness of the card and the radius of its corners, in millimeters. */
export const CARD = { thick: 0.4, corner: 2 } as const
/** The steps of a round corner. */
const STEPS = 6
/** A place of the text far outside of the card, so its edges and its back have no words. */
const NO_TEXT = -1e4

/**
 * The card of a film or of a season: strong paper with round corners, a cut edge, and a back. Its lower left corner is the origin, and its front is at Z = 0.
 * Each point of the front knows its place in the text (`spread`), as on a sheet of the open book. The back lets the card throw a shadow.
 */
export function createCard({ width, height }: { width: number; height: number }): BufferGeometry {
  const { thick, corner } = CARD
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const tints: number[] = []
  const spread: number[] = []
  const indices: number[] = []
  const add = ([x, y, z]: readonly [number, number, number], normal: readonly [number, number, number], tint: number) => {
    positions.push(x, y, z)
    normals.push(...normal)
    uvs.push(x / GRAIN_TILE.length, y / GRAIN_TILE.width)
    tints.push(tint)
    spread.push(z === 0 && normal[2] > 0 ? x : 0, z === 0 && normal[2] > 0 ? height - y : NO_TEXT)
    return tints.length - 1
  }
  const outline = [0, 1, 2, 3].flatMap((quarter) => Array.from({ length: STEPS + 1 }, (_, step) => {
    const angle = (quarter + step / STEPS) * (Math.PI / 2)
    const [out, up] = [Math.cos(angle), Math.sin(angle)]
    const [middle, level] = [quarter === 0 || quarter === 3 ? width - corner : corner, quarter < 2 ? height - corner : corner]
    return { x: middle + out * corner, y: level + up * corner, out, up }
  }))
  for (const [z, side] of [[0, 1], [-thick, -1]] as const) {
    const middle = add([width / 2, height / 2, z], [0, 0, side], 1)
    const ring = outline.map(({ x, y }) => add([x, y, z], [0, 0, side], 1))
    ring.forEach((point, index) => {
      const next = ring[(index + 1) % ring.length] ?? point
      indices.push(...(side > 0 ? [middle, point, next] : [middle, next, point]))
    })
  }
  const edge = outline.map(({ x, y, out, up }) => [add([x, y, -0.001], [out, up, 0], 0.86), add([x, y, -thick], [out, up, 0], 0.86)] as const)
  edge.forEach(([front, back], index) => {
    const [nextFront, nextBack] = edge[(index + 1) % edge.length] ?? [front, back]
    indices.push(front, back, nextBack, front, nextBack, nextFront)
  })
  const geometry = new BufferGeometry()
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['tint', tints, 1], ['spread', spread, 2]] as const) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size))
  }
  geometry.setIndex(indices)
  return geometry
}
