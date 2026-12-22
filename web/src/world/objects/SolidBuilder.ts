import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { hash } from '../../design/noise.ts'

/** The direction of the grain. */
export type Grain = 'x' | 'y' | 'z'

export interface Block {
  /** The lower left back corner. */
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
  bevel: number
  grain: Grain
  /** Two pieces with different seeds show different parts of the wood. */
  seed: number
  /** The brightness of the piece, around 1. */
  tint?: number
}

/** The tile of the wood texture in millimeters. The other materials scale the coordinates. */
export const GRAIN_TILE = { length: 1300, width: 325 }

const FACES = [
  { normal: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  { normal: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  { normal: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  { normal: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
  { normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  { normal: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
] as const
type Axis = readonly [number, number, number]

/**
 * Collects many pieces of one material in one geometry, so a bookcase is one draw call. Each block has beveled
 * edges with smooth normals, which catch the light like worked wood.
 */
export class SolidBuilder {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly uvs: number[] = []
  private readonly tints: number[] = []
  private readonly indices: number[] = []

  block(block: Block) {
    const { x, y, z, width, height, depth, grain, seed } = block
    const bevel = Math.min(block.bevel, width / 2.5, height / 2.5, depth / 2.5)
    const size: Axis = [width, height, depth]
    const start = this.positions.length / 3
    const tint = (block.tint ?? 1) * (0.93 + hash(seed, 1, 5) * 0.14)
    const offset = [hash(seed, 2, 5), hash(seed, 3, 5)] as const
    const along = 'xyz'.indexOf(grain)
    for (const { normal, right, up } of FACES) {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const local = [0, 1, 2].map((axis) => {
          const half = (size[axis] ?? 0) / 2
          return (normal[axis] ?? 0) * half + ((right[axis] ?? 0) * a + (up[axis] ?? 0) * b) * (half - bevel)
        })
        this.positions.push(x + width / 2 + (local[0] ?? 0), y + height / 2 + (local[1] ?? 0), z + depth / 2 + (local[2] ?? 0))
        this.normals.push(...normal)
        // The end grain has no axis along the grain, so it takes the two others.
        const across = [0, 1, 2].filter((axis) => axis !== along && normal[axis] === 0)
        const isEnd = normal[along] !== 0
        const v = (local[across[0] ?? 0] ?? 0) / GRAIN_TILE.width + offset[1]
        const u = (local[isEnd ? (across[1] ?? 0) : along] ?? 0) / GRAIN_TILE.length + offset[0]
        this.uvs.push(u, v)
        this.tints.push(isEnd ? tint * 0.8 : tint)
      }
    }
    for (let face = 0; face < 6; face++) {
      const first = start + face * 4
      this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
    this.closeBevels(start)
  }

  /** Connects the corners of the faces: twelve edges and eight corners. */
  private closeBevels(start: number) {
    const corner = (index: number) => {
      const at = (start + index) * 3
      const normal = [this.normals[at] ?? 0, this.normals[at + 1] ?? 0, this.normals[at + 2] ?? 0]
      const { right, up } = FACES[Math.floor(index / 4)] ?? FACES[0]
      const [a, b] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[index % 4] ?? [0, 0]
      return [0, 1, 2].map((axis) => Math.sign((normal[axis] ?? 0) + (right[axis] ?? 0) * a + (up[axis] ?? 0) * b))
    }
    const signs = Array.from({ length: 24 }, (_, index) => corner(index))
    const groups = new Map<string, number[]>()
    signs.forEach((sign, index) => groups.set(sign.join(), [...(groups.get(sign.join()) ?? []), index]))
    const push = (a: number, b: number, c: number) => {
      const at = (index: number) => new Vector3().fromArray(this.positions, (start + index) * 3)
      const out = new Vector3()
      for (const index of [a, b, c]) out.add(new Vector3().fromArray(this.normals, (start + index) * 3))
      const cross = at(b).sub(at(a)).cross(at(c).sub(at(a)))
      if (cross.dot(out) >= 0) this.indices.push(start + a, start + b, start + c)
      else this.indices.push(start + a, start + c, start + b)
    }
    const corners = [...groups.values()]
    for (const [a = 0, b = 0, c = 0] of corners) push(a, b, c)
    for (let first = 0; first < corners.length; first++) {
      for (let second = first + 1; second < corners.length; second++) {
        const one = corners[first] ?? []
        const two = corners[second] ?? []
        // Two corners of the same edge differ in one direction, and they have two faces together.
        const same = one.flatMap((index) => {
          const other = two.find((each) => Math.floor(each / 4) === Math.floor(index / 4))
          return other === undefined ? [] : [[index, other] as const]
        })
        const [left, right] = same
        if (same.length !== 2 || !left || !right) continue
        push(left[0], left[1], right[1])
        push(left[0], right[1], right[0])
      }
    }
  }

  /** Adds another geometry of three.js. The grain goes along the first texture coordinate. */
  add(geometry: BufferGeometry, matrix: Matrix4, tint = 1, seed = 0) {
    const source = geometry.clone().applyMatrix4(matrix)
    const start = this.positions.length / 3
    const position = source.getAttribute('position')
    const normal = source.getAttribute('normal')
    const uv = source.getAttribute('uv')
    for (let index = 0; index < position.count; index++) {
      this.positions.push(position.getX(index), position.getY(index), position.getZ(index))
      this.normals.push(normal.getX(index), normal.getY(index), normal.getZ(index))
      this.uvs.push(uv.getX(index) * 0.1 + hash(seed, 2, 5), uv.getY(index) * 0.2 + hash(seed, 3, 5))
      this.tints.push(tint)
    }
    const order = source.getIndex()
    for (let index = 0; index < (order?.count ?? position.count); index++) {
      this.indices.push(start + (order ? order.getX(index) : index))
    }
    source.dispose()
    geometry.dispose()
  }

  /** Pulls a profile of [z, y] points along X, for a molding. The points go from the bottom to the top at the front. */
  molding(profile: readonly (readonly [number, number])[], left: number, right: number, seed: number) {
    for (let index = 0; index + 1 < profile.length; index++) {
      const [z0, y0] = profile[index] ?? [0, 0]
      const [z1, y1] = profile[index + 1] ?? [0, 0]
      const length = Math.hypot(z1 - z0, y1 - y0) || 1
      const start = this.positions.length / 3
      for (const [x, z, y] of [[left, z0, y0], [right, z0, y0], [right, z1, y1], [left, z1, y1]] as const) {
        this.positions.push(x, y, z)
        this.normals.push(0, -(z1 - z0) / length, (y1 - y0) / length)
        this.uvs.push(x / GRAIN_TILE.length + hash(seed, 2, 5), (y + z) / GRAIN_TILE.width + hash(seed, 3, 5))
        this.tints.push(1)
      }
      this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
  }

  /** A flat rectangle that faces the reader, with a part of a picture: the left lower corner and the size. */
  picture(x: number, y: number, z: number, width: number, height: number, rect: readonly [number, number, number, number]) {
    const start = this.positions.length / 3
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      this.positions.push(x + a * width, y + b * height, z)
      this.normals.push(0, 0, 1)
      this.uvs.push(rect[0] + a * rect[2], rect[1] + b * rect[3])
      this.tints.push(1)
    }
    this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }

  /**
   * A page that bends down to the spine. Only its light bends, because the block of the pages is below it.
   *
   * @param side 1 when the spine is at the left end, and -1 when it is at the right end
   */
  page(width: number, height: number, side: 1 | -1) {
    const columns = [0, 0.012, 0.03, 0.06, 0.1, 0.16, 0.26, 0.5, 1]
    const start = this.positions.length / 3
    for (const column of columns) {
      const bend = Math.exp(-column * 17)
      const x = side === 1 ? column * width : width - column * width
      for (const row of [0, 1]) {
        this.positions.push(x, row * height, 0)
        this.normals.push(-side * bend * 0.75, 0, Math.sqrt(1 - (bend * 0.75) ** 2))
        this.uvs.push(x / GRAIN_TILE.length, (row * height) / GRAIN_TILE.width)
        this.tints.push(1 - 0.62 * bend - 0.05 * column)
      }
    }
    for (let index = 0; index + 1 < columns.length; index++) {
      const at = start + index * 2
      if (side === 1) this.indices.push(at, at + 2, at + 3, at, at + 3, at + 1)
      else this.indices.push(at, at + 3, at + 2, at, at + 1, at + 3)
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2))
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 1))
    geometry.setIndex(this.indices)
    return geometry
  }
}
