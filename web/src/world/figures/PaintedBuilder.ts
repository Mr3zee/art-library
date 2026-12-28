import { BufferAttribute, BufferGeometry } from 'three'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { paintPart, type Paint, type Part } from './figurePicture.ts'

/** The parts of a round front, from one side to the other. */
const FACETS = 8

export interface RoundFront {
  /** The middle of the front edge on X, the lower edge, and the depth of its two sides. */
  x: number
  y: number
  z: number
  width: number
  height: number
  /** How far the middle is in front of the sides. The front is a part of a circle. */
  proud: number
  /** The direction in which it is round: a spine is round from the left to the right, and a can from the bottom to the top. */
  round: 'x' | 'y'
}

/** Collects the painted pieces of a figure in one geometry. Each piece shows one color or a part of the picture, see `figurePicture.ts`. */
export class PaintedBuilder {
  private readonly solids = new Map<string, { part: Part; solid: SolidBuilder }>()
  private readonly fronts: BufferGeometry[] = []

  /** The builder for the pieces in one color. */
  with(paint: Paint | Part): SolidBuilder {
    const part = typeof paint === 'string' ? paintPart(paint) : paint
    const found = this.solids.get(part.join())
    if (found) return found.solid
    const solid = new SolidBuilder()
    this.solids.set(part.join(), { part, solid })
    return solid
  }

  /** A round front with a part of the picture. */
  front({ x, y, z, width, height, proud, round }: RoundFront, part: Part) {
    const geometry = new BufferGeometry()
    const [positions, normals, uvs, indices]: number[][] = [[], [], [], []]
    const [size, isAcross] = [round === 'x' ? width : height, round === 'x']
    // A flat front is a part of a circle that is too large to see.
    const radius = proud === 0 ? 1e6 : (size ** 2 / 4 + proud ** 2) / (2 * proud)
    for (let step = 0; step <= FACETS; step++) {
      const share = step / FACETS
      const from = 2 * share - 1
      const lean = (from * size) / 2 / radius
      const toReader = Math.sqrt(1 - lean ** 2)
      const depth = z + proud - radius * (1 - toReader)
      for (const side of [0, 1]) {
        positions?.push(...(isAcross ? [x + (from * width) / 2, y + side * height, depth] : [x + (side - 0.5) * width, y + share * height, depth]))
        normals?.push(...(isAcross ? [lean, 0, toReader] : [0, lean, toReader]))
        uvs?.push(...(isAcross ? [share, side] : [side, share]))
      }
      if (step === FACETS) continue
      const at = step * 2
      indices?.push(...(isAcross ? [at, at + 2, at + 3, at, at + 3, at + 1] : [at, at + 1, at + 3, at, at + 3, at + 2]))
    }
    for (const [name, values = [], itemSize] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), itemSize))
    geometry.setIndex(indices ?? [])
    this.fronts.push(withPart(geometry, part))
  }

  build(): BufferGeometry {
    const parts = [...[...this.solids.values()].map(({ part, solid }) => withPart(solid.build(), part)), ...this.fronts]
    const whole = joinGeometries(parts)
    for (const part of parts) part.dispose()
    return whole
  }
}

/** Shows a part of the picture on a geometry. */
function withPart(geometry: BufferGeometry, part: Part): BufferGeometry {
  const { count } = geometry.getAttribute('position')
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => part).flat()), 4))
  return geometry
}
