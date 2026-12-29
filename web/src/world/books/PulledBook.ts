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
import type { HasNewLetter } from '../hasNewLetter.ts'
import { playSound } from '../../sound/player.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { CameraRig } from '../CameraRig.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { BELOW_HEAD_MM, gutterAt, PULLED_IN_MM, ribbonTraits, type RibbonGround } from './bookForm.ts'
import { createCase, createFootRibbon, createOpenBlock, createOpenRibbon } from './bookGeometry.ts'
import { bookParts, footRibbon, marksOnCase, ribbonAround } from './bookParts.ts'
import { bindingOf, clothColor, ribbonColor, ribbonLength, wearOf, weightOf, wholeRibbon } from './bookStyle.ts'
import { boardOf, OVERHANG_MM } from './caseGeometry.ts'
import { CoverPicture } from './coverPicture.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { ItemField } from './ItemField.ts'
import { cellOf, setItemReach } from './ItemInstances.ts'
import { isGilded } from './paintSpine.ts'
import { smooth, type Pose } from './pose.ts'
import { positionOf } from './positions.ts'
import type { RowBook } from './rowSpace.ts'
import { NOTE_CORNER_MM, noteSheets, signSheet } from './noteShape.ts'
import { Bookplate3D } from './Bookplate3D.ts'
import { FoldedNote, NOTE_LIFT_MM } from './FoldedNote.ts'
import { PageText } from './PageText.ts'
import { BEFORE_CRATE_MM } from './shuffle.ts'
import { createSheet } from './sheetGeometry.ts'
import type { SpineAtlas } from './SpineAtlas.ts'
import { foldOf, pagesOf, READING_Y, readingScale, type Sheet } from './spread.ts'
import { clearInTurn, READING_Z, TABLE_Z } from '../depths.ts'

/** The depth of the pages in front of the reader. */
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
/** The open board goes so far over the fold. */
const JOINT_CLOSED_MM = 0.8
/** The ribbon of an unread book comes out further when the cover is open so far. */
const FALLS_AT = 0.93
/** The cover hides the ribbon in the fold before this. */
const SEEN_AT = 0.03
/** The end of the ribbon hangs from the page when the cover is open so far. Before, it hangs from the foot of the shut book. Both are at one place then. */
const HANGS_FROM_PAGE_AT = 0.35
/** The bow at the foot of a shut book takes this much of the length of its ribbon, and it brings the ribbon so far to the reader. */
const BOW_MM = 1.7
/** The place of the ribbon on the open page. */
const FROM_FOLD_MM = 1
/** The ribbon is glued to the inner side of the spine, so far from its front. */
const GLUED_AT_MM = 0.7
/** There is no board below. */
const NO_BOARD: RibbonGround = { above: 511, front: -250 }
const WHITE = new Color(1, 1, 1)
const RADIANS = Math.PI / 180
/** The depth of the private note between the card and the front of the pocket, and on the page. */
const POCKET_X = -0.5
const PAGE_X = 1.1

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
  /** What the open cover shows: the library card in its pocket, and the note. */
  private readonly lining = new Group()
  private page: Mesh | null = null
  private readonly loose = Array.from({ length: LOOSE_SHEETS }, () => new Group())
  private readonly way = new Spring(0, 0.0004, WAY)
  private readonly cover = new Spring(0, 0.0004, COVER)
  private readonly sway = new Spring(0, 0.002, tokens['motion.ribbon'])
  /** How far the ribbon hangs out, from 0 to 1. Silk doesn't stretch, so it never goes over its length, and only its swing bounces. */
  private readonly drop = new Spring(1, 0.001, { ...tokens['motion.ribbon'], bounce: 0 })
  /** How far the end of the ribbon hangs out below the pages, from 0 to 1. It falls when the reader can see it. */
  private readonly fall = new Spring(0, 0.002, { ...tokens['motion.ribbon-fall'], bounce: 0 })
  private readonly owned: { dispose: () => void }[] = []
  private ribbons: InstancedBufferAttribute[] = []
  private ribbonMeshes: InstancedMesh[] = []
  private tail: Mesh | null = null
  private tailShade: Mesh | null = null
  /** The end of the same ribbon at the foot of the shut book. */
  private foot: Mesh | null = null
  /** The book showed its front on its board, so its ribbon hangs there. */
  private wasFront = false
  private picture: CoverPicture | null = null
  private readonly text: PageText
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
  private readonly axis = new Vector3()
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
    this.note = new FoldedNote(materials, motor)
    this.plate = new Bookplate3D(materials, motor)
    this.text = new PageText(materials, rig, motor, this.note, this.plate)
    this.note.onChange = () => {
      this.onChange()
    }
    this.note.onBack = () => {
      if (this.isWaiting) this.close()
    }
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
    return this.group.localToWorld(new Vector3(book.thicknessMm - boardOf(bindingOf(book), book.thicknessMm), book.heightMm, -foldOf(book)))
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
    const board = boardOf(bindingOf(book), book.thicknessMm)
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
      this.fall.jump(0)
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

  /** The reader touches the ribbon, and it swings. */
  pullRibbon() {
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
    this.text.paint(pages, ratio)
  }

  /** Nobody sees the pages before the cover opens, so their first picture can wait for some frames. */
  get isShut(): boolean {
    return !this.text.isReading && this.cover.value === 0 && !this.motor.isHurried && !prefersReducedMotion()
  }

  /** The memory has a picture of the text of a page. */
  get hasInk(): boolean {
    return this.text.hasInk
  }

  /** The page with the real text, or `null` when it goes away. */
  setLayer(layer: HTMLElement | null) {
    this.text.setLayer(layer)
  }

  /** A paper or the stamp is over the pages, so the 3D scene must have the text. */
  setCovered(isCovered: boolean, isNoteCovered: boolean) {
    this.text.setCovered(isCovered, isNoteCovered)
  }

  /** The 3D scene has the text now, and not the layer. */
  get hasText(): boolean {
    return this.text.hasText
  }

  /**
   * Shows the text or its picture. The engine calls it right before it draws a frame, so both change at the same time.
   *
   * @param ratio pixels of the canvas for one CSS pixel
   */
  showText(ratio: number) {
    this.text.show(ratio)
  }

  private setReading(isReading: boolean) {
    if (this.text.isReading === isReading) return
    this.text.isReading = isReading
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
        this.text.forget()
        this.onReturned(book.itemId)
        return false
      }
    }
    this.place()
    this.fall.aim(this.isOpen && this.opened > FALLS_AT ? 1 : 0)
    const isFalling = this.fall.step(seconds)
    const isDropping = this.drop.step(seconds) || isFalling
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
    // The lights of the room follow the way, so it has to end at its start and not almost there.
    this.way.jump(0)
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
    const own = book.depthMm
    const nearer = distance / (distance - READING_Z)
    // Straight out of the row first, and then to the reader.
    const out = smooth(this.isCrated ? UP_WAY : 0, OUT_WAY, this.way.value)
    // A book of the crate comes up between the other ones first, along its own side.
    const up = this.isCrated ? smooth(0, UP_WAY, this.way.value) * Math.max(0, this.field.crateExit - pose.y) : 0
    const from = { x: pose.x - up * Math.tan(pose.lean), y: pose.y + up }
    const turn = smooth(OUT_WAY, 1, this.way.value)
    const opened = smooth(0, 1, this.opened)
    const scale = readingScale(book, width, height) / nearer
    const fold = foldOf(book)
    const pages = pagesOf(book)
    const board = boardOf(bindingOf(book), book.thicknessMm)
    // The lens moves a near point away from the middle of the view.
    const middle = y + (0.5 - READING_Y) * (height / nearer)
    const { position, rotation } = this.group
    // The open book lies in front of the shelves. A very thick one is flatter there, which the reader can't see from the front.
    const thick = mix(1, Math.min(scale, (READING_Z - TABLE_Z) / (book.thicknessMm - board + liftOf(book))), turn)
    const size = mix(1, scale, turn)
    // A very wide book is narrower on its board, like the drawn one there. It gets its real width while it turns.
    const deep = size * mix(own / book.widthMm, 1, smooth(0, 0.5, turn))
    // The open board rises on the end of the spine, and the book sinks by the same way. So the card on it stays below the stamp and the rubber.
    const lifted = liftOf(book) * smooth(0.35, 0.8, this.opened)
    const place = this.field.placeOf(book.itemId)
    const near = this.isCrated ? BEFORE_CRATE_MM : this.field.clearOf(book.itemId)
    rotation.set((this.start?.tip ?? 0) * (1 - out), mix(pose.yaw, -Math.PI / 2, turn), pose.lean * (1 - turn))
    const reach = this.reach(book.thicknessMm * thick, book.heightMm * size, book.widthMm * deep)
    const front = mix(pose.z, near + reach, out)
    // The book grows while it turns, and its back must not go into the shelf again. A lying one also stands up.
    const clear = clearInTurn(near, turn) + reach
    position.set(
      mix(from.x, x - fold * scale - (pages.width * scale * (1 - opened)) / 2, turn),
      mix(from.y, middle - (book.heightMm * scale) / 2, turn),
      turn > 0 ? Math.max(mix(front, READING_Z - (book.thicknessMm - board + lifted) * thick, turn), clear) : front,
    )
    this.group.scale.set(thick, size, deep)
    this.front.rotation.y = -OPEN_ANGLE * this.opened
    // The board bends the joint and comes to lie on the round end of the spine.
    this.front.position.x = book.thicknessMm - board + lifted
    // The cloth of the joint closes the slit between the board and the pages. Otherwise a line of light goes through the shadow of the book.
    this.front.position.z = -foldOf(book) - JOINT_CLOSED_MM * smooth(0.35, 0.8, this.opened)
    // Nobody sees the papers in a shut book, and each one costs a draw call. Until the cover is about 60 degrees
    // open, its inner side looks away from the reader. The end of the ribbon below the book needs a draw call only up to there.
    for (const inside of [this.page, this.plate.group]) if (inside) inside.visible = this.opened > 0
    this.lining.visible = this.opened >= HANGS_FROM_PAGE_AT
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
      // The ribbon lies in the fold when the cover opens. Its end hangs out over the lower edge of the pages, at the same place as below the shut book.
      const overhang = OVERHANG_MM[bindingOf(book)]
      const onPage = book.heightMm - 2 * overhang - BELOW_HEAD_MM
      const isFromPage = this.opened >= HANGS_FROM_PAGE_AT
      const out = Math.min(this.fall.value, smooth(HANGS_FROM_PAGE_AT, 0.8, this.opened))
      const hangs = overhang - BOW_MM + mix(ribbonLength(book), wholeRibbon(book), Math.max(0, out))
      const length = this.opened < SEEN_AT ? 0 : Math.max(0, this.drop.value) * (isFromPage ? onPage + hangs : onPage - 0.5)
      const sizes = this.tail.geometry.getAttribute('bookSize')
      sizes.setXYZ(0, tokens['size.ribbon'], Math.max(0.1, length), Math.min(0.99, onPage / Math.max(1, length)))
      sizes.needsUpdate = true
      this.tail.visible = length > 1
      if (this.tailShade) this.tailShade.visible = length >= onPage - 1
      this.placeFoot(book, turn, isFromPage)
    }
    this.group.updateMatrixWorld()
    // On its way back, the book keeps its gap free, so no book beside it swings into the gap again.
    const isInRow = !this.isCrated && ((turn === 0 && position.z - reach < (place ? this.field.ledgeOf(place).z : 0)) || (!this.isOpen && this.way.value < OUT_WAY + 0.1))
    this.field.setPulled({
      inRow: isInRow ? this.inRow(book, pose) : null,
      y: pose.y,
      isMoving: this.isMoving,
    })
  }

  /**
   * The end of the ribbon below the shut book. It goes around the corner from the spine to the front while the book turns to the reader, and while the
   * cover opens, it comes to the end of the ribbon on the page.
   */
  private placeFoot(book: BookView, turn: number, isFromPage: boolean) {
    const { foot, tail } = this
    if (!foot || !tail) return
    foot.visible = !isFromPage
    if (isFromPage) return
    const { x, z, angle, deep } = ribbonAround(book, this.wasFront ? 1 : turn)
    const near = smooth(0, HANGS_FROM_PAGE_AT, this.opened)
    foot.position.set(mix(x, tail.position.x - BOW_MM, near), 0, mix(z, tail.position.z, near))
    foot.rotation.y = mix(angle, tail.rotation.y, near)
    foot.scale.z = mix(deep, 1, near)
    const { size, threads } = footRibbon(book)
    const sizes = foot.geometry.getAttribute('bookSize')
    sizes.setX(0, mix(size[0], tokens['size.ribbon'], near))
    sizes.needsUpdate = true
    // It is pulled in on a board with a label, in the crate, and in a stack. In front of the board, it comes out.
    const place = this.isCrated ? undefined : this.field.placeOf(book.itemId)
    const ledge = place && this.field.ledgeOf(place)
    const held = this.isCrated ? PULLED_IN_MM : this.field.ribbonRest(book.itemId)
    const ground = ledge ? { above: this.group.position.y - ledge.y, front: ledge.z } : NO_BOARD
    const traits = foot.geometry.getAttribute('traits')
    const [first, , third] = ribbonTraits(threads, 0, held * (1 - smooth(OUT_WAY, 0.7, this.way.value)), ground)
    traits.setX(0, first)
    traits.setZ(0, third)
    traits.needsUpdate = true
  }

  /** How far the book goes back from its origin, with its rotation of now. @param thickness and the other sizes: how large the book is now */
  private reach(thickness: number, height: number, width: number): number {
    const back = (x: number, y: number, z: number) => Math.max(0, -this.axis.set(x, y, z).applyEuler(this.group.rotation).z)
    return back(thickness, 0, 0) + back(0, height, 0) + back(0, 0, -width)
  }

  /** The space that the book needs in its row. */
  private inRow(book: BookView, pose: Pose): RowBook {
    const place = this.field.placeOf(book.itemId)
    if (place && positionOf(place) !== 'standing') {
      const { left, right, bottom, top } = this.field.spaceOf(place)
      return { x: left, lean: 0, wantedX: left, wantedLean: 0, thickness: right - left, height: top - bottom, isFixed: true }
    }
    const height = book.heightMm + book.depthMm * Math.max(0, Math.sin(this.group.rotation.x))
    return { x: pose.x, lean: pose.lean, wantedX: pose.x, wantedLean: pose.lean, thickness: book.thicknessMm, height, isFixed: true }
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
    const board = boardOf(binding, book.thicknessMm)
    const overhang = OVERHANG_MM[binding]
    const { thicknessMm: thickness, heightMm: height, widthMm: width } = book
    const pages = pagesOf(book)
    const fold = foldOf(book)
    this.text.setSize(pages)

    const pixels = Math.min((spreadPixels(book) * Math.min(2, window.devicePixelRatio)), MAX_COVER_PX / height)
    this.covers.hold(book)
    const picture = new CoverPicture(book, pixels, this.covers.imageOf(book))
    this.picture = picture
    // The picture starts at its upper edge, as the cells of the atlas. `prepareCell` can't read a cell that goes up.
    picture.texture.flipY = false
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
      geometry.setAttribute('coverRect', new InstancedBufferAttribute(new Float32Array([0, 0, 1, 1]), 4))
      geometry.setAttribute('shares', new InstancedBufferAttribute(new Float32Array([picture.image ? 2 : 1, 1, ...marksOnCase(book)]), 4))
      return single(geometry, material, [thickness, height, width], [variation, wearOf(book), isGilded(book) ? 1 : 0, 2])
    }
    group.add(coverPart('without-front'))

    const block = single(createOpenBlock(width - overhang - fold), materials.pages, [thickness - 2 * board - 0.3, height - 2 * overhang, width - overhang - fold], [variation, binding === 'PAPER' ? 1 : 0, 1, 2], WHITE)
    block.position.set(board, overhang, -fold)
    group.add(block)

    const top = thickness - board
    const page: Sheet = { left: 0, top: overhang + 0.7, width: pages.width - overhang - 2.2, height: height - 2 * overhang - 1.4 }
    this.page = this.onPage(createSheet(page, 'left', true), page, top - 0.12, fold)
    group.add(this.page)
    this.loose.forEach((sheet, index) => {
      sheet.clear()
      sheet.position.set(top - 0.1 + index * 0.05, 0, -fold)
      // They show the same text as the page below, so no page is empty while they move.
      const mesh = this.onPage(createSheet({ ...page, width: page.width - index }, 'left', true), page, 0, 0)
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
    this.lining.clear()
    this.front.add(this.lining)
    const endpaper: Sheet = { left: -(pages.width - 3), top: 3, width: pages.width - 3.4, height: height - 6 }
    this.lining.add(this.onCover(createSheet(endpaper, 'right'), endpaper, -0.12, materials.pastedown))
    this.card.clear()
    this.card.add(this.shadeOn(pages.card, -0.24), this.onCover(createSheet(pages.card, 'none', false, pages.card.top + pages.card.height - pages.pocket.top), pages.card, -0.4, materials.card))
    this.lining.add(this.card, this.shadeOn(pages.pocket, -0.5), this.onCover(createSheet(pages.pocket, 'none'), pages.pocket, -0.65))
    if (this.isCrated) {
      const sign = signSheet(pages)
      // The paper of a slip has the light of the open book by night, as the card behind it.
      this.lining.add(this.shadeOn(sign, -0.45), this.onCover(createSheet(sign, 'none'), sign, -0.56, materials.slip))
    }
    // The place of the pages, seen from the open cover.
    const toCover = new Matrix4().makeRotationY(-OPEN_ANGLE).setPosition(top + liftOf(book), 0, -fold).invert()
    if (this.hasNote) {
      const { folded, open } = noteSheets(pages)
      this.note.build({
        folded,
        open,
        start: new Matrix4().makeRotationY(-Math.PI / 2).setPosition(POCKET_X, height - folded.top - folded.height, folded.left),
        end: new Matrix4().makeRotationY(Math.PI / 2).setPosition(top + PAGE_X, height - open.top - 2 * folded.height, -fold - open.left).premultiply(toCover),
        out: new Vector3(0, folded.height - NOTE_CORNER_MM, 0),
        lift: new Vector3(-NOTE_LIFT_MM, 0, 0),
      })
      this.lining.add(this.note.group)
    }
    group.add(this.front)

    this.ribbons = []
    this.tail = this.tailShade = this.foot = null
    this.addSticker(book, single)
    const place = this.field.placeOf(book.itemId)
    this.wasFront = place !== undefined && positionOf(place) === 'face-out'
    const ribbon = ribbonColor(book, new Color())
    if (ribbon) {
      const { size, threads } = footRibbon(book)
      const foot = single(createFootRibbon(), materials.ribbon, size, [...ribbonTraits(threads, 0, 0, NO_BOARD), 2], ribbon)
      const tail = single(createOpenRibbon(tokens['size.ribbon'], fold + FROM_FOLD_MM - GLUED_AT_MM + tokens['size.ribbon'] / 2), materials.ribbon, [tokens['size.ribbon'], height, 0.99], [threads, 0, 0, 2], ribbon)
      // It lies on the slope of the page beside the fold.
      const [near, far] = [gutterAt(FROM_FOLD_MM), gutterAt(FROM_FOLD_MM + tokens['size.ribbon'])]
      tail.rotation.y = Math.PI / 2 - Math.atan((near - far) / tokens['size.ribbon'])
      tail.position.set(top + 0.55 - near, height - overhang, -fold - FROM_FOLD_MM)
      // Its soft shadow on the page, below it everywhere.
      const lies: Sheet = { left: FROM_FOLD_MM + 1.7, top: page.top + BELOW_HEAD_MM, width: tokens['size.ribbon'] - 3.4, height: page.height - 2 - BELOW_HEAD_MM }
      const shade = this.shadeOn(lies, 0)
      shade.rotation.y = tail.rotation.y
      shade.position.x = top + 0.25 - (near + far) / 2
      shade.position.z = -fold - lies.left - lies.width / 2
      this.tailShade = shade
      group.add(foot, shade, tail)
      this.tail = tail
      this.foot = foot
      this.ribbonMeshes = [foot, tail]
      this.ribbons = this.ribbonMeshes.map((mesh) => mesh.geometry.getAttribute('traits') as InstancedBufferAttribute)
    }
    group.visible = true
  }

  /** The sticker with the rating stays on the cover. */
  private addSticker(book: BookView, single: Single) {
    for (const rules of bookParts) {
      const look = rules.printOf ? rules.of(book, sizeOf(book)) : null
      if (!rules.printOf || !look) continue
      const geometry = rules.createGeometry()
      const cell = this.atlas.find(book)
      const rect = cell?.isPainted ? cellOf({ width: book.thicknessMm, height: book.heightMm }, rules.printOf(book), cell.rect) : [0, 0, 0, 0]
      geometry.setAttribute('atlasRect', new InstancedBufferAttribute(new Float32Array(4), 4))
      geometry.setAttribute('coverRect', new InstancedBufferAttribute(new Float32Array(rect), 4))
      geometry.setAttribute('shares', new InstancedBufferAttribute(new Float32Array([cell?.isPainted ? 1 : 0, 0, ...(look.shares ?? [0, 0])]), 4))
      const mesh = single(geometry, rules.materialOf(this.materials), look.size, [...look.traits, 2], look.color)
      mesh.position.set(...look.offset).sub(this.front.position)
      this.front.add(mesh)
    }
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

  /** The letters of some texts came after their pictures. */
  lettersChanged(hasNew: HasNewLetter) {
    this.picture?.lettersChanged(hasNew)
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
    this.tail = this.tailShade = this.foot = null
    for (const each of this.owned.splice(0)) each.dispose()
  }

  dispose() {
    this.motor.stop(this.step)
    this.clear()
    this.text.forget()
  }
}

/** The open cover lies on the end of the spine, so it is this much higher than the pages. */
const liftOf = (book: BookView) => boardOf(bindingOf(book), book.thicknessMm) + (bindingOf(book) === 'LEATHER' ? 0.7 : 0.2)

/** Makes one solid part of the book. */
type Single = (geometry: BufferGeometry, own: Material, size: readonly [number, number, number], traits: readonly number[], tone?: Color) => InstancedMesh

const sizeOf = (book: BookView) => ({ thickness: book.thicknessMm, height: book.heightMm, depth: book.widthMm })

/** CSS pixels for one millimeter of the book in front of the reader. */
function spreadPixels(book: BookView): number {
  return readingScale(book, window.innerWidth, window.innerHeight)
}
