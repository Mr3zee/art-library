import type { BookView } from 'art-library-client'
import { Color, Group, Vector3, type Mesh } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { tokens } from '../../design/design.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { playSound } from '../../sound/player.ts'
import { createTail } from '../books/caseGeometry.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import type { ItemField } from '../books/ItemField.ts'
import type { ItemParts, ItemSize, OpenItem } from '../books/itemKind.ts'
import { rulesOf } from '../books/positions.ts'
import { smooth } from '../books/pose.ts'
import { BEFORE_CRATE_MM } from '../books/shuffle.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { blank } from '../materials/solidMaterial.ts'
import { Spring } from '../springs.ts'
import { planBeside } from './besidePlan.ts'
import { SEAM_MM, WALL_MM } from './canForm.ts'
import { CARD, planCan, type CanPlan } from './canPlan.ts'
import { tapeOf, weightOf } from './canStyle.ts'
import { filmNote } from './filmSheets.ts'
import { cardLift, solidPiece, type HandCan } from './HandCan.ts'
import { LeaderGeometry } from './leaderGeometry.ts'
import { LeaderWay, reelTurn } from './leaderPath.ts'
import { LeaderPicture } from './leaderPicture.ts'
import { FilmRun } from './filmRun.ts'
import { cardOnReel, LEADER_FROM, openCanPose, type OpenCanPose } from './openCanPose.ts'
import { bandColors } from './paintBand.ts'
import { createSingle, type Single } from './singleItem.ts'
import { clearInTurn, READING_Z, TABLE_Z } from '../depths.ts'

/** The depth of the front of the open can and of the card. */
/** The parts of the way: up out of the groove, out of the row, and then to the reader. A can of the crate goes up to its rim first. */
const UP_WAY = 0.12
const UP_WAY_OF_CRATE = 0.24
const OUT_WAY = 0.45
/** The can looks at the reader here, so its lid can go up. */
const OPEN_WAY = 0.95
const QUARTER = Math.PI / 2
/** Below this share, the lid is closed for the eye. The card and the reel are hidden from there on, and only then does the can go back. */
const NEARLY = 0.02
const MOST_PIXELS = 7
/** The strip of the leader hangs this far below the edge of the can, in parts of its thickness. */
const FLAT_SHARE = 0.25

/** The papers are in the can again, and the lid still lies beside it. */
const PAPERS_HOME = 0.4
/** The can goes this far below the edge of the window, in parts of its radius. */
const BELOW = 1.2

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/**
 * The can that the reader took. It goes up out of its groove, comes straight out of its row, and turns its lid to the reader. Then it opens: the
 * lid lies down beside it with the complete poster, the inspection card comes from the reel to the right, and the leader comes out below. It
 * goes back the same way, and the reader can turn it back at each point.
 */
export class OpenCan implements OpenItem {
  readonly group = new Group()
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
  private readonly hand: HandCan
  private readonly tail: Single
  private readonly strip = new LeaderGeometry()
  /** The way of the leader in this window. */
  private film: { key: string; way: LeaderWay } | null = null
  private readonly leader: Mesh
  private print: LeaderPicture | null = null
  private readonly way = new Spring(0, 0.0004, { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 })
  private readonly cover = new Spring(0, 0.0004, { duration: (tokens['motion.open'] / 1000) * 1.7, bounce: 0 })
  /** The leader comes when the lid and the card are out of its way, and it is on the reel again before they come back. */
  private readonly filmRun = new FilmRun()
  /** How far the leader is out while its status changes: the old one goes back onto the reel, and the new one comes. */
  private readonly run = new Spring(1, 0.0008, { duration: tokens['motion.open'] / 1000, bounce: 0 })
  /** 1 while the papers are out. They go back into the can for the light table. */
  private readonly papers = new Spring(1, 0.0008, { duration: tokens['motion.open'] / 1000, bounce: 0 })
  /** From 0 beside the lid to 1 below the window. Only the lid stays for the light table. */
  private readonly gone = new Spring(0, 0.0006, { duration: tokens['motion.open'] / 1000, bounce: 0 })
  private isBeside = false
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

  constructor(parts: ItemParts, own: CanMaterials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField, hand: HandCan) {
    this.parts = parts
    this.materials = own
    this.atlas = atlas
    this.covers = covers
    this.field = field
    this.hand = hand
    this.tail = createSingle(createTail(), parts.materials.ribbon, parts)
    // The strips on the card have the usual shadow, and not the one of a book.
    this.tail.mesh.customDepthMaterial = undefined
    this.leader = solidPiece(this.strip, own.leader)
    // The film lets a little of the light behind it through, so it comes after the things there.
    this.leader.renderOrder = DRAW_ORDER.film
    this.leader.frustumCulled = false
    this.group.add(this.leader)
    this.group.visible = false
    this.later = [...hand.later, this.leader, this.tail.mesh]
  }

  get note() {
    return this.hand.note
  }

  get plate() {
    return this.hand.plate
  }

  /** The note is under its clip again, or the label lies on the card. */
  onPartBack() {
    if (this.isWaiting) this.close()
  }

  get progress(): number {
    return this.way.value
  }

  get awayId(): string | null {
    return this.item?.itemId ?? null
  }

  /** Only the lid is in front of the reader, and the light table can come. */
  get isAside(): boolean {
    return this.isBeside && this.gone.value === 1
  }

  /**
   * The papers go back into the can, and the can leaves the window. Its lid goes beside the place of the light table. With `false`, all of them come back.
   *
   * @returns `false` when a paper on the card must go back first
   */
  makeRoom(isBeside: boolean): boolean {
    if (!this.item || !this.isOpen) return false
    if (isBeside === this.isBeside) return true
    if (isBeside && (this.note.isAway || this.plate.isMoving)) {
      if (this.note.isAway) this.note.putBack(true)
      if (this.plate.isMoving) this.plate.hurry()
      return false
    }
    this.isBeside = isBeside
    if (isBeside) this.setReading(false)
    playSound('ribbon')
    this.parts.motor.start(this.step)
    return true
  }

  /** The parts of the can that come back or go away for the light table. @returns `true` when the can is beside its lid with all its papers */
  private stepBeside(seconds: number): boolean {
    const { papers, gone, isBeside, filmRun } = this
    if (!isBeside && gone.value === 0) papers.aim(1)
    else if (papers.target === 0 || filmRun.isNearlyHome) papers.aim(0)
    gone.aim(Number(isBeside && papers.value === 0))
    for (const spring of [papers, gone]) spring.step(seconds)
    return !isBeside && papers.value === 1 && gone.value === 0
  }

  get openAngle(): number {
    return this.cover.value
  }

  get isShut(): boolean {
    return !this.hand.text.isReading && this.cover.value === 0 && !this.parts.motor.isHurried && !prefersReducedMotion()
  }

  get hasInk(): boolean {
    return this.hand.text.hasInk
  }

  get hasText(): boolean {
    return this.hand.text.hasText
  }

  get solids(): OpenItem['solids'] {
    const { item: book, cover, hand } = this
    if (!book) return { book, parts: [] }
    return { book, parts: hand.solids(cover.value >= 0.0005, openCanPose(cover.value).across === 1) }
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
      this.filmRun.jump(0)
      this.run.jump(1)
      this.papers.jump(1)
      this.gone.jump(0)
      this.isBeside = false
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
    this.run.push(1.4)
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
    this.isOpen = this.isBeside = false
    // A can that didn't leave its row yet goes back at once.
    this.isEntering = this.way.value < OUT_WAY
    this.setReading(false)
    this.parts.motor.start(this.step)
  }

  private setReading(isReading: boolean) {
    if (this.hand.text.isReading === isReading) return
    this.hand.text.isReading = isReading
    this.onRead(isReading)
  }

  private readonly step = (seconds: number): boolean => {
    const { item, way, cover, run, field, papers, gone, filmRun } = this
    if (!item) return false
    const isWhole = this.stepBeside(seconds)
    if (this.isOpen) {
      if (way.value > 0 || field.isPulledFree(item.itemId, false)) way.aim(1)
      if (way.value > OPEN_WAY && cover.target !== 1) {
        cover.aim(1)
        playSound('open', { weight: weightOf(item) })
      }
    } else if (isWhole) {
      // Before the can is completely open, the lid is too near to start before the film is home.
      if (cover.target === 0 || filmRun.isHome || (cover.value > 0.99 && filmRun.isNearlyHome)) cover.aim(0)
      if (this.isEntering) way.aim(0)
      else if (cover.value < NEARLY) {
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
    filmRun.aim(this.isOpen && !this.isBeside && gone.value === 0 && this.cleared >= LEADER_FROM ? 1 : 0)
    filmRun.step(seconds)
    run.step(seconds)
    if (run.target === 0 && run.value < 0.02) {
      if (this.hand.canvas) this.print?.paint(item, this.hand.canvas)
      run.aim(1)
      playSound('ribbon')
    }
    if (this.isOpen && isWhole && cover.value > 0.992 && filmRun.isOut) this.setReading(true)
    if (!this.isOpen && way.target === 0) {
      if (way.value < UP_WAY && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight: weightOf(item) })
      }
      if (way.value < 0.004 && cover.value < 0.004) {
        this.clear()
        this.hand.text.forget()
        way.jump(0)
        field.setAway(null)
        this.onChange()
        this.onReturned(item.itemId)
        return false
      }
    }
    this.place()
    this.onChange()
    return !this.isOpen || !filmRun.isAtRest || [way, cover, run].some((each) => !each.isAtRest || each.target !== 1) || [papers, gone].some((each) => !each.isAtRest || each.value !== each.target) || isWhole === this.isBeside || (this.isBeside && gone.value !== 1)
  }

  /** How far the card is on its way, also when the papers go back for the light table. As the value of `openCanPose`. */
  private get cleared(): number {
    return Math.min(1, Math.max(0, this.cover.value), mix(PAPERS_HOME, 1, this.papers.value))
  }

  /** Moves all parts to their places between the board and the reader. A new size of the window calls it too. */
  readonly place = () => {
    const { item, hand, size, field } = this
    const { can } = hand
    if (!item) return
    const start = field.poseOf(item.itemId)
    if (!start) return
    const plan = planCan(window.innerWidth, window.innerHeight)
    const open = Math.min(1, Math.max(0, this.cover.value))
    // For the light table, the papers go back into the can, and the lid stays open.
    const [lid, pose] = [openCanPose(open), openCanPose(this.cleared)]
    const gone = this.gone.value
    const way = this.way.value
    const place = field.placeOf(item.itemId)
    const { height: diameter, depth, thickness } = size
    const upWay = this.isCrated ? UP_WAY_OF_CRATE : UP_WAY
    const lift = this.isCrated ? Math.max(0, field.crateExit - start.y) : rulesOf(field.kind, place?.position ?? 'standing', size).lift
    const up = smooth(0, upWay, way) * lift
    const near = this.isCrated ? BEFORE_CRATE_MM : field.clearOf(item.itemId)
    const out = smooth(upWay, OUT_WAY, way)
    const turn = smooth(OUT_WAY, 1, way)
    const scale = (2 * plan.can.radius * this.hand.unitAt(READING_Z)) / diameter
    const wide = mix(1, scale, turn)
    // A thick can is flatter there, which the reader can't see from the front.
    const thick = mix(1, Math.min(scale, (READING_Z - TABLE_Z) / thickness), turn)
    can.rotation.set(start.tip * (1 - turn), mix(start.yaw, -QUARTER, turn), start.lean * (1 - turn))
    const front = mix(start.z, Math.max(start.z, near + hand.reach(1, 1)), out)
    // The can grows while it turns, and its back must not go into the shelf again.
    const clear = clearInTurn(near, turn) + hand.reach(thick, wide)
    const target = this.hand.toRoom(plan.can.x, plan.can.y, READING_Z, this.middle)
    const bottom = target.y - (diameter * scale) / 2
    can.position.set(
      mix(start.x - up * Math.tan(start.lean), target.x - (depth * scale) / 2, field.asideAt(turn, start.y + up, bottom)),
      mix(start.y + up, bottom, turn),
      Math.max(mix(front, READING_Z - thickness * thick, turn), turn > 0 ? mix(front, clear, Math.min(1, turn * 8)) : front),
    )
    can.scale.set(thick, wide, wide)
    // The left side of the reader is the front of the can on its board. The lid ends with its back at the level of the floor of the can.
    const beside = (plan.can.x - plan.lid.x) * (diameter / (2 * plan.can.radius))
    const pixels = diameter / (2 * plan.can.radius)
    const [to, down] = [planBeside(window.innerWidth, window.innerHeight, plan.lid).lid, (window.innerHeight - plan.can.y + plan.can.radius * BELOW) * gone]
    can.position.y -= down * hand.unitAt(READING_Z)
    hand.placeLid(lid, beside + (plan.lid.x - to.x) * pixels * gone, (down + (plan.lid.y - to.y) * gone) * pixels)
    hand.showCan(gone < 1)
    can.updateMatrixWorld()
    this.placeCard(plan, pose, thick)
    this.placeLeader(plan)
    const { left, right, bottom: board, top } = place ? field.spaceOf(place) : { left: 0, right: 0, bottom: 0, top: 0 }
    const isInRow = !this.isCrated && place !== undefined && way < OUT_WAY + 0.1 && ((turn === 0 && can.position.z - hand.reach(1, 1) < field.ledgeOf(place).z) || !this.isOpen)
    field.setPulled({
      inRow: isInRow ? { x: left, wantedX: left, lean: 0, wantedLean: 0, thickness: right - left, height: top - board, isFixed: true } : null,
      y: start.y,
      isMoving: !this.way.isAtRest || !this.cover.isAtRest,
    })
  }

  private placeCard(plan: CanPlan, { rise, across }: OpenCanPose, thick: number) {
    const { hand } = this
    const { card } = hand
    // In the closed can, nobody sees the reel and the card.
    hand.reel.visible = card.visible = this.cover.value >= NEARLY && this.gone.value < 1
    if (!card.visible) return
    const { left, top, width, height } = plan.card
    const start = hand.cardStart(this.axis)
    const end = this.hand.toRoom(left + width / 2, top + height / 2, READING_Z, this.middle)
    card.position.lerpVectors(start, end, across)
    card.position.z += cardLift('film', rise, across) * thick
    card.scale.setScalar(plan.unit * this.hand.unitAt(READING_Z) * mix(cardOnReel(plan), 1, across))
    hand.setCardShade(rise > 0)
    hand.placeNote(filmNote(plan))
    card.updateMatrixWorld()
  }

  /** The film goes along its way, and the reel turns with it. */
  private placeLeader(plan: CanPlan) {
    const share = this.filmRun.share * this.run.value
    this.leader.visible = share > 0.002
    if (share <= 0) return
    const { hand: { can: { position, scale }, reel }, size: { thickness, height } } = this
    const key = [window.innerWidth, window.innerHeight, thickness].join()
    const flat = -thickness * FLAT_SHARE
    if (this.film?.key !== key) this.film = { key, way: new LeaderWay(plan, flat, height / 2, SEAM_MM + WALL_MM - thickness) }
    const { way } = this.film
    const edge = position.z + (thickness - SEAM_MM) * scale.x
    way.place(this.hand.unitAt(edge + flat * scale.x), (x, y, depth, target) => this.hand.toRoom(x, y, edge + depth * scale.x, target))
    // At rest, the leader comes out between two spokes.
    reel.rotation.z = reelTurn((1 - share) * way.length, (height / 2) * scale.y)
    if (this.leader.visible) this.strip.lay(way, share * way.length)
  }

  private build(item: BookView) {
    this.item = item
    this.size = this.field.sizeOf(item)
    const { size, covers, hand, materials } = this
    covers.hold(item)
    const plan = planCan(window.innerWidth, window.innerHeight)
    const pixels = Math.min(MOST_PIXELS, ((2 * plan.can.radius) / size.height) * Math.min(2, window.devicePixelRatio))
    hand.build(item, { size, card: CARD, pixels, material: materials.hand })
    hand.plate.start(item.itemId, CARD.height)
    this.group.add(hand.can, hand.card)
    this.writeTape(item)
    this.print = new LeaderPicture(plan.leader.height * Math.min(2, window.devicePixelRatio))
    if (hand.canvas) this.print.paint(item, hand.canvas)
    this.materials.leader.map = this.print.texture
    this.group.visible = true
  }

  /** The tape on the rim has the color of the status, also after a change of it. */
  private writeTape(item: BookView) {
    const text = this.atlas.find(item)
    this.hand.write([item.variation / 10_000, 0, tapeOf(item)], new Color(bandColors(item).paper), text?.isPainted ? text.rect : null)
    this.hand.sticker.write(item, this.size, this.atlas)
  }

  coversChanged() {
    const { item, hand, print } = this
    if (!item || !hand.coversChanged()) return
    // The label of an item without a picture has another paper.
    this.writeTape(item)
    if (hand.canvas) print?.paint(item, hand.canvas)
  }

  lettersChanged(hasNew: HasNewLetter) {
    const { item, hand, print } = this
    const hasOther = hand.lettersChanged(hasNew)
    // The film shows the picture of the lid, and only words of the app beside it.
    if (item && hand.canvas && (hasOther || hasNew())) print?.paint(item, hand.canvas)
  }

  private clear() {
    this.covers.hold(null)
    this.item = null
    this.setReading(false)
    this.isWaiting = false
    this.hand.clear()
    this.group.visible = false
    this.materials.leader.map = blank
    this.print?.dispose()
    this.print = null
  }

  paintInk = (pages: HTMLElement, ratio: number) => { this.hand.text.paint(pages, ratio) }
  setLayer = (layer: HTMLElement | null) => { this.hand.text.setLayer(layer) }
  setCovered = (isCovered: boolean, isNoteCovered: boolean) => { this.hand.text.setCovered(isCovered, isNoteCovered) }
  showText = (ratio: number) => { this.hand.text.show(ratio) }

  dispose() {
    this.parts.motor.stop(this.step)
    if (this.item) this.clear()
    this.strip.dispose()
    this.tail.mesh.geometry.dispose()
    this.tail.mesh.dispose()
  }
}
