import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, type Box3, type BufferGeometry, type Material, type Matrix4 } from 'three'
import type { ShelfUniforms } from '../materials/solidMaterial.ts'
import { setReach } from '../picture/reach.ts'

/** The ends of the boards outside of the opening still cast a shadow, see `createShelfShadow`. */
const MARGIN_MM = 30
/**
 * The cornice and the base stand at most 18.2 mm in front of the boards, and a label on its way to another board at most 23.3 mm. A thing that is in front of this
 * depth with all its parts is in the hand or on its way there, and no edge of the furniture hides it. An open door is at its hinge behind it.
 */
export const IN_FRONT_MM = 30

type Rect = readonly [number, number, number, number]

/**
 * The same thing on many boards of a scrolled shelf. A large library has a hundred labels and doors, and only a few of them are in the opening of
 * the bookcase. The shader hides the other ones, but the graphics card computes their triangles in each frame. So this mesh gives the card only
 * the ones in the opening, and the ones in front of the furniture (`IN_FRONT_MM`), which the shader never cuts.
 */
export class ShelfInstances extends InstancedMesh {
  private readonly range: ShelfUniforms['uRange']
  private readonly box: Box3 | null
  /** All instances. `instanceMatrix` has only the drawn ones. */
  private readonly matrices: Float32Array
  private readonly rects: { all: Float32Array; drawn: InstancedBufferAttribute } | null = null
  /** 1 for each drawn instance in front of the furniture. */
  private readonly inFront: InstancedBufferAttribute
  /** The thing of each instance. Its number changes when another thing before it goes away. */
  private readonly keys: string[] = []
  private total = 0
  private shown: number[] = []
  private isStale = false
  private shift = Number.NaN

  /** @param hasRects each instance shows its own part of a picture, see `pictureRect` in `solidMaterial.ts` */
  constructor(geometry: BufferGeometry, material: Material, capacity: number, { uRange }: ShelfUniforms, shadow: Material | null, hasRects = false) {
    super(geometry, material, capacity)
    this.range = uRange
    this.matrices = new Float32Array(capacity * 16)
    geometry.computeBoundingBox()
    this.box = geometry.boundingBox
    if (hasRects) {
      this.rects = { all: new Float32Array(capacity * 4), drawn: new InstancedBufferAttribute(new Float32Array(capacity * 4), 4) }
      geometry.setAttribute('pictureRect', this.rects.drawn)
    }
    this.inFront = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    geometry.setAttribute('inFront', this.inFront)
    setReach(this, { rangeOf: (_, index) => (this.inFront.array[index] === 1 ? null : this.range.value) })
    this.instanceMatrix.setUsage(DynamicDrawUsage)
    this.count = 0
    this.frustumCulled = false
    this.receiveShadow = true
    if (shadow) {
      this.castShadow = true
      this.customDepthMaterial = shadow
    }
  }

  override setMatrixAt(index: number, matrix: Matrix4): this {
    matrix.toArray(this.matrices, index * 16)
    return this
  }

  setRectAt(index: number, rect: Rect) {
    this.rects?.all.set(rect, index * 4)
  }

  /** @param key the name of the thing. The collision check follows it with this name */
  setKeyAt(index: number, key: string) {
    this.keys[index] = key
  }

  /** The thing of an instance that the mesh draws. @param at the number among the drawn ones */
  keyAt(at: number): string {
    const index = this.shown[at] ?? -1
    return this.keys[index] ?? String(index)
  }

  /** Call it after the changes of the instances. */
  setTotal(count: number) {
    this.total = count
    this.isStale = true
  }

  /** The renderer calls it before each picture, when the place of the boards is known. */
  override updateMatrixWorld(force?: boolean) {
    super.updateMatrixWorld(force)
    const shift = this.matrixWorld.elements[13]
    if (!this.isStale && shift === this.shift) return
    this.shift = shift
    const shown: number[] = []
    for (let index = 0; index < this.total; index++) if (this.isInOpening(index, shift) || this.isInFront(index)) shown.push(index)
    if (!this.isStale && shown.length === this.shown.length && shown.every((index, at) => index === this.shown[at])) return
    this.isStale = false
    this.shown = shown
    this.count = shown.length
    shown.forEach((index, at) => {
      this.instanceMatrix.array.set(this.matrices.subarray(index * 16, index * 16 + 16), at * 16)
      this.inFront.array[at] = this.isInFront(index) ? 1 : 0
      this.rects?.drawn.array.set(this.rects.all.subarray(index * 4, index * 4 + 4), at * 4)
    })
    for (const attribute of [this.instanceMatrix, this.inFront, ...(this.rects ? [this.rects.drawn] : [])]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, shown.length * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }

  /** All of the instance is in front of the furniture. */
  private isInFront(index: number): boolean {
    // A thing without a size isn't there.
    if (!this.box || this.matrices[index * 16 + 5] === 0) return false
    const { min, max } = this.box
    const at = (column: number) => this.matrices[index * 16 + column * 4 + 2] ?? 0
    const back = (scale: number, low: number, high: number) => Math.min(scale * low, scale * high)
    return at(3) + this.matrixWorld.elements[14] + back(at(0), min.x, max.x) + back(at(1), min.y, max.y) + back(at(2), min.z, max.z) > IN_FRONT_MM
  }

  private isInOpening(index: number, shift: number): boolean {
    if (!this.box) return true
    const { min, max } = this.box
    const at = (row: number) => this.matrices[index * 16 + row * 4 + 1] ?? 0
    const [x, y, z] = [at(0), at(1), at(2)]
    const middle = at(3) + shift + (x * (min.x + max.x) + y * (min.y + max.y) + z * (min.z + max.z)) / 2
    const half = (Math.abs(x) * (max.x - min.x) + Math.abs(y) * (max.y - min.y) + Math.abs(z) * (max.z - min.z)) / 2
    const [bottom, top] = this.range.value
    return half > 0 && middle + half > bottom - MARGIN_MM && middle - half < top + MARGIN_MM
  }
}
