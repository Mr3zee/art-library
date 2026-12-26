import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { GRAIN_TILE } from './SolidBuilder.ts'

/** A place on a form. `tint` is the brightness of the material there. */
export interface Spot {
  x: number
  y: number
  z: number
  tint: number
}

/** A surface with a net of points. It is as smooth as its net is fine. */
export interface Patch {
  columns: number
  rows: number
  at: (column: number, row: number, spot: Spot) => void
  /** About where the surface looks. */
  out: readonly [number, number, number]
  /** Each two rows are one strip with its own brightness, as the edges of pages that lie on each other. */
  isStepped?: boolean
}

/**
 * A thing that bends. `update` asks each patch for its points again, so a sheet keeps its length, and its texture doesn't stretch. It has the
 * attributes of `SolidBuilder`.
 */
export class LiveForm {
  readonly geometry = new BufferGeometry()
  private readonly patches: readonly Patch[]
  private readonly flips: boolean[] = []
  /** The brightness without `dim`. */
  private bright: Float32Array | null = null

  /** @param fineness how much smaller the pattern of the material is */
  constructor(patches: readonly Patch[], fineness = 1) {
    this.patches = patches
    const count = patches.reduce((sum, { columns, rows }) => sum + columns * rows, 0)
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 1]] as const) this.geometry.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size))
    this.move()
    this.cover(fineness)
    this.join()
    this.update()
  }

  update() {
    this.move()
    this.turn()
    this.geometry.computeBoundingBox()
    this.geometry.computeBoundingSphere()
  }

  /** A shadow goes over the form. @param light the part of the light that comes to a place, or `null` for all of it */
  dim(light: ((x: number) => number) | null) {
    if (!light && !this.bright) return
    const [position, tint] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('tint')]
    this.bright ??= Float32Array.from(tint.array)
    for (const [index, full] of this.bright.entries()) tint.setX(index, full * (light?.(position.getX(index)) ?? 1))
    tint.needsUpdate = true
    if (!light) this.bright = null
  }

  private *each(): Generator<{ patch: Patch; start: number; index: number }> {
    let start = 0
    for (const [index, patch] of this.patches.entries()) {
      yield { patch, start, index }
      start += patch.columns * patch.rows
    }
  }

  private move() {
    const [position, tint] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('tint')]
    const spot: Spot = { x: 0, y: 0, z: 0, tint: 1 }
    for (const { patch, start } of this.each()) {
      for (let row = 0; row < patch.rows; row++) {
        for (let column = 0; column < patch.columns; column++) {
          spot.tint = 1
          patch.at(column, row, spot)
          const at = start + row * patch.columns + column
          position.setXYZ(at, spot.x, spot.y, spot.z)
          tint.setX(at, spot.tint)
        }
      }
    }
    position.needsUpdate = tint.needsUpdate = true
    this.bright = null
  }

  /** The texture goes along the surface, so it has the same size on each part. A side of a patch can be a single point, so its longest line counts. */
  private cover(fineness: number) {
    const [position, uv] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('uv')]
    const [here, before] = [new Vector3(), new Vector3()]
    const lengths = (count: number, step: number, start: number) => {
      let sum = 0
      return Array.from({ length: count }, (_, index) => {
        here.fromBufferAttribute(position, start + index * step)
        if (index > 0) sum += here.distanceTo(before)
        before.copy(here)
        return sum
      })
    }
    const longest = (lines: number[][]) => lines.reduce((best, line) => ((line.at(-1) ?? 0) > (best.at(-1) ?? 0) ? line : best))
    for (const { patch, start, index } of this.each()) {
      const { columns, rows } = patch
      const across = longest([0, rows - 1].map((row) => lengths(columns, 1, start + row * columns)))
      const along = longest([0, columns >> 1, columns - 1].map((column) => lengths(rows, columns, start + column)))
      for (let at = 0; at < patch.columns * patch.rows; at++) {
        const [x, y] = [across[at % patch.columns] ?? 0, along[Math.floor(at / patch.columns)] ?? 0]
        uv.setXY(start + at, ((x + index * 17.3) / GRAIN_TILE.length) * fineness, ((y + index * 7.9) / GRAIN_TILE.width) * fineness)
      }
    }
  }

  private join() {
    const indices: number[] = []
    const position = this.geometry.getAttribute('position')
    const [a, b, c, d] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    for (const { patch, start } of this.each()) {
      const { columns, rows, out, isStepped } = patch
      const sum = new Vector3()
      const quads: [number, number, number, number][] = []
      for (let row = 0; row < rows - 1; row += isStepped ? 2 : 1) {
        for (let column = 0; column < columns - 1; column++) {
          const first = start + row * columns + column
          const quad: [number, number, number, number] = [first, first + 1, first + columns, first + columns + 1]
          quads.push(quad)
          for (const [corner, point] of [a, b, c, d].entries()) point.fromBufferAttribute(position, quad[corner as 0])
          sum.add(d.sub(a).cross(c.sub(b)))
        }
      }
      const isFlipped = sum.dot(new Vector3(...out)) < 0
      this.flips.push(isFlipped)
      for (const [lowLeft, lowRight, upLeft, upRight] of quads) indices.push(...(isFlipped ? [lowLeft, upLeft, lowRight, lowRight, upLeft, upRight] : [lowLeft, lowRight, upLeft, lowRight, upRight, upLeft]))
    }
    this.geometry.setIndex(indices)
  }

  /** The normals come from the neighbors of each point. */
  private turn() {
    const [position, normal] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('normal')]
    const [across, along, from] = [new Vector3(), new Vector3(), new Vector3()]
    for (const { patch, start, index } of this.each()) {
      const { columns, rows, isStepped } = patch
      const sign = this.flips[index] ? -1 : 1
      for (let row = 0; row < rows; row++) {
        // Two points at the same place have no direction, so the strip gives it.
        const [low, high] = isStepped ? [row - (row % 2), row - (row % 2) + 1] : [Math.max(0, row - 1), Math.min(rows - 1, row + 1)]
        for (let column = 0; column < columns; column++) {
          const at = (x: number, y: number) => start + y * columns + x
          across.fromBufferAttribute(position, at(Math.min(columns - 1, column + 1), row)).sub(from.fromBufferAttribute(position, at(Math.max(0, column - 1), row)))
          along.fromBufferAttribute(position, at(column, high)).sub(from.fromBufferAttribute(position, at(column, low)))
          across.cross(along).multiplyScalar(sign)
          if (across.lengthSq() < 1e-12) across.set(...patch.out)
          across.normalize()
          normal.setXYZ(at(column, row), across.x, across.y, across.z)
        }
      }
    }
    normal.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
  }
}
