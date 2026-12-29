import type { BookView } from 'art-library-client'
import { Group, Vector3, type Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import type { ItemField } from '../books/ItemField.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import type { ItemParts, OpenItem } from '../books/itemKind.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { READING_Z } from '../depths.ts'
import { Spring, type Motor } from '../springs.ts'
import { planBeside } from './besidePlan.ts'
import { planCan } from './canPlan.ts'
import { HandCan } from './HandCan.ts'
import type { LightTableHost, TableGuest } from './lightTableHost.ts'
import type { PicturePart } from './posterPicture.ts'
import { OpenCan } from './OpenCan.ts'
import { OpenCase } from './OpenCase.ts'

/** The height of the largest picture on the glass of the light table, in its millimeters. */
const PICTURE_HIGH = 186

/** The film can or the travel case in front of the reader. Only one of them is out, and both use the same parts of a can. */
export class OpenFilmItem implements OpenItem, LightTableHost {
  readonly group = new Group()
  readonly later: readonly Mesh[]
  readonly readingPlace = null
  private readonly hand: HandCan
  private readonly can: OpenCan
  private readonly case: OpenCase
  private now: OpenCan | OpenCase
  private readonly motor: Motor
  /** How much of the light of the room is back behind the open thing, for the way of the light table. */
  private readonly light = new Spring(0, 0.004, { duration: tokens['motion.light'] / 1000, bounce: 0 })
  private guest: TableGuest | null = null
  /** The thing goes back to its board when the light table is home. */
  private isClosing = false

  constructor(parts: ItemParts, own: CanMaterials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField) {
    this.hand = new HandCan(parts, own, covers)
    this.can = new OpenCan(parts, own, atlas, covers, field, this.hand)
    this.case = new OpenCase(parts, own, atlas, covers, field, this.hand)
    this.now = this.can
    this.motor = parts.motor
    this.later = [...this.can.later, ...this.case.later]
    this.group.add(this.can.group, this.case.group)
    this.hand.note.onChange = this.hand.plate.onChange = () => { this.now.onChange() }
    this.hand.onPicture = () => { this.guest?.pictureChanged() }
    this.hand.note.onBack = this.hand.plate.onRest = () => { this.now.onPartBack() }
  }

  get host(): LightTableHost {
    return this
  }

  get series() {
    return this.case.series
  }

  set onRead(listener: OpenItem['onRead']) {
    this.can.onRead = this.case.onRead = listener
  }

  set onReturned(listener: OpenItem['onReturned']) {
    this.can.onReturned = this.case.onReturned = listener
  }

  set onChange(listener: OpenItem['onChange']) {
    this.can.onChange = this.case.onChange = listener
  }

  get note() { return this.hand.note }
  get plate() { return this.hand.plate }
  get brightness() { return this.light.value }
  get isAside() { return this.now.isAside }

  /** Makes space for the light table, or takes the usual place again. @returns `false` when a paper must go back first */
  readonly makeRoom = (guest: TableGuest | null): boolean => {
    if (guest) {
      if (!this.guest) this.hand.sharpen(PICTURE_HIGH * this.planTable().table.unit * Math.min(2, window.devicePixelRatio))
      this.guest = guest
      return this.now.makeRoom(true)
    }
    this.guest = null
    const isDone = this.now.makeRoom(false)
    if (this.isClosing) this.close()
    return isDone
  }

  get tablePicture() {
    const { picture } = this.hand
    return picture?.image ? { texture: picture.texture, ratio: picture.ratio } : null
  }

  readonly chooseParts = (poster: PicturePart | null, front: PicturePart | null) => {
    if (this.now === this.case) this.case.chooseParts(poster, front)
    else {
      this.hand.choosePart(poster)
      this.motor.redraw()
    }
  }

  readonly showPicture = (image: HTMLImageElement | null) => {
    this.hand.showPicture(image)
    this.now.coversChanged()
  }

  readonly setBright = (isBright: boolean) => {
    if (this.light.target === Number(isBright)) return
    this.light.aim(Number(isBright))
    this.motor.start(this.stepLight)
  }

  private readonly stepLight = (seconds: number): boolean => this.light.step(seconds)

  readonly planTable = () => {
    const { innerWidth: width, innerHeight: height } = window
    return (this.now === this.case ? this.case.besideNow() : planBeside(width, height, planCan(width, height).lid))
  }

  readonly tablePlace = () => {
    const { table: { x, y, unit } } = this.planTable()
    const { x: right, y: up } = this.hand.toRoom(x, y, READING_Z, new Vector3())
    return { x: right, y: up, scale: unit * this.hand.unitAt(READING_Z), edge: -x / unit }
  }
  get progress() { return this.now.progress }
  get awayId() { return this.now.awayId }
  get openAngle() { return this.now.openAngle }
  get isShut() { return this.now.isShut }
  get hasInk() { return this.now.hasInk }
  get hasText() { return this.now.hasText }
  get solids() { return this.now.solids }

  open(item: BookView) {
    this.isClosing = false
    this.now = item.case ? this.case : this.can
    this.now.open(item)
  }

  readonly place = () => { this.now.place() }

  close() {
    this.isClosing = this.guest !== null
    if (this.guest) this.guest.goHome()
    else this.now.close()
  }

  pullRibbon() { this.now.pullRibbon() }
  coversChanged() { this.now.coversChanged() }
  lettersChanged(hasNew: HasNewLetter) { this.now.lettersChanged(hasNew) }
  paintInk = (pages: HTMLElement, ratio: number) => { this.now.paintInk(pages, ratio) }
  setLayer = (layer: HTMLElement | null) => { this.now.setLayer(layer) }
  setCovered = (isCovered: boolean, isNoteCovered: boolean) => { this.now.setCovered(isCovered, isNoteCovered) }
  showText = (ratio: number) => { this.now.showText(ratio) }

  dispose() {
    this.motor.stop(this.stepLight)
    this.can.dispose()
    this.case.dispose()
    this.hand.dispose()
  }
}
