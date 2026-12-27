import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, type Material, type Mesh } from 'three'
import type { CoverShelf } from '../../src/world/books/CoverShelf.ts'
import { FoldedNote } from '../../src/world/books/FoldedNote.ts'
import type { ItemField } from '../../src/world/books/ItemField.ts'
import { setItemReach } from '../../src/world/books/ItemInstances.ts'
import type { ItemParts, OpenItem } from '../../src/world/books/itemKind.ts'
import { createPose, mixPose, smooth, writePose, type Pose } from '../../src/world/books/pose.ts'
import { FRONT_MM } from '../../src/world/books/shuffle.ts'
import type { SpineAtlas } from '../../src/world/books/SpineAtlas.ts'
import { Spring } from '../../src/world/springs.ts'
import { canBoxes, createCan } from './canShape.ts'

/** The part of the way until the can is out of its row, and the part before it in which it goes up out of its groove. */
const OUT_WAY = 0.5
const UP_WAY = 0.12
const READING_Z = 200
const QUARTER = Math.PI / 2
/** `FREE` in the shaders of the books: the furniture doesn't cut the can. */
const FREE = 2

/** The can in front of the reader: it comes straight out, turns its lid to the reader, and goes back the same way. */
export class CanInHand implements OpenItem {
  readonly group = new Group()
  readonly note: FoldedNote
  readonly later: readonly Mesh[]
  onRead: OpenItem['onRead'] = () => undefined
  onReturned: OpenItem['onReturned'] = () => undefined
  onChange: OpenItem['onChange'] = () => undefined
  readonly openAngle = 0
  readonly readingPlace = null
  readonly isShut = true
  readonly hasInk = false
  readonly hasText = false
  private readonly mesh: InstancedMesh
  private readonly sizes = new InstancedBufferAttribute(new Float32Array(3), 3)
  private readonly traits = new InstancedBufferAttribute(new Float32Array([0.5, 0, 0, FREE]), 4)
  private readonly rects = new InstancedBufferAttribute(new Float32Array(4), 4)
  private readonly pictures = new InstancedBufferAttribute(new Float32Array(4), 4)
  private readonly shares = new InstancedBufferAttribute(new Float32Array(2), 2)
  private readonly way = new Spring(0, 0.0005, { duration: 0.7, bounce: 0 })
  private readonly pose = createPose()
  private readonly parts: ItemParts
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly field: ItemField
  private item: BookView | null = null
  private isOpen = false
  private isReading = false
  /** The can is on the last part of its way back. */
  private isEntering = false

  constructor(parts: ItemParts, atlas: SpineAtlas, covers: CoverShelf, field: ItemField) {
    this.parts = parts
    this.atlas = atlas
    this.covers = covers
    this.field = field
    const { materials, motor } = parts
    this.note = new FoldedNote(materials, motor)
    const geometry = createCan(96, 96)
    for (const [name, attribute] of Object.entries({ bookSize: this.sizes, traits: this.traits, atlasRect: this.rects, coverRect: this.pictures, shares: this.shares })) geometry.setAttribute(name, attribute)
    this.mesh = new InstancedMesh(geometry, (materials as unknown as { canInHand: Material }).canInHand, 1)
    this.mesh.setMatrixAt(0, new Matrix4())
    this.mesh.setColorAt(0, new Color(1, 1, 1))
    this.mesh.customDepthMaterial = materials.bookShadow
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    setItemReach(this.mesh, this.sizes, this.traits, materials.book)
    this.later = [this.mesh]
  }

  get progress(): number {
    return this.way.value
  }

  get awayId(): string | null {
    return this.item?.itemId ?? null
  }

  get solids(): OpenItem['solids'] {
    const { item: book, group } = this
    if (!book) return { book, parts: [] }
    return { book, parts: canBoxes(this.field.sizeOf(book).thickness).map(([low, high]) => ({ object: group, low: [...low], high: [...high] })) }
  }

  open(item: BookView) {
    if (this.item?.itemId !== item.itemId) {
      this.item = item
      const { thickness, height, depth } = this.field.sizeOf(item)
      this.sizes.setXYZ(0, thickness, height, depth)
      this.field.setAway(item.itemId)
      this.covers.drawTitle(item)
      const [text, picture] = [this.atlas.find(item), this.covers.cell(this.covers.coverOf(item) ?? '')]
      if (text) this.rects.setXYZW(0, ...text.rect)
      if (picture) this.pictures.setXYZW(0, ...picture.rect)
      this.shares.setXY(0, picture ? 1 : 0, text?.isPainted ? 1 : 0)
      for (const each of [this.sizes, this.rects, this.pictures, this.shares]) each.needsUpdate = true
      this.way.jump(0)
      this.group.add(this.mesh)
      this.place()
    }
    this.isOpen = true
    this.isEntering = false
    this.parts.motor.start(this.step)
  }

  close() {
    if (!this.item) return
    this.isOpen = false
    this.setReading(false)
    this.parts.motor.start(this.step)
  }

  private setReading(isReading: boolean) {
    if (this.isReading === isReading) return
    this.isReading = isReading
    this.onRead(isReading)
  }

  private readonly step = (seconds: number): boolean => {
    const { item, way } = this
    if (!item) return false
    if (this.isOpen) way.aim(1)
    else way.aim(0)
    way.step(seconds)
    if (!this.isOpen && !this.isEntering && way.value < OUT_WAY + 0.02) {
      this.isEntering = way.value < OUT_WAY - 0.1 || this.field.isPulledFree(item.itemId, true)
      if (!this.isEntering) way.hold(Math.max(way.value, OUT_WAY), 0)
    }
    if (this.isOpen && way.value > 0.99) this.setReading(true)
    if (!this.isOpen && way.target === 0 && way.value < 0.003) {
      this.clear()
      this.onReturned(item.itemId)
      return false
    }
    this.place()
    this.onChange()
    return !this.isOpen || !way.isAtRest
  }

  private clear() {
    this.item = null
    this.group.clear()
    this.field.setAway(null)
    this.onChange()
  }

  readonly place = () => {
    const { item, group, way: { value: way } } = this
    const start = item && this.field.poseOf(item.itemId)
    const place = item && this.field.placeOf(item.itemId)
    if (!item || !start || !place) return
    const { height, depth } = this.field.sizeOf(item)
    const { x, y } = this.parts.rig.view
    const up = (this.field.kind.positionsOf(this.field.sizeOf(item))[place.position ?? 'standing']?.lift ?? 0) * smooth(0, UP_WAY, way)
    const out: Pose = { ...start, y: start.y + up, z: start.z + smooth(UP_WAY, OUT_WAY, way) * (FRONT_MM + depth - start.z) }
    const reading: Pose = { x: x - depth / 2, y: y - height / 2, z: READING_Z, tip: 0, lean: 0, yaw: -QUARTER, size: 1 }
    mixPose(this.pose, out, reading, smooth(OUT_WAY, 1, way))
    // Like in the frames before, the back stays in front of the shelf while the can turns.
    if (way > OUT_WAY) this.pose.z = Math.max(this.pose.z, FRONT_MM + depth * Math.cos(this.pose.yaw))
    const matrix: number[] = []
    writePose(matrix, 0, this.pose, 1, 0, 0, 0)
    new Matrix4().fromArray(Array.from({ length: 16 }, (_, index) => matrix[index] ?? 0)).decompose(group.position, group.quaternion, group.scale)
    group.updateMatrixWorld()
    const { left, right, bottom, top } = this.field.spaceOf(place)
    const isInRow = this.pose.z - depth < FRONT_MM - 1 && way <= OUT_WAY + 0.05
    this.field.setPulled({ inRow: isInRow ? { x: left, wantedX: left, lean: 0, wantedLean: 0, thickness: right - left, height: top - bottom, isFixed: true } : null, y: start.y, isMoving: !this.way.isAtRest })
  }

  /** The page of a real item needs these members. The can of the tests has no page in it. */
  pullRibbon = () => undefined
  paintInk = () => undefined
  setLayer = () => undefined
  setCovered = () => undefined
  showText = () => undefined
  coversChanged = () => undefined
  lettersChanged = () => undefined

  dispose() {
    this.parts.motor.stop(this.step)
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}
