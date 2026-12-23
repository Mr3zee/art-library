import { Color, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { createTail } from '../books/caseGeometry.ts'
import type { Materials } from '../materials/materials.ts'
import { points } from '../objects/furniture.ts'

export interface Strip {
  /** The upper left corner of its place, with the middle of the card as the origin, and Y goes up. */
  x: number
  y: number
  length: number
  color: string
}

const MOST = 40
/** `FREE` in the shaders of the books: the furniture doesn't cut the ribbon. */
const FREE = 2

/** The ribbons on the ribbon card: strips that are glued at one end, or rolls. */
export class CardRibbons {
  readonly group = new Group()
  private readonly strips: InstancedMesh
  private readonly rolls: InstancedMesh
  private readonly sizes = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3)
  private readonly traits = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)

  constructor(materials: Materials) {
    const strip = createTail()
    strip.setAttribute('bookSize', this.sizes)
    strip.setAttribute('traits', this.traits)
    this.strips = this.mesh(strip, materials.ribbon)
    this.rolls = this.mesh(createRoll(), materials.roll)
    this.group.add(this.strips, this.rolls)
  }

  private mesh(geometry: BufferGeometry, material: Material): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, MOST)
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.castShadow = true
    mesh.receiveShadow = true
    // The color of an instance needs its attribute before the first compile.
    mesh.setColorAt(0, new Color())
    return mesh
  }

  setStrips(strips: readonly Strip[]) {
    const turn = new Matrix4().makeRotationZ(Math.PI / 2)
    strips.slice(0, MOST).forEach(({ x, y, length, color }, index) => {
      const breadth = tokens['size.ribbon']
      this.strips.setMatrixAt(index, new Matrix4().makeTranslation(x, y - breadth / 2, 1.6).multiply(turn))
      this.strips.setColorAt(index, new Color(color))
      this.sizes.setXYZ(index, breadth, length, 1)
      // No two strips lie equally flat.
      this.traits.setXYZW(index, 2.4, (((index * 7) % 5) - 2) * 0.012, 0.05, FREE)
    })
    this.update(this.strips, strips.length)
    this.sizes.needsUpdate = true
    this.traits.needsUpdate = true
  }

  setRolls(rolls: readonly { x: number; y: number; radius: number; color: string }[]) {
    rolls.slice(0, MOST).forEach(({ x, y, radius, color }, index) => {
      this.rolls.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0.2).multiply(new Matrix4().makeScale(radius, radius, radius)))
      this.rolls.setColorAt(index, new Color(color))
    })
    this.update(this.rolls, rolls.length)
  }

  private update(mesh: InstancedMesh, count: number) {
    mesh.count = Math.min(MOST, count)
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  dispose() {
    for (const mesh of [this.strips, this.rolls]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** A roll with a radius of 1 that looks to the reader: the windings are ridges, and the middle is open. */
function createRoll(): BufferGeometry {
  const windings = 9
  const inner = 0.26
  const step = (1 - inner) / windings
  const profile: [number, number][] = [[inner, 0], [inner, 0.42]]
  for (let index = 0; index < windings; index++) {
    const start = inner + index * step
    profile.push([start + step * 0.18, 0.5], [start + step * 0.78, 0.5], [start + step, 0.43])
  }
  profile.push([1, 0])
  // From the outside to the middle, so the front of the surface looks to the reader.
  profile.reverse()
  return new LatheGeometry(points(profile), 56).rotateX(Math.PI / 2)
}
