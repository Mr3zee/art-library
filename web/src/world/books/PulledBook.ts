import type { BookView } from 'art-library-client'
import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { CameraRig } from '../CameraRig.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { HEAD_STIFFNESS, ribbonPlace } from './bookParts.ts'
import { bindingOf, clothColor, drawnWidth, ribbonColor, ribbonLength, wearOf, weightOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, createRibbon, createTail, OVERHANG_MM } from './caseGeometry.ts'
import { CoverPicture } from './coverPicture.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { ItemField } from './ItemField.ts'
import { setItemReach } from './ItemInstances.ts'
import { isGilded } from './paintSpine.ts'
import { smooth, type Pose } from './pose.ts'
import { signSheet } from './noteShape.ts'
import { Bookplate3D } from './Bookplate3D.ts'
import { FoldedNote } from './FoldedNote.ts'
import { InkPicture } from './InkPicture.ts'
import { BEFORE_CRATE_MM, FRONT_MM } from './shuffle.ts'
import { createSheet } from './sheetGeometry.ts'
import type { SpineAtlas } from './SpineAtlas.ts'
import { foldOf, pagesOf, READING_Y, readingScale, type Sheet } from './spread.ts'

/** The depth of the pages in front of the reader. */
const READING_Z = 250
/** The part of the way until the book is out of its row. */
const OUT_WAY = 0.4
/** The part of the way until a book from the crate is over its edge. */
const UP_WAY = 0.24
/** The angle of the open cover. A real one doesn't become fully flat. */
const OPEN_ANGLE = Math.PI * 0.994
/** The way has two parts: out of the shelf, and to the reader. A book in a hand doesn't bounce. */
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 }
const COVER = { duration: tokens['motion.open'] / 1000, bounce: 0 }
const MAX_COVER_PX = 1500
const LOOSE_SHEETS = 3
/** How deep the card is in its pocket before the book is open, in parts of its height. */
const CARD_IN_POCKET = 0.17
/** Only the free end of the ribbon swings, because the ribbon lies along the fold of the open book. */
const TAIL_STIFFNESS = 9
const RADIANS = Math.PI / 180

interface SolidPlace {
  object: Group
  low: [number, number, number]
  high: [number, number, number]
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/**
 * The book that the reader pulled out. Two springs give its place: the way from the board to the reader, and the angle
 * of the cover. The reader can turn back at any point of the way.
 */
export class PulledBook {
  readonly group = new Group()
  /** The open book has only shaders that the closed ones have. */
  readonly later: readonly Mesh[] = []
  private readonly motor: Motor
  private readonly field: ItemField
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly materials: Materials
  private readonly rig: CameraRig
  /** The private note in the pocket of the card. */
  readonly note: FoldedNote
  private hasNote = true
  /** The bookplate on the title page. */
  readonly plate: Bookplate3D
  /** The book goes back when the note is in its pocket again, and the bookplate lies on its page. */
  private isWaiting = false
  private readonly front = new Group()
  private readonly card = new Group()
  private readonly loose = Array.from({ length: LOOSE_SHEETS }, () => new Group())
  private readonly way = new Spring(0, 0.0004, WAY)
  private readonly cover = new Spring(0, 0.0004, COVER)
  private readonly sway = new Spring(0, 0.002, tokens['motion.ribbon'])
  /** How far the ribbon hangs out, from 0 to 1. A pull makes it longer for a moment. */
  private readonly drop = new Spring(1, 0.001, tokens['motion.ribbon'])
  private readonly owned: { dispose: () => void }[] = []
  private ribbons: InstancedBufferAttribute[] = []
  private ribbonMeshes: InstancedMesh[] = []
  private tail: Mesh | null = null
  private picture: CoverPicture | null = null
  private readonly ink: InkPicture
  /** The elements with the real text. */
  private layer: HTMLElement | null = null
  private isCovered = false
  private isNoteCovered = false
  private start: Pose | null = null
  private book: BookView | null = null
  /** The book is from the crate and goes back there. */
  private isCrated = false
  private isOpen = false
  private isCoverMoving = false
  private isLanding = false
  private isMoving = false
  /** The book is on the last part of its way back, straight into its gap. */
  private isEntering = false
  private isReading = false
  private lastX = 0
  private speed = 0
  /** The pages are in front of the reader, or not anymore. */
  onRead: (isReading: boolean) => void = () => undefined
  onReturned: (itemId: string) => void = () => undefined
  onChange: () => void = () => undefined

  constructor(materials: Materials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField, rig: CameraRig, motor: Motor) {
    this.materials = materials
    this.atlas = atlas
    this.covers = covers
    this.field = field
    this.rig = rig
    this.motor = motor
    this.ink = new InkPicture(materials.ink.uInk)
    this.note = new FoldedNote(materials, motor)
    this.note.onChange = () => {
      this.onChange()
    }
    this.note.onBack = () => {
      if (this.isWaiting) this.close()
    }
    this.plate = new Bookplate3D(materials, motor)
    this.plate.onChange = () => {
      this.onChange()
    }
    this.plate.onRest = () => {
      if (this.isWaiting) this.close()
    }
    this.group.rotation.order = 'YZX'
    this.group.visible = false
  }

  /** From 0 on the board to 1 in front of the reader. */
  get progress(): number {
    return this.way.value
  }

  /** The book whose place on its board is empty now, or `null`. */
  get awayId(): string | null {
    return this.book?.itemId ?? null
  }

  get openAngle(): number {
    return this.cover.value
  }

  /** The upper end of the fold in the room, for the tests. */
  get readingPlace(): { x: number; y: number; z: number } | null {
    const { book } = this
    if (!book) return null
    return this.group.localToWorld(new Vector3(book.thicknessMm - BOARD_MM[bindingOf(book)], book.heightMm, -foldOf(book)))
  }

  /** How far the cover is open. It is shut before the book goes into its gap, also when its spring still swings. */
  private get opened(): number {
    return this.cover.value * smooth(OUT_WAY, OUT_WAY + 0.2, this.way.value)
  }

  /** The solid parts of the book, for the collision check of the tests. */
  get solids() {
    const { book, group, front } = this
    if (!book) return { book, parts: [] }
    const { thicknessMm: thickness, heightMm: height, widthMm: width } = book
    if (this.opened < 0.0005) return { book, parts: [{ object: group, low: [0, 0, -width], high: [thickness, height, 0] }] as SolidPlace[] }
    const board = BOARD_MM[bindingOf(book)]
    const parts: SolidPlace[] = [
      { object: group, low: [0, 0, -width], high: [thickness - board, height, 0] },
      { object: front, low: [0, 0, foldOf(book) - width], high: [board, height, 0] },
    ]
    return { book, parts }
  }

  /** @param hasNote the reader can write a private note, so it is in the pocket of the card */
  open(book: BookView, hasNote = true) {
    this.hasNote = hasNote
    this.isWaiting = false
    if (this.book?.itemId !== book.itemId) {
      if (this.book) this.end()
      this.isCrated = this.field.crated(book.itemId) !== undefined
      this.build(book)
      const weight = weightOf(book)
      this.start = { ...(this.field.poseOf(book.itemId) ?? { x: 0, y: 0, z: 0, tip: 0, lean: 0, yaw: 0, size: 1 }) }
      this.field.setAway(book.itemId)
      this.way.jump(0)
      this.cover.jump(0)
      this.sway.jump(0)
      this.way.configure(WAY, weight, tokens['motion.weight'])
      this.cover.configure(COVER, weight, tokens['motion.weight'])
      this.place()
      this.lastX = this.group.position.x
      this.speed = 0
      playSound('slide-out', { weight })
    } else this.update(book)
    this.isOpen = true
    this.isLanding = false
    this.isEntering = false
    this.motor.start(this.step)
  }

  /** The status of the book changed: the old ribbon goes up into the book, and the new one falls out. */
  private update(book: BookView) {
    const before = this.book && ribbonColor(this.book, new Color())
    this.book = book
    const color = ribbonColor(book, new Color())
    if (!color || before?.equals(color)) return
    for (const ribbon of this.ribbonMeshes) {
      ribbon.setColorAt(0, color)
      if (ribbon.instanceColor) ribbon.instanceColor.needsUpdate = true
    }
    this.drop.jump(prefersReducedMotion() ? 1 : 0)
    this.drop.aim(1)
    this.sway.push(tokens['motion.ribbon-angle'] * RADIANS * 10)
    playSound('ribbon')
  }

  /** The reader pulls the ribbon. */
  pullRibbon() {
    this.drop.push(1.6)
    this.sway.push(tokens['motion.ribbon-angle'] * RADIANS * 6)
    playSound('ribbon')
    this.motor.start(this.step)
  }

  close() {
    if (!this.book || !this.isOpen) return
    this.isWaiting = this.note.isAway || this.plate.isMoving
    if (this.isWaiting) {
      if (this.note.isAway) this.note.putBack(true)
      if (this.plate.isMoving) this.plate.hurry()
      return
    }
    this.isOpen = false
    this.isCoverMoving = false
    // A book that didn't leave its row yet goes back at once.
    this.isEntering = this.way.value < OUT_WAY
    this.cover.aim(0)
    this.setReading(false)
    this.motor.start(this.step)
  }

  /**
   * Paints the text of the pages for the 3D scene. The layer with the real text takes its place while the reader reads.
   *
   * @param ratio pixels of the picture for one CSS pixel
   */
  paintInk(pages: HTMLElement, ratio: number) {
    this.ink.paint(pages, ratio)
    // The text of the page covers the picture while the reader reads or writes.
    if (this.materials.ink.uInkShare.value > 0) this.motor.redraw()
  }

  private forgetInk() {
    this.ink.forget()
    this.note.ink.forget()
    this.plate.forgetInk()
  }

  /** Nobody sees the pages before the cover opens, so their first picture can wait for some frames. */
  get isShut(): boolean {
    return !this.isReading && this.cover.value === 0 && !this.motor.isHurried && !prefersReducedMotion()
  }

  /** The memory has a picture of the text of a page. */
  get hasInk(): boolean {
    return this.ink.isPainted || this.note.ink.isPainted
  }

  /** The page with the real text, or `null` when it goes away. */
  setLayer(layer: HTMLElement | null) {
    this.layer = layer
    this.motor.redraw()
  }

  /** A paper or the stamp is over the pages, so the 3D scene must have the text. */
  setCovered(isCovered: boolean, isNoteCovered: boolean) {
    this.isCovered = isCovered
    this.isNoteCovered = isNoteCovered
    this.motor.redraw()
  }

  /** The 3D scene has the text now, and not the layer. */
  get hasText(): boolean {
    return this.materials.ink.uInkShare.value > 0
  }

  /**
   * Shows the text or its picture. The engine calls it right before it draws a frame, so both change at the same time.
   *
   * @param ratio pixels of the canvas for one CSS pixel
   */
  showText(ratio: number) {
    const { uInkShare, uInkPlace } = this.materials.ink
    const isPicture = !this.isReading || this.isCovered
    uInkShare.value = isPicture ? 1 : 0
    const { layer, ink: { place } } = this
    const isAtRest = this.isReading && this.rig.isStill && place?.width === window.innerWidth && place.height === window.innerHeight
    if (isAtRest) {
      const { left, top, width, height } = place.rect
      uInkPlace.value.set(left, place.height - top - height, width, height).multiplyScalar(ratio)
    } else uInkPlace.value.setZ(0)
    const text = String(isPicture)
    if (layer && layer.dataset['picture'] !== text) layer.dataset['picture'] = text
    this.showNote(ratio)
    this.showPlate(ratio)
  }

  /** The same for the print of the bookplate. */
  private showPlate(ratio: number) {
    const { plate, materials: { plateInks } } = this
    const { uInkShare, uInkPlace } = plateInks[0]
    const isPicture = !this.isReading || this.isCovered || plate.isMoving
    uInkShare.value = isPicture ? 1 : 0
    // The two prints have the same place.
    const { place } = plate.inks[0]
    const isAtRest = this.isReading && !plate.isMoving && this.rig.isStill && place?.width === window.innerWidth && place.height === window.innerHeight
    if (isAtRest) {
      const { left, top, width, height } = place.rect
      uInkPlace.value.set(left, place.height - top - height, width, height).multiplyScalar(ratio)
    } else uInkPlace.value.setZ(0)
    const text = String(isPicture)
    if (plate.layer && plate.layer.dataset['picture'] !== text) plate.layer.dataset['picture'] = text
  }

  /** The same for the private note. The open note lies over the pages, so only the rubber on it covers it. */
  private showNote(ratio: number) {
    const { note } = this
    const { uInkShare, uInkPlace } = this.materials.noteInk
    const isPicture = !this.isReading || note.isOnItsWay || (note.isOpen ? this.isNoteCovered : this.isCovered)
    uInkShare.value = isPicture ? 1 : 0
    const { layer, ink: { place } } = note
    const isAtRest = this.isReading && !note.isOnItsWay && this.rig.isStill && place?.width === window.innerWidth && place.height === window.innerHeight
    if (isAtRest) {
      const { left, top, width, height } = place.rect
      uInkPlace.value.set(left, place.height - top - height, width, height).multiplyScalar(ratio)
    } else uInkPlace.value.setZ(0)
    const text = String(isPicture)
    if (layer && layer.dataset['picture'] !== text) layer.dataset['picture'] = text
  }

  private setReading(isReading: boolean) {
    if (this.isReading === isReading) return
    this.isReading = isReading
    this.onRead(isReading)
  }

  private readonly step = (seconds: number): boolean => {
    const { book } = this
    if (!book) return false
    this.isMoving = true
    if (this.isOpen && this.way.target !== 1 && (this.way.value > 0 || this.field.isPulledFree(book.itemId, false))) this.way.aim(1)
    this.way.step(seconds)
    this.cover.step(seconds)
    const weight = weightOf(book)
    if (this.isOpen) {
      if (this.way.value > 0.93 && !this.isCoverMoving) {
        this.isCoverMoving = true
        this.cover.aim(1)
        this.sway.push(tokens['motion.ribbon-angle'] * RADIANS * 12)
        playSound('open', { weight })
        playSound('ribbon', { delay: COVER.duration * 0.8 })
      }
      if (this.isCoverMoving && this.cover.value > 0.992) this.setReading(true)
    } else {
      // It waits in front of its gap until the books beside it made room.
      if (this.isEntering) this.way.aim(0)
      else if (this.cover.value < 0.1) {
        this.way.aim(0)
        if (this.way.value < OUT_WAY + 0.02) {
          this.isEntering = prefersReducedMotion() || this.field.isPulledFree(book.itemId, true)
          if (!this.isEntering) this.way.hold(Math.max(this.way.value, OUT_WAY), 0)
        }
      }
      if (this.way.target === 0 && this.way.value < OUT_WAY * 0.8 && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight })
      }
      if (this.way.target === 0 && this.way.value < 0.004 && this.cover.value < 0.004) {
        this.end()
        this.forgetInk()
        this.onReturned(book.itemId)
        return false
      }
    }
    this.place()
    const isDropping = this.drop.step(seconds)
    const isSwinging = this.swing(seconds) || isDropping
    // The books beside the gap lean into it, and they stand up when the book comes back.
    this.field.setOpenness(this.isOpen ? smooth(OUT_WAY * 0.6, OUT_WAY * 1.6, this.way.value) : 0)
    this.onChange()
    const isAtRest = this.way.isAtRest && this.cover.isAtRest && !isSwinging
    this.isMoving = !isAtRest || (this.isOpen ? this.cover.value < 1 : true)
    if (!this.isMoving) this.place()
    return this.isMoving
  }

  private end() {
    this.clear()
    this.field.setAway(null)
    this.onChange()
  }

  /** Moves the book to its place between the board and the reader. A new size of the window calls it too. */
  readonly place = () => {
    const { book } = this
    if (!book) return
    // While the book is out, its board can scroll.
    const pose = this.field.poseOf(book.itemId) ?? this.start
    if (!pose) return
    const { x, y, width, height, distance } = this.rig.view
    const own = drawnWidth(book)
    const nearer = distance / (distance - READING_Z)
    // Straight out of the row first, and then to the reader.
    const out = smooth(this.isCrated ? UP_WAY : 0, OUT_WAY, this.way.value)
    // A book of the crate comes up between the other ones first, along its own side.
    const up = this.isCrated ? smooth(0, UP_WAY, this.way.value) * Math.max(0, this.field.crateTop - pose.y) : 0
    const from = { x: pose.x - up * Math.tan(pose.lean), y: pose.y + up }
    const turn = smooth(OUT_WAY, 1, this.way.value)
    const opened = smooth(0, 1, this.opened)
    const scale = readingScale(book, width, height) / nearer
    const fold = foldOf(book)
    const pages = pagesOf(book)
    const board = BOARD_MM[bindingOf(book)]
    // The lens moves a near point away from the middle of the view.
    const middle = y + (0.5 - READING_Y) * (height / nearer)
    const { position, rotation } = this.group
    // The open book lies in front of the shelves. A very thick one is flatter there, which the reader can't see from the front.
    const thick = mix(1, Math.min(scale, (READING_Z - BEFORE_CRATE_MM) / (book.thicknessMm - board)), turn)
    const size = mix(1, scale, turn)
    // A very wide book is narrower on its board, like the drawn one there. It gets its real width while it turns.
    const deep = size * mix(own / book.widthMm, 1, smooth(0, 0.5, turn))
    // A book of the cart passes the crate at once.
    const near = this.isCrated || this.field.placeOf(book.itemId)?.area === 'cart' ? BEFORE_CRATE_MM : FRONT_MM
    // The book grows while it turns, and its back must not go into the shelf again.
    const clear = mix(near, BEFORE_CRATE_MM, Math.min(1, turn * 8)) + deep * book.widthMm * Math.cos((Math.PI / 2) * turn)
    const front = pose.z + out * (near + own - pose.z)
    position.set(
      mix(from.x, x - fold * scale - (pages.width * scale * (1 - opened)) / 2, turn),
      mix(from.y, middle - (book.heightMm * scale) / 2, turn),
      Math.max(mix(front, READING_Z - (book.thicknessMm - board) * thick, turn), turn > 0 ? front + (clear - front) * Math.min(1, turn * 8) : 0),
    )
    rotation.set((this.start?.tip ?? 0) * (1 - out), (-Math.PI / 2) * turn, pose.lean * (1 - turn))
    this.group.scale.set(thick, size, deep)
    this.front.rotation.y = -OPEN_ANGLE * this.opened
    // The cover takes some pages with it. They fall back, the last one first.
    this.loose.forEach((sheet, index) => {
      const rise = Math.sin(Math.PI * smooth(0.08 + index * 0.05, 0.96 - index * 0.1, this.opened))
      sheet.rotation.y = -tokens['motion.pages-angle'] * RADIANS * (1 - index * 0.24) * rise
      sheet.visible = rise > 0.01
    })
    // The plate is on the upper one of them.
    this.plate.group.rotation.y = this.loose[0]?.rotation.y ?? 0
    // The card comes out of its pocket when the cover is open.
    this.card.position.y = -pages.card.height * CARD_IN_POCKET * (1 - smooth(0.62, 1, this.opened))
    if (this.tail) {
      const length = smooth(0.55, 1, this.opened) * Math.max(0, this.drop.value)
      this.tail.scale.y = Math.max(0.001, length)
      this.tail.visible = length > 0.01
    }
    this.group.updateMatrixWorld()
    // On its way back, the book keeps its gap free, so no book beside it swings into the gap again.
    const isInRow = !this.isCrated && ((turn === 0 && position.z - own < 0) || (!this.isOpen && this.way.value < OUT_WAY + 0.1))
    this.field.setPulled({
      inRow: isInRow ? { x: pose.x, lean: pose.lean, wantedX: pose.x, wantedLean: pose.lean, thickness: book.thicknessMm, height: book.heightMm + own * Math.max(0, Math.sin(rotation.x)), isFixed: true } : null,
      y: pose.y,
      isMoving: this.isMoving,
    })
  }

  /** The ribbons are pendulums: the motion of the book swings them, and they come to rest late. */
  private swing(seconds: number): boolean {
    const { x } = this.group.position
    const speed = (x - this.lastX) / Math.max(seconds, 1 / 240)
    this.lastX = x
    const change = speed - this.speed
    this.speed = speed
    if (Math.abs(change) > 0.5) this.sway.push(-change * 0.004)
    const isMoving = this.sway.step(seconds)
    const value = Math.max(-0.6, Math.min(0.6, this.sway.value))
    for (const traits of this.ribbons) {
      traits.setY(0, value)
      traits.needsUpdate = true
    }
    return isMoving
  }

  private build(book: BookView) {
    this.book = book
    const { materials, group } = this
    const binding = bindingOf(book)
    const board = BOARD_MM[binding]
    const overhang = OVERHANG_MM[binding]
    const { thicknessMm: thickness, heightMm: height, widthMm: width } = book
    const pages = pagesOf(book)
    const fold = foldOf(book)
    materials.ink.uInkSize.value = [pages.width, pages.height]

    const pixels = Math.min((spreadPixels(book) * Math.min(2, window.devicePixelRatio)), MAX_COVER_PX / height)
    this.covers.hold(book)
    const picture = new CoverPicture(book, pixels, this.covers.imageOf(book))
    this.picture = picture
    const material = materials.createOwnCover(binding, { value: picture.texture })
    this.owned.push(picture, material)

    const color = clothColor(book, new Color())
    const cell = this.atlas.find(book)
    const variation = book.variation / 10_000
    const single = (geometry: BufferGeometry, own: Material, size: readonly [number, number, number], traits: readonly number[], tone = color) => {
      const mesh = new InstancedMesh(geometry, own, 1)
      mesh.setMatrixAt(0, new Matrix4())
      mesh.setColorAt(0, tone)
      const [sizes, ownTraits] = [new InstancedBufferAttribute(new Float32Array(size), 3), new InstancedBufferAttribute(new Float32Array(traits), 4)]
      geometry.setAttribute('bookSize', sizes)
      geometry.setAttribute('traits', ownTraits)
      setItemReach(mesh, sizes, ownTraits, materials.book)
      mesh.customDepthMaterial = materials.bookShadow
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.renderOrder = DRAW_ORDER.openBook
      this.owned.push(mesh, geometry)
      return mesh
    }
    const coverPart = (part: 'without-front' | 'front') => {
      const geometry = createCase(binding, part)
      geometry.setAttribute('atlasRect', new InstancedBufferAttribute(new Float32Array(cell?.isPainted ? cell.rect : [0, 0, 0, 0]), 4))
      geometry.setAttribute('coverRect', new InstancedBufferAttribute(new Float32Array([0, 1, 1, -1]), 4))
      geometry.setAttribute('shares', new InstancedBufferAttribute(new Float32Array([1, 1]), 2))
      return single(geometry, material, [thickness, height, width], [variation, wearOf(book), isGilded(book) ? 1 : 0, 2])
    }
    group.add(coverPart('without-front'))

    const block = single(createPages(), materials.pages, [thickness - 2 * board - 0.3, height - 2 * overhang, width - overhang - fold], [variation, 0, 0, 2])
    block.position.set(board, overhang, -fold)
    group.add(block)

    const top = thickness - board
    const page: Sheet = { left: 0, top: overhang + 0.7, width: pages.width - overhang - 2.2, height: height - 2 * overhang - 1.4 }
    group.add(this.onPage(createSheet(page, 'left'), page, top - 0.12, fold))
    this.loose.forEach((sheet, index) => {
      sheet.clear()
      sheet.position.set(top - 0.1 + index * 0.05, 0, -fold)
      // They show the same text as the page below, so no page is empty while they move.
      const mesh = this.onPage(createSheet({ ...page, width: page.width - index }, 'left'), page, 0, 0)
      mesh.castShadow = true
      sheet.add(mesh)
      group.add(sheet)
    })

    this.plate.group.position.set(top, 0, -fold)
    this.plate.start(book.itemId, height)
    group.add(this.plate.group)

    const front = coverPart('front')
    front.position.set(-top, 0, fold)
    this.front.clear()
    this.front.position.set(top, 0, -fold)
    this.front.add(front)
    const endpaper: Sheet = { left: -(pages.width - 3), top: 3, width: pages.width - 3.4, height: height - 6 }
    this.front.add(this.onCover(createSheet(endpaper, 'right'), endpaper, -0.12, materials.pastedown))
    this.card.clear()
    this.card.add(this.shadeOn(pages.card, -0.24), this.onCover(createSheet(pages.card, 'none'), pages.card, -0.4, materials.card))
    this.front.add(this.card, this.shadeOn(pages.pocket, -0.5), this.onCover(createSheet(pages.pocket, 'none'), pages.pocket, -0.65))
    if (this.isCrated) {
      const sign = signSheet(pages)
      this.front.add(this.shadeOn(sign, -0.45), this.onCover(createSheet(sign, 'none'), sign, -0.56, materials.pastedown))
    }
    // The place of the pages, seen from the open cover.
    const toCover = new Matrix4().makeRotationY(-OPEN_ANGLE).setPosition(top, 0, -fold).invert()
    if (this.hasNote) {
      this.note.build(pages, height, toCover, top, fold)
      this.front.add(this.note.group)
    }
    group.add(this.front)

    const ribbon = ribbonColor(book, new Color())
    this.ribbons = []
    this.tail = null
    if (ribbon) {
      const ribbonWidth = Math.min(tokens['size.ribbon'], thickness * 0.5)
      const head = single(createRibbon(), materials.ribbon, [ribbonWidth, ribbonLength(book), 1], [HEAD_STIFFNESS, 0, 0, 2], ribbon)
      head.position.set(ribbonPlace(book), height, 0)
      // It is flat. A curl would go through the page.
      const tail = single(createTail(), materials.ribbon, [tokens['size.ribbon'], height + tokens['size.ribbon-drop'], 0], [TAIL_STIFFNESS, 0, 0, 2], ribbon)
      tail.rotation.y = Math.PI / 2
      tail.position.set(top + 0.5, height - overhang, -fold - 1.4)
      group.add(head, tail)
      this.tail = tail
      this.ribbonMeshes = [head, tail]
      this.ribbons = this.ribbonMeshes.map((mesh) => mesh.geometry.getAttribute('traits') as InstancedBufferAttribute)
    }
    group.visible = true
  }

  /** Puts a sheet on the block of the pages. */
  private onPage(geometry: BufferGeometry, sheet: Sheet, x: number, fold: number): Mesh {
    const mesh = this.paper(geometry)
    mesh.rotation.y = Math.PI / 2
    mesh.position.set(x, (this.book?.heightMm ?? 0) - sheet.top - sheet.height, -fold - sheet.left)
    return mesh
  }

  /** Puts a sheet on the inner side of the front cover. Its left edge is far from the fold. */
  private onCover(geometry: BufferGeometry, sheet: Sheet, x: number, material: Material = this.materials.endpaper): Mesh {
    const mesh = this.paper(geometry, material)
    mesh.rotation.y = -Math.PI / 2
    mesh.position.set(x, (this.book?.heightMm ?? 0) - sheet.top - sheet.height, sheet.left)
    return mesh
  }

  /** The soft contact shadow around a sheet on the cover. */
  private shadeOn(sheet: Sheet, x: number): Mesh {
    const edge = 3.4
    const size = { width: sheet.width + 2 * edge, height: sheet.height + 2 * edge }
    const geometry = new PlaneGeometry(size.width, size.height)
    this.owned.push(geometry)
    const mesh = new Mesh(geometry, this.materials.shade)
    mesh.rotation.y = -Math.PI / 2
    mesh.position.set(x, (this.book?.heightMm ?? 0) - sheet.top - sheet.height / 2 - 1, sheet.left + sheet.width / 2)
    return mesh
  }

  private paper(geometry: BufferGeometry, material: Material = this.materials.endpaper): Mesh {
    this.owned.push(geometry)
    const mesh = new Mesh(geometry, material)
    mesh.receiveShadow = true
    mesh.renderOrder = DRAW_ORDER.openBook
    return mesh
  }

  /**
   * A cover arrived in the memory. A sharper image replaces the picture at once. A book that the reader has without a
   * picture keeps its title until the reader takes it again, except behind the shutter.
   */
  coversChanged() {
    const { book, picture } = this
    if (!book || !picture || (!picture.image && !this.motor.isHurried)) return
    const image = this.covers.imageOf(book)
    if (!image || image === picture.image) return
    picture.paint(image)
    this.motor.redraw()
  }

  private clear() {
    this.covers.hold(null)
    this.book = null
    this.picture = null
    this.start = null
    this.isCoverMoving = false
    this.setReading(false)
    this.isWaiting = false
    this.note.clear()
    this.plate.clear()
    this.group.clear()
    this.group.visible = false
    this.ribbons = []
    this.ribbonMeshes = []
    this.tail = null
    for (const each of this.owned.splice(0)) each.dispose()
  }

  dispose() {
    this.motor.stop(this.step)
    this.clear()
    this.forgetInk()
  }
}

/** CSS pixels for one millimeter of the book in front of the reader. */
function spreadPixels(book: BookView): number {
  return readingScale(book, window.innerWidth, window.innerHeight)
}
