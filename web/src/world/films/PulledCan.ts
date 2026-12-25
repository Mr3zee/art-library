import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Vector3, type BufferGeometry, type Material, type Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import { CoverPicture } from '../books/coverPicture.ts'
import { FoldedNote } from '../books/FoldedNote.ts'
import type { ItemField } from '../books/ItemField.ts'
import { setItemReach } from '../books/ItemInstances.ts'
import type { ItemParts, ItemSize, OpenItem } from '../books/itemKind.ts'
import { rulesOf } from '../books/positions.ts'
import { smooth } from '../books/pose.ts'
import { BEFORE_CRATE_MM, FRONT_MM } from '../books/shuffle.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { Spring } from '../springs.ts'
import { canBoxes, POSTER } from './canForm.ts'
import { createHandCan, createSheet } from './canGeometry.ts'
import { bandColors, drawLabel } from './paintBand.ts'
import { tapeOf, weightOf } from './canStyle.ts'
import { drawTag, handPlace, TAG, tagTop } from './tagForm.ts'

/** The depth of the lid in front of the reader. */
const READING_Z = 250
/** The parts of the way: up out of the groove, out of the row, and then to the reader. A can of the crate goes up to its rim first. */
const UP_WAY = 0.12
const UP_WAY_OF_CRATE = 0.24
const OUT_WAY = 0.45
/** The can looks at the reader here, so the tag comes out behind it. */
const TAG_WAY = 0.95
/** The number for the shader: the furniture doesn't cut the can. */
const FREE = 2
const QUARTER = Math.PI / 2
const MOST_PIXELS = 7

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/**
 * The can that the reader took. It goes up out of its groove, comes straight out of its row, and turns its lid with the poster to the reader. Then a
 * paper tag with the title and the year comes down behind it. It goes back the same way, and the reader can turn it back at each point.
 *
 * The can doesn't open yet, so the members for the pages of a book do nothing.
 */
export class PulledCan implements OpenItem {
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
  private readonly parts: ItemParts
  private readonly materials: CanMaterials
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly field: ItemField
  private readonly can: Single
  private readonly tag: Single
  private readonly way = new Spring(0, 0.0004, { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 })
  /** How far the tag is out, from 0 to 1. */
  private readonly drop = new Spring(0, 0.002, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
  private picture: CoverPicture | null = null
  private words: CoverPicture | null = null
  private item: BookView | null = null
  private size: ItemSize = { thickness: 0, height: 0, depth: 0 }
  private isCrated = false
  private isOpen = false
  private isReading = false
  /** The can is on the last part of its way back, straight into its gap. */
  private isEntering = false
  private isLanding = false
  private readonly axis = new Vector3()
  private readonly middle = new Vector3()

  constructor(parts: ItemParts, own: CanMaterials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField) {
    this.parts = parts
    this.materials = own
    this.atlas = atlas
    this.covers = covers
    this.field = field
    const { materials, motor } = parts
    this.note = new FoldedNote(materials, motor)
    this.can = createSingle(createHandCan(), own.hand, parts)
    this.tag = createSingle(createSheet(), own.tag, parts)
    this.group.rotation.order = 'YZX'
    this.group.visible = false
    this.later = [this.can.mesh, this.tag.mesh]
  }

  get progress(): number {
    return this.way.value
  }

  get awayId(): string | null {
    return this.item?.itemId ?? null
  }

  get solids(): OpenItem['solids'] {
    const { item: book, group, tag, size } = this
    if (!book) return { book, parts: [] }
    const parts = canBoxes(size).map(([low, high]) => ({ object: group, low: [...low] as [number, number, number], high: [...high] as [number, number, number] }))
    if (tag.mesh.visible) parts.push({ object: tag.holder, low: [0, 0, -TAG.width], high: [TAG.thick, TAG.height, 0] })
    return { book, parts }
  }

  open(item: BookView) {
    if (this.item?.itemId !== item.itemId) {
      if (this.item) this.clear()
      this.build(item)
      this.isCrated = this.field.crated(item.itemId) !== undefined
      this.field.setAway(item.itemId)
      this.way.jump(0)
      this.drop.jump(0)
      this.place()
      playSound('slide-out', { weight: weightOf(item) })
    } else this.item = item
    this.isOpen = true
    this.isLanding = false
    this.isEntering = false
    this.parts.motor.start(this.step)
  }

  close() {
    if (!this.item || !this.isOpen) return
    this.isOpen = false
    // A can that didn't leave its row yet goes back at once.
    this.isEntering = this.way.value < OUT_WAY
    this.setReading(false)
    this.parts.motor.start(this.step)
  }

  private setReading(isReading: boolean) {
    if (this.isReading === isReading) return
    this.isReading = isReading
    this.onRead(isReading)
  }

  private readonly step = (seconds: number): boolean => {
    const { item, way, drop, field } = this
    if (!item) return false
    if (this.isOpen) {
      if (way.value > 0 || field.isPulledFree(item.itemId, false)) way.aim(1)
      if (way.value > TAG_WAY && drop.target !== 1) {
        drop.aim(1)
        playSound('paper')
      }
    } else {
      drop.aim(0)
      if (this.isEntering) way.aim(0)
      else if (drop.value < 0.02) {
        way.aim(0)
        // It waits in front of its gap until the cans beside it made room.
        if (way.value < OUT_WAY + 0.02) {
          this.isEntering = field.isPulledFree(item.itemId, true)
          if (!this.isEntering) way.hold(Math.max(way.value, OUT_WAY), 0)
        }
      }
    }
    way.step(seconds)
    drop.step(seconds)
    if (this.isOpen && drop.value > 0.99) this.setReading(true)
    if (!this.isOpen && way.target === 0) {
      if (way.value < UP_WAY && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight: weightOf(item) })
      }
      if (way.value < 0.004 && drop.value < 0.004) {
        this.clear()
        way.jump(0)
        this.field.setAway(null)
        this.onChange()
        this.onReturned(item.itemId)
        return false
      }
    }
    this.place()
    this.onChange()
    return !this.isOpen || !way.isAtRest || !drop.isAtRest || way.target !== 1 || drop.target !== 1
  }

  /** Moves the can to its place between the board and the reader. A new size of the window calls it too. */
  readonly place = () => {
    const { item, group, tag, size, field } = this
    if (!item) return
    const start = field.poseOf(item.itemId)
    if (!start) return
    const { x, y, width, height, distance } = this.parts.rig.view
    const way = this.way.value
    const place = field.placeOf(item.itemId)
    const { height: diameter, depth, thickness } = size
    const upWay = this.isCrated ? UP_WAY_OF_CRATE : UP_WAY
    const lift = this.isCrated ? Math.max(0, field.crateTop - start.y) : rulesOf(field.kind, place?.position ?? 'standing').lift
    const up = smooth(0, upWay, way) * lift
    const near = this.isCrated || place?.area === 'cart' ? BEFORE_CRATE_MM : FRONT_MM
    const out = smooth(upWay, OUT_WAY, way)
    const turn = smooth(OUT_WAY, 1, way)
    const nearer = distance / (distance - READING_Z)
    const hand = handPlace(diameter, width, height)
    const scale = hand.scale / nearer
    const wide = mix(1, scale, turn)
    // A thick can is flatter there, which the reader can't see from the front.
    const thick = mix(1, Math.min(scale, (READING_Z - BEFORE_CRATE_MM - TAG.behind) / thickness), turn)
    const yaw = mix(start.yaw, -QUARTER, turn)
    group.rotation.set(start.tip * (1 - turn), yaw, start.lean * (1 - turn))
    const front = mix(start.z, Math.max(start.z, near + this.reach(1, 1)), out)
    // The can grows while it turns, and its back must not go into the shelf again.
    const clear = mix(near, BEFORE_CRATE_MM + TAG.behind, Math.min(1, turn * 8)) + this.reach(thick, wide)
    // The lens moves a near point away from the middle of the view.
    const middle = y + (height / 2 - hand.middle) / nearer
    group.position.set(
      mix(start.x - up * Math.tan(start.lean), x - (depth * scale) / 2, turn),
      mix(start.y + up, middle - (diameter * scale) / 2, turn),
      Math.max(mix(front, READING_Z - thickness * thick, turn), turn > 0 ? mix(front, clear, Math.min(1, turn * 8)) : front),
    )
    group.scale.set(thick, wide, wide)
    const { value: drop } = this.drop
    tag.mesh.visible = drop > 0.001
    tag.holder.position.set(-TAG.behind / 2, tagTop(diameter, drop) - TAG.height, -(depth - TAG.width) / 2)
    group.updateMatrixWorld()
    const { left, right, bottom, top } = place ? field.spaceOf(place) : { left: 0, right: 0, bottom: 0, top: 0 }
    const isInRow = !this.isCrated && place !== undefined && way < OUT_WAY + 0.1 && ((turn === 0 && group.position.z - this.reach(1, 1) < 0) || !this.isOpen)
    field.setPulled({
      inRow: isInRow ? { x: left, wantedX: left, lean: 0, wantedLean: 0, thickness: right - left, height: top - bottom, isFixed: true } : null,
      y: start.y,
      isMoving: !this.way.isAtRest || !this.drop.isAtRest,
    })
  }

  /** How far the can goes back from its origin, with its rotation of now. The can is a cylinder around its own X. */
  private reach(thick: number, wide: number): number {
    const { group: { rotation }, size } = this
    const radius = (size.depth / 2) * wide
    const axis = this.axis.set(1, 0, 0).applyEuler(rotation).z
    const middle = this.middle.set(0, radius, -radius).applyEuler(rotation).z
    return radius * Math.sqrt(Math.max(0, 1 - axis ** 2)) - middle - Math.min(0, axis * size.thickness * thick)
  }

  private build(item: BookView) {
    this.item = item
    this.size = this.field.sizeOf(item)
    const { size: { thickness, height, depth }, can, tag, covers, materials: { pictures } } = this
    covers.hold(item)
    const scale = Math.min(MOST_PIXELS, handPlace(height, window.innerWidth, window.innerHeight).scale * Math.min(2, window.devicePixelRatio))
    this.picture = new CoverPicture(item, scale, covers.imageOf(item), { ...POSTER, drawTitle: drawLabel })
    this.words = new CoverPicture(item, scale, null, { width: TAG.width, height: TAG.height, drawTitle: drawTag })
    pictures.hand.value = this.picture.texture
    pictures.tag.value = this.words.texture
    const text = this.atlas.find(item)
    can.write([thickness, height, depth], [item.variation / 10_000, 0, tapeOf(item), FREE], new Color(bandColors(item).paper), text?.isPainted ? text.rect : null, this.picture.image ? 2 : 1)
    tag.write([TAG.thick, TAG.height, TAG.width], [0, 0, 0, FREE], new Color(1, 1, 1), null, 2)
    tag.mesh.visible = false
    this.group.add(can.mesh, tag.holder)
    this.group.visible = true
  }

  /** A sharper image replaces the picture at once. A film without a picture keeps its label until the reader takes it again (P-119). */
  coversChanged() {
    const { item, picture, parts: { motor } } = this
    if (!item || !picture || (!picture.image && !motor.isHurried)) return
    const image = this.covers.imageOf(item)
    if (!image || image === picture.image) return
    picture.paint(image)
    motor.redraw()
  }

  private clear() {
    this.covers.hold(null)
    this.item = null
    this.setReading(false)
    this.group.clear()
    this.group.visible = false
    const { pictures } = this.materials
    pictures.hand.value = pictures.tag.value = null
    for (const each of [this.picture, this.words]) each?.dispose()
    this.picture = this.words = null
  }

  // The can has no pages, no ribbon, and no text of the page.
  pullRibbon = () => undefined
  paintInk = () => undefined
  setLayer = () => undefined
  setCovered = () => undefined
  showText = () => undefined

  dispose() {
    this.parts.motor.stop(this.step)
    this.clear()
    for (const { mesh } of [this.can, this.tag]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** One item with the shader of all items, in a group that moves it. */
interface Single {
  mesh: InstancedMesh
  holder: Group
  /** @param text the place of the texts in the atlas @param front see `shares` in `bookMaterial.ts` */
  write: (size: readonly [number, number, number], traits: readonly [number, number, number, number], color: Color, text: readonly number[] | null, front: number) => void
}

function createSingle(geometry: BufferGeometry, material: Material, { materials }: ItemParts): Single {
  const values = (size: number) => new InstancedBufferAttribute(new Float32Array(size), size)
  const [bookSize, traits, atlasRect, coverRect, shares] = [values(3), values(4), values(4), values(4), values(2)]
  // The picture is a canvas, and its first line is its upper end.
  coverRect.setXYZW(0, 0, 1, 1, -1)
  for (const [name, attribute] of Object.entries({ bookSize, traits, atlasRect, coverRect, shares })) geometry.setAttribute(name, attribute)
  const mesh = new InstancedMesh(geometry, material, 1)
  mesh.setMatrixAt(0, new Matrix4())
  mesh.setColorAt(0, new Color(1, 1, 1))
  mesh.customDepthMaterial = materials.bookShadow
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.renderOrder = DRAW_ORDER.openBook
  setItemReach(mesh, bookSize, traits, materials.book)
  const holder = new Group()
  holder.add(mesh)
  return {
    mesh,
    holder,
    write: (size, trait, color, text, front) => {
      bookSize.setXYZ(0, ...size)
      traits.setXYZW(0, ...trait)
      atlasRect.set(text ?? [0, 0, 0, 0])
      shares.setXY(0, front, text ? 1 : 0)
      mesh.setColorAt(0, color)
      for (const each of [bookSize, traits, atlasRect, shares, mesh.instanceColor]) if (each) each.needsUpdate = true
    },
  }
}
