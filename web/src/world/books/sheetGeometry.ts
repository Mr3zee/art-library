import { BufferAttribute, BufferGeometry } from 'three'
import { buildSheet, PAPER_MM } from '../objects/paperSheet.ts'
import type { Sheet } from './spread.ts'

const TILE = { width: 1300, height: 325 }

/**
 * A sheet of paper of the open book. Each point knows its place on the pages (`spread`), where the ink is.
 *
 * @param fold the side at the fold. The paper bends down there. Only its light bends, because the pages are below it.
 */
export function createSheet({ left, top, width, height }: Sheet, fold: 'left' | 'right' | 'none'): BufferGeometry {
  // A loose card or slip has cut edges of its own. The other sheets are pages in their book.
  if (fold === 'none') return buildSheet({ width, height, thickness: PAPER_MM.slip, corner: 1.1, ink: { left, top } })
  const columns = [0, 0.012, 0.03, 0.06, 0.1, 0.16, 0.26, 0.5, 1]
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const tints: number[] = []
  const spread: number[] = []
  const indices: number[] = []
  for (const column of fold === 'right' ? columns.map((share) => 1 - share).reverse() : columns) {
    const toFold = fold === 'right' ? 1 - column : column
    const bend = Math.exp(-toFold * 17)
    const tilt = bend * 0.75 * (fold === 'right' ? 1 : -1)
    for (const row of [0, 1]) {
      positions.push(column * width, row * height, 0)
      normals.push(tilt, 0, Math.sqrt(1 - tilt * tilt))
      uvs.push((left + column * width) / TILE.width, (row * height) / TILE.height)
      tints.push(1 - 0.6 * bend - 0.04 * toFold)
      spread.push(left + column * width, top + (1 - row) * height)
    }
  }
  for (let index = 0; index + 1 < columns.length; index++) {
    const at = index * 2
    indices.push(at, at + 2, at + 3, at, at + 3, at + 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(tints), 1))
  geometry.setAttribute('spread', new BufferAttribute(new Float32Array(spread), 2))
  geometry.setIndex(indices)
  return geometry
}
