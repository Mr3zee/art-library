import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { Bookplate3D } from '../books/Bookplate3D.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import { createTail } from '../books/caseGeometry.ts'
import { CoverPicture } from '../books/coverPicture.ts'
import { FoldedNote, NOTE_LIFT_MM } from '../books/FoldedNote.ts'
import type { ItemField } from '../books/ItemField.ts'
import { setItemReach } from '../books/ItemInstances.ts'
import type { ItemParts, ItemSize, OpenItem } from '../books/itemKind.ts'
import { PageText } from '../books/PageText.ts'
import { rulesOf } from '../books/positions.ts'
import { smooth } from '../books/pose.ts'
import { createSheet } from '../books/sheetGeometry.ts'
import { BEFORE_CRATE_MM, FRONT_MM } from '../books/shuffle.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { blank } from '../materials/solidMaterial.ts'
import { Spring } from '../springs.ts'
import { canBoxes, POSTER, SEAM_MM, WALL_MM } from './canForm.ts'
import { createLid, createOpenCan } from './canGeometry.ts'
import { CARD, planCan, type CanPlan } from './canPlan.ts'
import { filmNote } from './filmSheets.ts'
import { LeaderGeometry } from './leaderGeometry.ts'
import { LeaderWay, reelTurn } from './leaderPath.ts'
import { LeaderPicture } from './leaderPicture.ts'
import { bandColors, drawLabel } from './paintBand.ts'
import { cardOnReel, openCanPose, type OpenCanPose } from './openCanPose.ts'
import { createFlange, createWoundFilm } from './reelGeometry.ts'
import { tapeOf, weightOf } from './canStyle.ts'

/** The depth of the front of the open can and of the card. */
const READING_Z = 250
/** The back of the open can and the lid beside it are in front of the veil, which makes the room dark. */
const TABLE_Z = 104
/** The parts of the way: up out of the groove, out of the row, and then to the reader. A can of the crate goes up to its rim first. */
const UP_WAY = 0.12
const UP_WAY_OF_CRATE = 0.24
const OUT_WAY = 0.45
/** The can looks at the reader here, so its lid can go up. */
const OPEN_WAY = 0.95
/** The number for the shader: the furniture doesn't cut the can. */
const FREE = 2
const QUARTER = Math.PI / 2
const MOST_PIXELS = 7
/** How far the lid goes up from the can on its way to the side, in millimeters of the can. */
const LIFT_MM = 16
/** The front of the reel is this far below the edge of the open can, and the card lies on it. */
const REEL_MM = 4.4
const CARD_MM = 3
/** The card passes above the lip of the can, and in a high window above the film that comes out below it. In millimeters of the can. */
const CARD_LIFT_MM = 26
/** The strip of the leader hangs this far below the edge of the can, in parts of its thickness. */
const FLAT_SHARE = 0.25

/** The folded note comes out from under its clip to the right. The open one is above the lip of the can and above the leader. */
const NOTE = { out: 14, folded: 0.6, open: 5 }

/** The usual radius of a can. */
const CAN_RADIUS = 92

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/**
 * The can that the reader took. It goes up out of its groove, comes straight out of its row, and turns its lid to the reader. Then it opens: the
 * lid lies down beside it with the complete poster, the inspection card comes from the reel to the right, and the leader comes out below. It
 * goes back the same way, and the reader can turn it back at each point.
 */
export class OpenCan implements OpenItem {
  readonly group = new Group()
  readonly note: FoldedNote
  /** The label for friends on the card. */
  readonly plate: Bookplate3D
  /** Also a strip as on the card with the statuses: no thing on the boards of this room has its shader. */
  readonly later: readonly Mesh[]
  onRead: OpenItem['onRead'] = () => undefined
  onReturned: OpenItem['onReturned'] = () => undefined
  onChange: OpenItem['onChange'] = () => undefined
  readonly readingPlace = null
  private readonly parts: ItemParts
  private readonly materials: CanMaterials
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly field: ItemField
  private readonly text: PageText
  /** Everything that moves with the can. The card and the leader have their own places in the room. */
  private readonly can = new Group()
  private readonly lidHolder = new Group()
  private readonly base: Single
  private readonly lid: Single
  private readonly tail: Single
  private readonly reel = new Group()
  private readonly card = new Group()
  private readonly sheet: Mesh
  private readonly shade: Mesh
  /** It holds the private note on the card. */
  private readonly clip: Mesh
  /** The places of the note for this size of the window. */
  private notePlaces = ''
  private readonly strip = new LeaderGeometry()
  /** The way of the leader in this window. */
  private film: { key: string; way: LeaderWay } | null = null
  private readonly leader: Mesh
  private print: LeaderPicture | null = null
  private readonly own: { dispose: () => void }[] = []
  private readonly way = new Spring(0, 0.0004, { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 })
  private readonly cover = new Spring(0, 0.0004, { duration: (tokens['motion.open'] / 1000) * 1.7, bounce: 0 })
  /** How far the leader is out while its status changes: the old one goes back onto the reel, and the new one comes. */
  private readonly run = new Spring(1, 0.0008, { duration: tokens['motion.open'] / 1000, bounce: 0 })
  private picture: CoverPicture | null = null
  private item: BookView | null = null
  private size: ItemSize = { thickness: 0, height: 0, depth: 0 }
  private isCrated = false
  private isOpen = false
  /** The can waits until the private note is in its place again, and the label lies on the card. */
  private isWaiting = false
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
    const { materials, motor, rig } = parts
    this.note = new FoldedNote(materials, motor)
    this.note.onChange = () => { this.onChange() }
    this.note.onBack = () => { if (this.isWaiting) this.close() }
    this.plate = new Bookplate3D(materials, motor)
    this.plate.onChange = () => { this.onChange() }
    this.plate.onRest = () => { if (this.isWaiting) this.close() }
    // The page of a book looks along X, and the card looks to the reader.
    this.plate.group.rotation.y = -QUARTER
    this.plate.group.position.set(-CARD.width / 2, -CARD.height / 2, 0)
    this.text = new PageText(materials, rig, motor, this.note, this.plate)
    this.base = createSingle(createOpenCan(), own.hand, parts)
    this.lid = createSingle(createLid(), own.hand, parts)
    this.tail = createSingle(createTail(), materials.ribbon, parts)
    // The strips on the card have the usual shadow, and not the one of a book.
    this.tail.mesh.customDepthMaterial = undefined
    this.lidHolder.add(this.lid.mesh)
    const piece = (geometry: BufferGeometry, material: Material, castsShadow = true) => {
      const mesh = new Mesh(geometry, material)
      mesh.castShadow = castsShadow
      mesh.receiveShadow = true
      mesh.renderOrder = DRAW_ORDER.openBook
      this.own.push(geometry)
      return mesh
    }
    const [film, flange] = [piece(createWoundFilm(CAN_RADIUS), own.film, false), piece(createFlange(CAN_RADIUS), own.reel)]
    film.position.z = -2.2
    this.reel.add(film, flange)
    this.reel.rotation.y = QUARTER
    this.sheet = piece(createSheet({ left: 0, top: 0, ...CARD }, 'none'), materials.card)
    this.sheet.position.set(-CARD.width / 2, -CARD.height / 2, 0)
    this.shade = piece(new PlaneGeometry(CARD.width + 8, CARD.height + 8).translate(1, -1.6, -0.5), materials.shade, false)
    this.clip = piece(new TorusGeometry(2.6, 0.5, 6, 20).scale(1, 2.2, 1).translate(0, 0, 1.4), own.clip)
    this.card.add(this.shade, this.sheet, this.plate.group, this.clip, this.note.group)
    this.leader = piece(this.strip, own.leader)
    // The film lets a little of the light behind it through, so it comes after the things there.
    this.leader.renderOrder = DRAW_ORDER.film
    this.leader.frustumCulled = false
    this.can.add(this.base.mesh, this.lidHolder, this.reel)
    this.can.rotation.order = 'YZX'
    this.group.add(this.can, this.card, this.leader)
    this.group.visible = false
    this.later = [this.base.mesh, this.lid.mesh, film, flange, this.sheet, this.shade, this.clip, this.leader, this.tail.mesh]
  }

  get progress(): number {
    return this.way.value
  }

  get awayId(): string | null {
    return this.item?.itemId ?? null
  }

  get openAngle(): number {
    return this.cover.value
  }

  get isShut(): boolean {
    return !this.text.isReading && this.cover.value === 0 && !this.parts.motor.isHurried && !prefersReducedMotion()
  }

  get hasInk(): boolean {
    return this.text.hasInk
  }

  get hasText(): boolean {
    return this.text.hasText
  }

  get solids(): OpenItem['solids'] {
    const { item: book, can, lidHolder, card, size } = this
    if (!book) return { book, parts: [] }
    type Corner = [number, number, number]
    const part = (object: Group, low: readonly number[], high: readonly number[]) => ({ object, low: [...low] as Corner, high: [...high] as Corner })
    const boxes = canBoxes(size)
    if (this.cover.value < 0.0005) return { book, parts: boxes.map(([low, high]) => part(can, low, high)) }
    const seam = size.thickness - SEAM_MM
    return {
      book,
      parts: [
        ...boxes.map(([low, high]) => part(can, low, [seam, high[1], high[2]])),
        ...boxes.map(([low, high]) => part(lidHolder, [seam, low[1], low[2]], high)),
        // On the reel, the card is inside of the can.
        ...(openCanPose(this.cover.value).across === 1 ? [part(card, [-CARD.width / 2, -CARD.height / 2, -0.4], [CARD.width / 2, CARD.height / 2, 0])] : []),
      ],
    }
  }

  open(item: BookView) {
    this.isWaiting = false
    if (this.item?.itemId !== item.itemId) {
      if (this.item) this.clear()
      this.build(item)
      this.isCrated = this.field.crated(item.itemId) !== undefined
      this.field.setAway(item.itemId)
      this.way.jump(0)
      this.cover.jump(0)
      this.run.jump(1)
      this.place()
      playSound('slide-out', { weight: weightOf(item) })
    } else {
      this.item = item
      this.writeTape(item)
      if (this.print?.isOther(item)) this.run.aim(0)
    }
    this.isOpen = true
    this.isLanding = false
    this.isEntering = false
    this.parts.motor.start(this.step)
  }

  /** The reader pulls the leader, and it comes a little further. */
  pullRibbon() {
    this.run.push(0.5)
    playSound('ribbon')
    this.parts.motor.start(this.step)
  }

  close() {
    if (!this.item || !this.isOpen) return
    this.isWaiting = this.note.isAway || this.plate.isMoving
    if (this.isWaiting) {
      if (this.note.isAway) this.note.putBack(true)
      if (this.plate.isMoving) this.plate.hurry()
      return
    }
    this.isOpen = false
    // A can that didn't leave its row yet goes back at once.
    this.isEntering = this.way.value < OUT_WAY
    this.setReading(false)
    this.parts.motor.start(this.step)
  }

  private setReading(isReading: boolean) {
    if (this.text.isReading === isReading) return
    this.text.isReading = isReading
    this.onRead(isReading)
  }

  private readonly step = (seconds: number): boolean => {
    const { item, way, cover, run, field } = this
    if (!item) return false
    if (this.isOpen) {
      if (way.value > 0 || field.isPulledFree(item.itemId, false)) way.aim(1)
      if (way.value > OPEN_WAY && cover.target !== 1) {
        cover.aim(1)
        playSound('open', { weight: weightOf(item) })
      }
    } else {
      cover.aim(0)
      if (this.isEntering) way.aim(0)
      else if (cover.value < 0.02) {
        way.aim(0)
        // It waits in front of its gap until the cans beside it made room.
        if (way.value < OUT_WAY + 0.02) {
          this.isEntering = field.isPulledFree(item.itemId, true)
          if (!this.isEntering) way.hold(Math.max(way.value, OUT_WAY), 0)
        }
      }
    }
    way.step(seconds)
    cover.step(seconds)
    run.step(seconds)
    if (run.target === 0 && run.value < 0.02) {
      if (this.picture) this.print?.paint(item, this.picture.canvas)
      run.aim(1)
      playSound('ribbon')
    }
    if (this.isOpen && cover.value > 0.992) this.setReading(true)
    if (!this.isOpen && way.target === 0) {
      if (way.value < UP_WAY && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight: weightOf(item) })
      }
      if (way.value < 0.004 && cover.value < 0.004) {
        this.clear()
        this.text.forget()
        way.jump(0)
        field.setAway(null)
        this.onChange()
        this.onReturned(item.itemId)
        return false
      }
    }
    this.place()
    this.onChange()
    return !this.isOpen || [way, cover, run].some((each) => !each.isAtRest || each.target !== 1)
  }

  /** Moves all parts to their places between the board and the reader. A new size of the window calls it too. */
  readonly place = () => {
    const { item, can, size, field } = this
    if (!item) return
    const start = field.poseOf(item.itemId)
    if (!start) return
    const plan = planCan(window.innerWidth, window.innerHeight)
    const pose = openCanPose(Math.min(1, Math.max(0, this.cover.value)))
    const way = this.way.value
    const place = field.placeOf(item.itemId)
    const { height: diameter, depth, thickness } = size
    const upWay = this.isCrated ? UP_WAY_OF_CRATE : UP_WAY
    const lift = this.isCrated ? Math.max(0, field.crateTop - start.y) : rulesOf(field.kind, place?.position ?? 'standing').lift
    const up = smooth(0, upWay, way) * lift
    const near = this.isCrated || place?.area === 'cart' ? BEFORE_CRATE_MM : FRONT_MM
    const out = smooth(upWay, OUT_WAY, way)
    const turn = smooth(OUT_WAY, 1, way)
    const scale = (2 * plan.can.radius * this.unitAt(READING_Z)) / diameter
    const wide = mix(1, scale, turn)
    // A thick can is flatter there, which the reader can't see from the front.
    const thick = mix(1, Math.min(scale, (READING_Z - TABLE_Z) / thickness), turn)
    can.rotation.set(start.tip * (1 - turn), mix(start.yaw, -QUARTER, turn), start.lean * (1 - turn))
    const front = mix(start.z, Math.max(start.z, near + this.reach(1, 1)), out)
    // The can grows while it turns, and its back must not go into the shelf again.
    const clear = mix(near, BEFORE_CRATE_MM, Math.min(1, turn * 8)) + this.reach(thick, wide)
    const target = this.toRoom(plan.can.x, plan.can.y, READING_Z, this.middle)
    can.position.set(
      mix(start.x - up * Math.tan(start.lean), target.x - (depth * scale) / 2, turn),
      mix(start.y + up, target.y - (diameter * scale) / 2, turn),
      Math.max(mix(front, READING_Z - thickness * thick, turn), turn > 0 ? mix(front, clear, Math.min(1, turn * 8)) : front),
    )
    can.scale.set(thick, wide, wide)
    // The left side of the reader is the front of the can on its board. The lid ends with its back at the level of the floor of the can.
    const beside = (plan.can.x - plan.lid.x) * (diameter / (2 * plan.can.radius))
    this.lidHolder.position.set(pose.lift * LIFT_MM - pose.down * (LIFT_MM + thickness - SEAM_MM - WALL_MM), 0, pose.aside * beside)
    can.updateMatrixWorld()
    this.placeCard(plan, pose, thick)
    this.placeLeader(plan, pose)
    const { left, right, bottom, top } = place ? field.spaceOf(place) : { left: 0, right: 0, bottom: 0, top: 0 }
    const isInRow = !this.isCrated && place !== undefined && way < OUT_WAY + 0.1 && ((turn === 0 && can.position.z - this.reach(1, 1) < 0) || !this.isOpen)
    field.setPulled({
      inRow: isInRow ? { x: left, wantedX: left, lean: 0, wantedLean: 0, thickness: right - left, height: top - bottom, isFixed: true } : null,
      y: start.y,
      isMoving: !this.way.isAtRest || !this.cover.isAtRest,
    })
  }

  private placeCard(plan: CanPlan, { rise, across }: OpenCanPose, thick: number) {
    const { card, size } = this
    // In the closed can, nobody sees the reel and the card.
    this.reel.visible = card.visible = this.cover.value > 0
    if (!card.visible) return
    const { left, top, width, height } = plan.card
    const start = this.can.localToWorld(this.axis.set(size.thickness - CARD_MM, size.height / 2, -size.depth / 2))
    const end = this.toRoom(left + width / 2, top + height / 2, READING_Z, this.middle)
    card.position.lerpVectors(start, end, across)
    // It is above the lip of the can until it is beside it.
    card.position.z += rise * CARD_LIFT_MM * thick * (1 - smooth(0.84, 1, across))
    card.scale.setScalar(plan.unit * this.unitAt(READING_Z) * mix(cardOnReel(plan), 1, across))
    this.shade.visible = rise > 0
    this.placeNote(plan)
    card.updateMatrixWorld()
  }

  /** The open note lies over the can or on the card. It gets its other place at once when the window changes. */
  private placeNote(plan: CanPlan) {
    const { folded, open } = filmNote(plan)
    const places = JSON.stringify(open)
    if (places === this.notePlaces) return
    this.notePlaces = places
    // The origin of the card is its middle.
    const matrix = (left: number, bottom: number, z: number) => new Matrix4().makeTranslation(left - CARD.width / 2, CARD.height / 2 - bottom, z)
    this.note.build({
      folded,
      open,
      start: matrix(folded.left, folded.top + folded.height, NOTE.folded),
      end: matrix(open.left, open.top + 2 * folded.height, NOTE.open),
      out: new Vector3(NOTE.out, 0, 0),
      lift: new Vector3(0, 0, NOTE_LIFT_MM),
    })
    this.clip.position.set(folded.left + 9 - CARD.width / 2, CARD.height / 2 - folded.top - 1, 0)
  }

  /** The film goes along its way, and the reel turns with it. */
  private placeLeader(plan: CanPlan, pose: OpenCanPose) {
    const share = pose.leader * this.run.value
    this.leader.visible = share > 0.002
    if (share <= 0) return
    const { can: { position, scale }, size: { thickness, height } } = this
    const key = [window.innerWidth, window.innerHeight, thickness].join()
    const flat = -thickness * FLAT_SHARE
    if (this.film?.key !== key) this.film = { key, way: new LeaderWay(plan, flat, height / 2) }
    const { way } = this.film
    const edge = position.z + (thickness - SEAM_MM) * scale.x
    way.place(this.unitAt(edge + flat * scale.x), (x, y, depth, target) => this.toRoom(x, y, edge + depth * scale.x, target))
    // At rest, the leader comes out between two spokes.
    this.reel.rotation.z = reelTurn((1 - share) * way.length, (height / 2) * scale.y)
    if (this.leader.visible) this.strip.lay(way, share * way.length)
  }

  /** The size of one CSS pixel in the room at this depth. */
  private unitAt(z: number): number {
    const { width, distance } = this.parts.rig.view
    return (width / window.innerWidth) * ((distance - z) / distance)
  }

  /** The point of the room behind a place on the window. */
  private toRoom(left: number, top: number, z: number, target: Vector3): Vector3 {
    const { x, y } = this.parts.rig.view
    const unit = this.unitAt(z)
    return target.set(x + (left - window.innerWidth / 2) * unit, y + (window.innerHeight / 2 - top) * unit, z)
  }

  /** How far the can goes back from its origin, with its rotation of now. The can is a cylinder around its own X. */
  private reach(thick: number, wide: number): number {
    const { can: { rotation }, size } = this
    const radius = (size.depth / 2) * wide
    const axis = this.axis.set(1, 0, 0).applyEuler(rotation).z
    const middle = this.middle.set(0, radius, -radius).applyEuler(rotation).z
    return radius * Math.sqrt(Math.max(0, 1 - axis ** 2)) - middle - Math.min(0, axis * size.thickness * thick)
  }

  private build(item: BookView) {
    this.item = item
    this.size = this.field.sizeOf(item)
    const { size: { thickness, height, depth }, covers, materials: { poster } } = this
    covers.hold(item)
    const plan = planCan(window.innerWidth, window.innerHeight)
    const pixels = Math.min(MOST_PIXELS, ((2 * plan.can.radius) / height) * Math.min(2, window.devicePixelRatio))
    this.picture = new CoverPicture(item, pixels, covers.imageOf(item), { ...POSTER, drawTitle: drawLabel })
    poster.value = this.picture.texture
    this.writeTape(item)
    this.print = new LeaderPicture(plan.leader.height * Math.min(2, window.devicePixelRatio))
    this.print.paint(item, this.picture.canvas)
    this.materials.leader.map = this.print.texture
    this.text.setSize(CARD)
    this.plate.start(item.itemId, CARD.height)
    this.reel.scale.set(height / 2 / CAN_RADIUS, height / 2 / CAN_RADIUS, 1)
    this.reel.position.set(thickness - SEAM_MM - REEL_MM, height / 2, -depth / 2)
    this.group.visible = true
  }

  /** The tape on the rim has the color of the status, also after a change of it. */
  private writeTape(item: BookView) {
    const { size: { thickness, height, depth }, base, lid } = this
    const text = this.atlas.find(item)
    const paper = new Color(bandColors(item).paper)
    for (const part of [base, lid]) {
      part.write([thickness, height, depth], [item.variation / 10_000, 0, tapeOf(item), FREE], paper, text?.isPainted ? text.rect : null, this.picture?.image ? 2 : 1)
    }
  }

  /** A sharper image replaces the picture at once. A film without a picture keeps its label until the reader takes it again (P-119). */
  coversChanged() {
    const { item, picture, parts: { motor } } = this
    if (!item || !picture || (!picture.image && !motor.isHurried)) return
    const image = this.covers.imageOf(item)
    if (!image || image === picture.image) return
    picture.paint(image)
    this.print?.paint(item, picture.canvas)
    motor.redraw()
  }

  private clear() {
    this.covers.hold(null)
    this.item = null
    this.setReading(false)
    this.isWaiting = false
    this.note.clear()
    this.plate.clear()
    this.notePlaces = ''
    this.group.visible = false
    this.materials.poster.value = null
    this.materials.leader.map = blank
    for (const each of [this.picture, this.print]) each?.dispose()
    this.picture = this.print = null
  }

  paintInk = (pages: HTMLElement, ratio: number) => { this.text.paint(pages, ratio) }
  setLayer = (layer: HTMLElement | null) => { this.text.setLayer(layer) }
  setCovered = (isCovered: boolean, isNoteCovered: boolean) => { this.text.setCovered(isCovered, isNoteCovered) }
  showText = (ratio: number) => { this.text.show(ratio) }

  dispose() {
    this.parts.motor.stop(this.step)
    this.clear()
    this.text.forget()
    for (const each of this.own) each.dispose()
    for (const { mesh } of [this.base, this.lid, this.tail]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** One item with the shader of all items. */
interface Single {
  mesh: InstancedMesh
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
  return {
    mesh,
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
