import type { BookView } from 'art-library-client'
import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, Vector3, type BufferGeometry, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import type { ItemField } from '../books/ItemField.ts'
import type { ItemParts, ItemSize, OpenItem } from '../books/itemKind.ts'
import { textsOf } from '../books/textFit.ts'
import { smooth, type Pose } from '../books/pose.ts'
import { BEFORE_CRATE_MM } from '../books/shuffle.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { blank } from '../materials/solidMaterial.ts'
import { castFrom } from '../objects/plainShadow.ts'
import { GRAIN_TILE, SolidBuilder } from '../objects/SolidBuilder.ts'
import { PictureParts } from '../PictureParts.ts'
import { Spring } from '../springs.ts'
import { tapeOf, weightOf } from './canStyle.ts'
import { SERIES_NOTE } from './filmSheets.ts'
import { planSeriesBeside, toBeside } from './besidePlan.ts'
import { CaseTags } from './caseTags.ts'
import { cardLift, part, solidPiece, type HandCan } from './HandCan.ts'
import { HandSticker } from './handSticker.ts'
import { openCanPose } from './openCanPose.ts'
import { bandColors } from './paintBand.ts'
import { paintCase } from './paintCase.ts'
import { StripPicture, TIP } from './paintStrip.ts'
import { rectOfPart, rectOnFront, type PicturePart } from './posterPicture.ts'
import { punchedPrint, type StripPrint } from './stripPunch.ts'
import { canLabel, firstOut } from './seriesPrint.ts'
import { t } from '../../texts/texts.ts'
import { posterOnRim, SeasonCans, type CanPrint } from './seasonCans.ts'
import { CAN_IN_CASE, CANS_OF_CASE, cansInCase, caseOfCan, LID_FRONT_MM, planBetween, planSeries, SEASON_CAN, SERIES_CARD, shapeOf, slotOf, wholeWidth, type SeriesPlan } from './seriesPlan.ts'
import { createSingle, FREE, type Single } from './singleItem.ts'
import { foldStrip, StripGeometry } from './stripGeometry.ts'
import { farthestRun, planStrip, rowPlace, runTo, STRAP_END, STRIP_HEIGHT, STRIP_PLACE, type StripPlan } from './stripPlan.ts'
import { FRONT_WALL_MM, frontRatioAt, frontTrait, panelSize, TRAY } from './travelCaseForm.ts'
import { CASE_ORDER, createFrontWall, createOpenCase, createTravelCase } from './travelCaseGeometry.ts'
import { clearInTurn, READING_Z, TABLE_Z } from '../depths.ts'

/** The depth of the strip and of the cards. */
/** The first part of the way is straight out of the row. A case of the crate goes up to its rim first. */
const OUT_WAY = 0.45
const UP_WAY_OF_CRATE = 0.24
const { top: STRIP_TOP_MM, left: STRIP_SIDE_MM, sides: STRIP_SIDES_MM } = STRIP_PLACE
/** A part is at its end when it is nearer than this, and the next part starts. */
const NEARLY = 0.02
/** The most time of the punch in one frame, in seconds. A slow frame doesn't skip its holes. */
const LONGEST_FRAME = 0.1
/** The bytes of one part of the pictures in the case, with one pixel for one. A frame of its way also sends the places of the items, 0.26 MB. */
const CASE_PART_BYTES = 1_000_000
/** The leather bar at the free end of the strip. */
const BAR = { width: 7, height: 196, depth: 5 } as const
/** The card of a season passes this far in front of the strip. The bar and its arrow are behind it. */
const BEFORE_BAR_MM = BAR.depth + 3
const ROD_RADIUS = 1.5

/** The bar around its own middle. Its edges have a bevel, and the texture has its real size on it. */
const createBar = () => new SolidBuilder().block({ x: -BAR.width / 2, y: -BAR.height / 2, z: -BAR.depth / 2, ...BAR, bevel: 0.8, grain: 'y', seed: 5 }).build()
const QUARTER = Math.PI / 2
/** While the front wall falls, the case comes forward to its lid, and both meet at the hinge. The lid goes up to the barrel by `up`. */
const HINGE_WAY = { from: 0.5, up: 2, air: 0.6 } as const
const MOST_PIXELS = 7
/** The lid in front of the lift loses at most this share of its depth. The reader looks at its front, so nobody sees the difference. */
const MOST_FLAT = 0.8
const PRINT_PIXELS = 3
/** On the reel, the card is smaller, so its corners stay in the can. */
const ON_REEL = 0.8

const mix = (from: number, to: number, share: number) => from + (to - from) * share
const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** Which card is in front of the reader. */
export type SeriesCard = 'season' | 'series' | null

/** What the papers of the open series want to see. */
export interface SeriesShown {
  print: StripPrint
  cans: readonly CanPrint[]
  /** The index of the season whose can is out. */
  out: number
  card: SeriesCard
}

/** What is at rest in front of the reader. */
export interface SeriesStill {
  strip: boolean
  card: SeriesCard
  /** No card is on the table or on its way. */
  isTableFree: boolean
}

/** The part of an open series that only its papers use. */
export interface SeriesOnTable {
  show: (shown: SeriesShown) => void
  /** The layer with the buttons over the rows. It gets the run of the rows as `--run`, in CSS pixels. */
  attach: (layer: HTMLElement | null) => void
  /** Moves the rows by a number of CSS pixels. */
  run: (pixels: number) => void
  /** Runs the rows until the one of this season is in view. */
  reveal: (index: number) => void
  /** The papers hear when a part is at rest. @returns stops it */
  listen: (onStill: (still: SeriesStill) => void) => () => void
}

/** One case of a series. A folded one has the cans of all of them, and they become separate in front of the reader. */
interface CaseInHand {
  /** What its front says. */
  view: BookView
  /** Its place in the room, or `null` when it comes from the folded one. */
  home: string | null
  cans: number
  label: string
}

/** The place of a case on its way. Its origin is the lower left front edge. */
interface CasePose { x: number; y: number; z: number; yaw: number; wide: number; high: number; deep: number }

/** While two cases change places, the one that comes passes this far in front of the other one. */
const PASS_MM = 330

type SpringName = 'way' | 'wall' | 'out' | 'strip' | 'cover' | 'whole' | 'room' | 'swap' | 'gone'

/** The end of the strap: cloth with a cut point, which bends to the reader. Its free end is at the left. */
function createStrapEnd(): BufferGeometry {
  const cloth = new BoxGeometry(STRAP_END.width, STRAP_END.height, 0.9, 16)
  const place = cloth.getAttribute('position')
  for (let index = 0; index < place.count; index++) {
    const fromEnd = place.getX(index) + STRAP_END.width / 2
    place.setY(index, place.getY(index) * Math.min(1, 0.3 + fromEnd / 6))
    place.setZ(index, place.getZ(index) + Math.max(0, 16 - fromEnd) ** 2 / 140)
  }
  // The weave has its real size.
  const uv = cloth.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, (uv.getX(index) * STRAP_END.width) / GRAIN_TILE.length, (uv.getY(index) * STRAP_END.height) / GRAIN_TILE.width)
  cloth.computeVertexNormals()
  return cloth
}

/**
 * The travel case that the reader took. It slides out of its row and comes to the reader. Its front wall falls down and is the lid, the can of a
 * season comes out to the right, and the strip goes out sideways over the lid. Everything goes back in the other order.
 */
export class OpenCase implements OpenItem {
  readonly group = new Group()
  readonly later: readonly Mesh[]
  onRead: OpenItem['onRead'] = () => undefined
  onReturned: OpenItem['onReturned'] = () => undefined
  onChange: OpenItem['onChange'] = () => undefined
  readonly readingPlace = null
  readonly series: SeriesOnTable
  private onStill: (still: SeriesStill) => void = () => undefined
  private readonly parts: ItemParts
  private readonly materials: CanMaterials
  private readonly atlas: SpineAtlas
  private readonly covers: CoverShelf
  private readonly field: ItemField
  private readonly hand: HandCan
  /** The ratings on the fronts of the open case and of the closed one beside it. */
  private readonly stickers: readonly [HandSticker, HandSticker]
  private readonly box = new Group()
  private readonly wall = new Group()
  private readonly table = new Group()
  /** The strip with its bars and its strap, in the lid. Nobody sees it in the shut case. */
  private readonly papers = new Group()
  private readonly body: Single
  private readonly front: Single
  /** The other case of a long series. It is closed and shows its short side. */
  private readonly beside = new Group()
  private readonly closed: Single
  private readonly tags: CaseTags
  private cases: readonly CaseInHand[] = []
  /** The index of the open case, and of the one beside it. */
  private active = 0
  private other = 0
  /** The seasons of all cases. */
  private all = 1
  private readonly cans: SeasonCans
  private readonly paper = new StripGeometry()
  private readonly face: Mesh
  private readonly back: Mesh
  private readonly bars: readonly [left: Mesh, right: Mesh]
  private readonly rods: readonly [top: Mesh, bottom: Mesh]
  private readonly tips: readonly [left: Mesh, right: Mesh]
  private readonly strapEnd: Mesh
  private readonly springs: Record<SpringName, Spring>
  /** The upper edge of the rows, and the place of the orange tips, in millimeters. */
  private readonly run: Spring
  private readonly tip: Spring
  /** Sends the pictures in the case while it is shut, see `sendPictures`. */
  private readonly sending: PictureParts
  /** The frame of the last part: a slow frame has several steps, and it sends one part. */
  private sentAt = -1
  private picture: StripPicture | null = null
  private pictureKey = ''
  private item: BookView | null = null
  /** The print of a case that was folded on its board. */
  private print: CanvasTexture | null = null
  /** The case that has this print. */
  private printedCase = 0
  private size: ItemSize = { thickness: 0, height: 0, depth: 0 }
  /** The width on the board, where a wide case can be folded. */
  private folded = 0
  private shown: SeriesShown | null = null
  private layer: HTMLElement | null = null
  /** The index of the can in the hand. */
  private current = 0
  private card: SeriesCard = null
  private isCrated = false
  private isOpen = false
  /** The light table is out, or it comes: the case is shut and has its place beside the table, and one can stays with it. */
  private isBeside = false
  /** The part of the poster on the front, or `null` for the usual one. */
  private frontPart: PicturePart | null = null
  private isWaitingForNote = false
  private isEntering = false
  private isLanding = false
  private isReading = false
  /** The print before the last change, and the time since then: the holes come one after the other. */
  private punch: { from: StripPrint; seconds: number } | null = null
  private still: SeriesStill = { strip: false, card: null, isTableFree: true }
  private readonly axis = new Vector3()
  private readonly middle = new Vector3()

  constructor(parts: ItemParts, own: CanMaterials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField, hand: HandCan) {
    this.parts = parts
    this.materials = own
    this.atlas = atlas
    this.covers = covers
    this.field = field
    this.hand = hand
    this.body = createSingle(createOpenCase(), own.caseHand, parts)
    this.front = createSingle(createFrontWall(), own.caseHand, parts)
    this.closed = createSingle(createTravelCase(), own.case, parts)
    // As on the shelf, see `PartOfKind.shadow`.
    castFrom(this.closed.mesh, CASE_ORDER.cast, CASE_ORDER.seen)
    this.stickers = [new HandSticker(parts), new HandSticker(parts)]
    this.tags = new CaseTags(own.tag)
    this.beside.add(this.closed.mesh, this.stickers[1].mesh, this.tags.meshes[1])
    this.beside.visible = false
    this.cans = new SeasonCans(own.season, own.seasonPrint, parts)
    this.sending = new PictureParts(parts.renderer)
    this.face = solidPiece(this.paper, own.strip)
    this.back = solidPiece(this.paper, own.stripBack, false)
    this.face.frustumCulled = this.back.frustumCulled = false
    const bar = () => solidPiece(createBar(), own.leather)
    const rod = () => solidPiece(new CylinderGeometry(ROD_RADIUS, ROD_RADIUS, 1, 10).rotateZ(QUARTER), own.clip)
    const tip = (side: 1 | -1) => solidPiece(createTip(side), own.tip)
    this.bars = [bar(), bar()]
    this.rods = [rod(), rod()]
    this.tips = [tip(1), tip(-1)]
    this.strapEnd = solidPiece(createStrapEnd(), own.strap)
    this.papers.add(this.face, this.back, ...this.bars, ...this.rods, ...this.tips, this.strapEnd)
    this.table.add(this.papers)
    // The inner side of the front wall is its back, so the strip has its upper edge at the hinge.
    this.table.rotation.x = Math.PI
    this.wall.add(this.front.mesh, this.table)
    this.box.add(this.body.mesh, this.stickers[0].mesh, this.cans.mesh, this.tags.meshes[0])
    this.group.add(this.box, this.wall, this.beside)
    this.group.visible = false
    this.later = [this.body.mesh, this.front.mesh, this.closed.mesh, ...this.stickers.map(({ mesh }) => mesh), this.tags.meshes[0], this.cans.mesh, this.face, this.back, this.strapEnd]
    const open = tokens['motion.open'] / 1000
    const spring = (seconds: number) => new Spring(0, 0.0004, { duration: seconds, bounce: 0 })
    this.springs = {
      way: spring((tokens['motion.turn'] / 1000) * 1.3),
      wall: spring(open),
      out: spring(open * 1.1),
      strip: spring(open * 1.3),
      cover: spring(open * 1.7),
      whole: spring(open),
      room: spring(open * 0.8),
      swap: spring(open * 2),
      gone: spring(open * 1.5),
    }
    this.run = new Spring(0, 0.02, tokens['motion.shelf'])
    this.tip = new Spring(0, 0.02, tokens['motion.shelf'])
    this.series = {
      show: (shown) => { this.show(shown) },
      attach: (layer) => {
        this.layer = layer
        this.placeLayer()
      },
      run: (pixels) => { this.runBy(pixels) },
      reveal: (index) => {
        if (!this.picture) return
        this.run.aim(runTo(this.picture.plan, index, this.run.target))
        this.parts.motor.start(this.step)
      },
      listen: (onStill) => {
        this.onStill = onStill
        return () => { this.onStill = () => undefined }
      },
    }
  }

  get note() {
    return this.hand.note
  }

  get progress(): number {
    return this.springs.way.value
  }

  get awayId(): string | null {
    return this.item?.itemId ?? null
  }

  /** The shut case and one can are at their places, and the light table can come. */
  get isAside(): boolean {
    return this.isBeside && this.springs.gone.value === 1
  }

  /**
   * The strip and the card go back, the case shuts, and it goes with one can beside the place of the light table. With `false`, all of them come back.
   *
   * @returns `false` when the note must go back first
   */
  makeRoom(isBeside: boolean): boolean {
    if (!this.item || !this.isOpen) return false
    if (isBeside === this.isBeside) return true
    if (isBeside && this.note.isAway) {
      this.note.putBack(true)
      return false
    }
    this.isBeside = isBeside
    if (isBeside) this.setReading(false)
    this.writeCase(this.item)
    this.parts.motor.start(this.step)
    return true
  }

  get openAngle(): number {
    return this.springs.wall.value
  }

  get isShut(): boolean {
    return !this.isReading && this.springs.wall.value === 0 && !this.parts.motor.isHurried && !prefersReducedMotion()
  }

  get hasInk(): boolean {
    return this.hand.text.hasInk
  }

  get hasText(): boolean {
    return this.hand.text.hasText
  }

  /** The note is under its clip again. */
  onPartBack() {
    if (this.isWaitingForNote) this.close()
    else if (this.item) this.parts.motor.start(this.step)
  }

  get solids(): OpenItem['solids'] {
    const { item: book, box, wall, table, hand, size: { thickness, height, depth }, springs } = this
    if (!book) return { book, parts: [] }
    const besideWidth = this.widthOf(this.other)
    const beside = this.beside.visible ? [part(this.beside, [0, 0, -depth], [besideWidth, height, 0])] : []
    if (springs.wall.value < 0.0005) return { book, parts: [part(box, [0, 0, -depth], [thickness, height, 0]), ...beside] }
    const { left, right } = this.ends
    return {
      book,
      parts: [
        ...beside,
        part(box, [0, 0, -depth], [thickness, height, -CAN_IN_CASE.front]),
        part(wall, [0, 0, -4], [thickness, height, 0]),
        ...(springs.strip.value > 0.1 ? [part(table, [left, -STRIP_TOP_MM - STRIP_HEIGHT, LID_FRONT_MM], [right, -STRIP_TOP_MM, LID_FRONT_MM + 0.2])] : []),
        ...(springs.out.value > 0.5 ? hand.solids(springs.cover.value >= 0.0005, this.isCardOnTable) : []),
      ],
    }
  }

  private ends = { left: 0, right: 0 }

  /** The cases of the series, and the one with the can that comes out first. */
  private findCases(item: BookView) {
    const own = item.case
    const views = [item, ...this.field.places.filter(({ book }) => book.ownerId === item.itemId && book.caseNumber > 0).map(({ book }) => book).sort((a, b) => a.caseNumber - b.caseNumber)]
    const isApart = own !== null && own !== undefined && own.count > 1 && !own.isFolded
    const cans = isApart ? views.flatMap((view) => view.case?.cans ?? []) : own?.cans ?? []
    this.all = Math.max(1, cans.length)
    this.cases = Array.from({ length: caseOfCan(this.all - 1) + 1 }, (_, index) => {
      const view = (isApart ? views[index] : undefined) ?? item
      const inside = cans.slice(index * CANS_OF_CASE, (index + 1) * CANS_OF_CASE)
      const [from, to] = [inside[0], inside.findLast(({ number }) => number !== 0)].map((can) => canLabel(can?.number))
      return { view, home: isApart || index === 0 ? view.itemId : null, cans: inside.length, label: from === to || !from || !to ? t('series.season', { number: from ?? '' }) : t('series.seasons.range', { from, to }) }
    })
    const first = caseOfCan(firstOut(cans))
    const isHere = ({ home }: CaseInHand) => home !== null && this.field.isInView(home)
    // The case of this season can be on a board that isn't in the view. Then the one in the view opens, and both change their places.
    this.active = this.cases.some(isHere) && !isHere(this.cases[first] ?? { home: null } as CaseInHand) ? this.cases.findIndex(isHere) : first
    this.other = this.cases.length < 2 ? this.active : this.active === 0 ? 1 : this.active - 1
  }

  /** The item on the board whose place the open case has. */
  private home(item: BookView): BookView {
    const { view, home } = this.cases[this.active] ?? {}
    return home && view ? view : item
  }

  private get isCardOnTable(): boolean {
    return this.springs.whole.value === 1 || openCanPose(this.springs.cover.value).across === 1
  }

  /** The width of a case in front of the reader. */
  private widthOf(index: number): number {
    return wholeWidth(cansInCase(this.all, index))
  }

  open(item: BookView) {
    this.isWaitingForNote = false
    if (this.item?.itemId !== item.itemId) {
      if (this.item) this.clear()
      this.item = item
      this.findCases(item)
      this.size = this.field.sizeOf(this.home(item))
      this.folded = this.size.thickness
      this.isCrated = this.field.crated(item.itemId) !== undefined
      this.build(item)
      this.field.setAway(this.home(item).itemId)
      this.field.setAwayWith(this.cases.flatMap(({ home }, index) => (home !== null && index === this.other && index !== this.active ? [home] : [])))
      for (const each of Object.values(this.springs)) each.jump(0)
      this.isBeside = false
      this.frontPart = null
      this.run.jump(0)
      this.place()
      playSound('slide-out', { weight: weightOf(item) })
    } else {
      this.item = item
      this.writeCase(item)
    }
    this.isOpen = true
    this.isLanding = this.isEntering = false
    // The papers of a crated series are there before the case starts.
    const { shown } = this
    if (shown && !this.table.visible) {
      this.shown = null
      this.show(shown)
    }
    this.parts.motor.start(this.step)
  }

  /** The reader pulls the loose end of the strap. */
  pullRibbon() {
    this.springs.strip.push(-0.4)
    playSound('ribbon')
    this.parts.motor.start(this.step)
  }

  close() {
    if (!this.item || !this.isOpen) return
    this.isWaitingForNote = this.note.isAway
    if (this.isWaitingForNote) {
      this.note.putBack(true)
      return
    }
    this.isOpen = this.isBeside = false
    this.isEntering = this.springs.way.value < OUT_WAY
    this.setReading(false)
    this.parts.motor.start(this.step)
  }

  private show(shown: SeriesShown) {
    const { item, shown: before } = this
    this.punch = before && { from: this.printNow(before).print, seconds: 0 }
    this.shown = shown
    if (!item) return
    if (!before) {
      this.current = shown.out
      this.buildCans(item, shown)
      const plan = this.stripPlan()
      this.run.jump(runTo(plan, shown.out, 0))
      this.tip.jump(rowPlace(plan, shown.out).top)
    } else {
      this.cans.paint(item, this.inActive(shown.cans))
      if (shown.print.current !== before.print.current) {
        const plan = this.stripPlan()
        this.run.aim(runTo(plan, shown.print.current, this.run.target))
        this.tip.aim(rowPlace(plan, shown.print.current).top)
      }
    }
    this.paintStrip()
    this.parts.motor.start(this.step)
    this.parts.motor.redraw()
  }

  private runBy(pixels: number) {
    const { picture } = this
    if (!picture) return
    const { scale } = this.planNow(1)
    const target = Math.max(0, Math.min(farthestRun(picture.plan), this.run.target + pixels / scale))
    if (target === this.run.target) return
    this.run.aim(target)
    this.parts.motor.start(this.step)
  }

  private setReading(isReading: boolean) {
    if (this.isReading === isReading) return
    this.isReading = isReading
    this.onRead(isReading)
  }

  /** The strip, the print of the cans, and the poster. The shut case hides all of them. */
  private get inside(): Texture[] {
    return [this.picture?.texture, this.cans.picture, this.hand.picture?.texture].filter((picture) => picture !== null && picture !== undefined)
  }

  /** The front wall can open. Beside the light table, the poster is in the view, so it goes to the graphics card as each other picture does. */
  private get hasPictures(): boolean {
    const { springs: { wall, out, gone }, isBeside } = this
    return wall.value > 0 || out.value > 0 || gone.value > 0 || isBeside || this.sending.areThere(this.inside)
  }

  /**
   * Sends the next part of the pictures in the shut case. All of them together have 3.4 MB in a usual window, too much for the frame in which the front wall
   * starts to open. The way of the case has about 55 frames, and the pictures need 5 of them. With two pixels for one, a part is
   * twice as large, and they need about 13.
   */
  private sendPictures() {
    const { sending, parts: { motor } } = this
    if (!this.isOpen || !this.shown || this.hasPictures) return
    // Nobody sees a hidden room.
    if (motor.isHurried) sending.finish(this.inside)
    else if (this.sentAt !== motor.frame) sending.sendNext(this.inside, CASE_PART_BYTES * Math.min(2, window.devicePixelRatio))
    this.sentAt = motor.frame
  }

  /** Each motion waits for the one before it, in the order of the table in `docs/media-rooms.md`. */
  private aimAll(item: BookView) {
    const { springs: { way, wall, out, strip, cover, whole, room, swap }, field, shown, isOpen } = this
    const isAt = (spring: Spring, goal: 0 | 1) => Math.abs(spring.value - goal) < NEARLY
    const card = isOpen ? shown?.card ?? null : null
    const wanted = shown?.out ?? this.current
    const isOther = wanted !== this.current
    const home = this.home(item).itemId
    /** The season is in another case: this one closes, and the two change their places. */
    const isInOther = isOpen && caseOfCan(wanted) !== this.active
    if (isInOther) {
      if (!isAt(cover, 0) || !isAt(whole, 0)) {
        if (!this.note.isAway) {
          cover.aim(0)
          whole.aim(0)
        }
        return
      }
      room.aim(0)
      if (strip.target !== 0) playSound('paper')
      strip.aim(0)
      if (isAt(strip, 0)) out.aim(0)
      if (isAt(strip, 0) && isAt(out, 0)) wall.aim(0)
      if (!isAt(wall, 0) || !isAt(way, 1)) return
      if (swap.target !== 1) {
        this.setOther(caseOfCan(wanted))
        swap.aim(1)
        playSound('slide-out', { weight: weightOf(item) })
      }
      if (swap.value > 0.9996) this.exchange(item, wanted)
      return
    }
    if (isOpen) {
      // With reduced motion, the way has no frames for the pictures, so the case waits for its papers and for them on its board.
      const isWaiting = way.value === 0 && prefersReducedMotion() && !(shown && this.hasPictures)
      if (!isWaiting && (way.value > 0 || field.isPulledFree(home, false))) way.aim(1)
      // The papers say which can comes out, so the case waits for them. The parts of a picture that isn't complete are empty.
      if (isAt(way, 1) && shown && wall.target !== 1 && this.hasPictures) {
        wall.aim(1)
        playSound('open', { weight: weightOf(item) })
      }
    }
    if (this.aimBeside(item, isAt, !isOther)) return
    // A card goes back before another one comes.
    const isCardAway = !this.note.isAway
    if (card !== 'season' || isOther) { if (isCardAway) cover.aim(0) } else if (isAt(out, 1) && isAt(room, 1) && isAt(whole, 0)) cover.aim(1)
    if (card !== 'series') { if (isCardAway) whole.aim(0) } else if (isAt(strip, 1) && isAt(room, 1) && isAt(cover, 0)) whole.aim(1)
    const isTableFree = isAt(cover, 0) && isAt(whole, 0)
    room.aim(card || !isTableFree ? 1 : 0)
    if (cover.target === 1) this.card = 'season'
    else if (whole.target === 1) this.card = 'series'
    if (isOpen) {
      if (isOther) {
        if (isAt(cover, 0)) out.aim(0)
        if (isAt(out, 0) && isAt(cover, 0)) {
          this.current = wanted
          this.buildHand(item)
        }
      } else if (isAt(wall, 1)) {
        if (out.target !== 1) playSound('slide-out', { weight: 0.3 })
        out.aim(1)
      }
      if (!isOther && isAt(out, 1) && isAt(wall, 1) && strip.target !== 1) {
        strip.aim(1)
        playSound('paper')
      }
      return
    }
    if (isTableFree && isAt(room, 0)) {
      if (strip.target !== 0) playSound('paper')
      strip.aim(0)
    }
    // The can stayed out beside the table, and it goes only into an open case.
    if (!isAt(out, 0) && wall.target === 0) wall.aim(1)
    if (isTableFree && isAt(strip, 0) && (isAt(wall, 1) || isAt(out, 0))) out.aim(0)
    if (isAt(out, 0) && isAt(strip, 0)) wall.aim(0)
    if (this.isEntering) way.aim(0)
    else if (isAt(wall, 0)) {
      way.aim(0)
      // It waits in front of its gap until the items beside it made room.
      if (way.value < OUT_WAY + 0.02) {
        this.isEntering = field.isPulledFree(home, true)
        if (!this.isEntering) way.hold(Math.max(way.value, OUT_WAY), 0)
      }
    }
  }

  /** The way to the place beside the light table and back. @param isCanOut the can of the right season is in the hand @returns `true` while the case isn't at its usual place */
  private aimBeside(item: BookView, isAt: (spring: Spring, goal: 0 | 1) => boolean, isCanOut: boolean): boolean {
    const { springs: { wall, out, strip, cover, whole, room, gone }, isBeside } = this
    if (!isBeside) {
      gone.aim(0)
      return gone.value > 0
    }
    if (!isCanOut || !isAt(out, 1)) return false
    cover.aim(0)
    whole.aim(0)
    if (!isAt(cover, 0) || !isAt(whole, 0)) return true
    room.aim(0)
    if (strip.target !== 0) playSound('paper')
    strip.aim(0)
    if (!isAt(strip, 0) || !isAt(room, 0)) return true
    if (wall.target !== 0) playSound('put-back', { weight: weightOf(item) })
    wall.aim(0)
    gone.aim(Number(wall.value === 0))
    return true
  }

  private readonly step = (seconds: number): boolean => {
    const { item, springs, run, tip, field } = this
    if (!item) return false
    this.sendPictures()
    this.aimAll(item)
    if (this.punch) this.punch.seconds += Math.min(seconds, LONGEST_FRAME)
    for (const each of Object.values(springs)) each.step(seconds)
    run.step(seconds)
    tip.step(seconds)
    // With reduced motion, each part is at its place at once, and the next one still has to start.
    this.aimAll(item)
    const { way, wall, strip, cover, whole, room } = springs
    if (!this.isOpen && way.target === 0) {
      if (way.value < 0.12 && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight: weightOf(item) })
      }
      if (way.value < 0.004 && wall.value < 0.004) {
        this.clear()
        this.hand.text.forget()
        way.jump(0)
        field.setAwayWith([])
        field.setAway(null)
        this.onChange()
        this.onReturned(item.itemId)
        return false
      }
    }
    const isStripOut = this.isOpen && strip.value > 0.992 && strip.target === 1
    this.hand.text.isReading = isStripOut && room.value > 0.995 && (cover.value > 0.992 || whole.value > 0.992)
    this.tellStill({ strip: isStripOut, card: this.hand.text.isReading ? this.card : null, isTableFree: cover.value === 0 && whole.value === 0 })
    if (isStripOut) this.setReading(true)
    this.place()
    this.onChange()
    const isAtRest = [...Object.values(springs), run, tip].every((each) => each.isAtRest)
    const isWhole = this.shown !== null && this.shown.out === this.current && (this.isBeside ? springs.gone.value === 1 : strip.target === 1)
    if (this.shown && this.printNow(this.shown).isAtEnd) this.punch = null
    return !this.isOpen || !isWhole || !isAtRest || way.target !== 1 || this.punch !== null
  }

  /** With more than two cases, only the open one and one beside it are in front of the reader. */
  private setOther(index: number) {
    const { item } = this
    if (!item || index === this.other) return
    this.other = index
    this.writeOther(item)
  }

  /** Both cases are closed, and each is at the place of the other one. From now on, the parts that open belong to the other case. */
  private exchange(item: BookView, wanted: number) {
    ;[this.active, this.other] = [this.other, this.active]
    this.springs.swap.jump(0)
    this.current = wanted
    this.size = { ...this.size, thickness: this.widthOf(this.active) }
    this.writeCase(item)
    this.writeOther(item)
    if (this.shown) this.buildCans(item, this.shown)
    this.pictureKey = ''
    this.paintStrip()
    const plan = this.stripPlan()
    this.run.jump(runTo(plan, wanted, 0))
    this.tip.jump(rowPlace(plan, wanted).top)
  }

  private tellStill(still: SeriesStill) {
    const { still: before } = this
    if (before.strip === still.strip && before.card === still.card && before.isTableFree === still.isTableFree) return
    this.still = still
    this.onStill(still)
  }

  private planNow(share: number): SeriesPlan {
    const plan = (index: number, isCardOut: boolean) => planSeries(window.innerWidth, window.innerHeight, shapeOf(this.all, index * CANS_OF_CASE), isCardOut)
    const { swap } = this.springs
    const own = plan(this.active, false)
    return swap.value > 0 ? planBetween(own, plan(this.other, false), swap.value) : planBetween(own, plan(this.active, true), share)
  }

  /** The places beside the light table. */
  besideNow() {
    return planSeriesBeside(window.innerWidth, window.innerHeight, this.widthOf(this.active), this.planNow(0).scale)
  }

  /** Moves all parts to their places between the board and the reader. A new size of the window calls it too. */
  readonly place = () => {
    const { item, box, wall, size, field, springs, hand } = this
    if (!item) return
    const home = this.home(item)
    this.paintStrip()
    const open = this.planNow(springs.room.value)
    const plan = springs.gone.value > 0 ? toBeside(open, this.besideNow(), clamp(springs.gone.value)) : open
    const start = this.startOf(home.itemId, plan)
    if (!start) return
    const way = springs.way.value
    const place = field.placeOf(home.itemId)
    const width = mix(this.folded, this.widthOf(this.active), smooth(OUT_WAY, 1, way))
    if (width !== size.thickness) {
      this.size = { ...size, thickness: width }
      this.writeCase(item)
    }
    const { thickness, height, depth } = this.size
    const upWay = this.isCrated ? UP_WAY_OF_CRATE : 0
    const up = this.isCrated ? smooth(0, upWay, way) * (Math.max(0, field.crateExit - start.y) + thickness * Math.sin(Math.abs(start.lean))) : 0
    const near = this.isCrated ? BEFORE_CRATE_MM : field.clearOf(home.itemId)
    const out = smooth(upWay, OUT_WAY, way)
    const turn = smooth(OUT_WAY, 1, way)
    const level = this.levelOf(plan)
    const scale = plan.scale * this.hand.unitAt(level)
    const wide = mix(1, scale, turn)
    // The hinge is behind the strip, which has its place at the reading depth.
    const front = level - LID_FRONT_MM * scale
    const deep = mix(1, Math.min(scale, (front - TABLE_Z) / depth), turn)
    const target = this.hand.toRoom(plan.hinge.left, plan.hinge.top, level, this.middle)
    const before = mix(start.z, Math.max(start.z, near + depth), out)
    // A case that shows its front on the board turns its edge to the reader.
    const yaw = start.yaw * (1 - turn)
    box.rotation.set(start.tip * (1 - turn), yaw, start.lean * (1 - turn), 'YZX')
    box.position.set(
      mix(start.x - up * Math.tan(start.lean), target.x, field.asideAt(turn, start.y + up, target.y)),
      mix(start.y + up, target.y, turn),
      Math.max(mix(before, front, turn), turn > 0 && turn < 1 ? mix(before, clearInTurn(near, turn) + depth * deep, Math.min(1, turn * 8)) : -Infinity),
    )
    box.scale.set(wide, wide, deep)
    if (this.cases.length > 1) this.placeOther(plan, out, turn, scale, front, near)
    box.updateMatrixWorld()
    const fall = springs.wall.value
    this.cans.mesh.visible = this.shown !== null && fall > 0
    this.papers.visible = fall > 0
    wall.position.copy(box.position)
    wall.rotation.set(box.rotation.x + clamp(fall) * Math.PI, box.rotation.y, box.rotation.z, 'YZX')
    wall.scale.set(wide, wide, mix(deep, wide, Math.min(1, fall * 4)))
    const joined = smooth(HINGE_WAY.from, 1, clamp(fall))
    const forward = joined * (FRONT_WALL_MM * deep - HINGE_WAY.air * wide)
    box.position.z += forward
    wall.position.y += joined * HINGE_WAY.up * wide
    // The lid hangs in front of the lift with its crank. When the crank needs the space, the lid is flatter, and its front stays at its place.
    const flat = smooth(0.5, 1, clamp(fall)) * Math.min(Math.max(0, field.counterFront - front), LID_FRONT_MM * wide * MOST_FLAT)
    wall.position.z += flat
    wall.scale.z -= flat / LID_FRONT_MM
    // The strip keeps its place on the window.
    this.table.position.y = joined * HINGE_WAY.up
    box.updateMatrixWorld()
    // The strip stays folded in the lid while the case goes beside the light table.
    if (this.shown) this.placeStrip(open)
    wall.updateMatrixWorld()
    this.placeHand(plan, scale, front + forward, deep)
    this.placeCard(plan)
    hand.can.updateMatrixWorld()
    const { left, right, bottom, top } = place ? field.spaceOf(place) : { left: 0, right: 0, bottom: 0, top: 0 }
    const isInRow = !this.isCrated && place !== undefined && field.isInView(home.itemId) && way < OUT_WAY + 0.1 && ((turn === 0 && box.position.z - depth < field.ledgeOf(place).z) || !this.isOpen)
    field.setPulled({
      inRow: isInRow ? { x: left, wantedX: left, lean: 0, wantedLean: 0, thickness: right - left, height: Math.min(top - bottom, height), isFixed: true } : null,
      y: start.y,
      isMoving: !springs.way.isAtRest || !springs.wall.isAtRest,
    })
  }

  /** The depth of the strip and the front of the case. */
  private levelOf({ scale, behind }: SeriesPlan): number {
    return READING_Z - behind * scale * this.hand.unitAt(READING_Z)
  }

  /** Where the open case comes from: its board, or the right edge of the window when its board isn't in the view. The closed one beside it has the left edge. */
  private startOf(itemId: string, plan: SeriesPlan): Pick<Pose, 'x' | 'y' | 'z' | 'yaw' | 'tip' | 'lean'> | null {
    const { field, size } = this
    if (field.isInView(itemId)) return field.poseOf(itemId)
    const level = this.levelOf(plan)
    const { x, y } = this.hand.toRoom(window.innerWidth + 30, plan.hinge.top, level, this.axis)
    return { x, y, z: TABLE_Z + size.depth, yaw: 0, tip: 0, lean: 0 }
  }

  /** The closed case at the left side. It comes with the open one, and both change their places for a season of the other one. */
  private placeOther(plan: SeriesPlan, out: number, turn: number, scale: number, front: number, near: number) {
    const { beside, box, size: { depth }, field, cases, active, other, springs: { swap }, tags } = this
    const { home } = cases[other] ?? {}
    const from = home && field.isInView(home) ? field.poseOf(home) : null
    const [ownWidth, width] = [this.widthOf(active), this.widthOf(other)]
    const place = plan.other
    beside.visible = place !== null && (from !== null || turn > 0)
    if (!place || !beside.visible) return
    const thin = (wide: number) => Math.min(scale, (front - TABLE_Z) / wide)
    const low = this.hand.toRoom(place.left, place.top + place.height, this.levelOf(plan), this.axis)
    /** The short side of a case looks to the reader. Its depth goes to the right. */
    const side = (wide: number): CasePose => ({ x: low.x, y: low.y, z: front - wide * thin(wide), yaw: -QUARTER, wide: thin(wide), high: scale, deep: scale })
    const own: CasePose = { x: box.position.x, y: box.position.y, z: box.position.z, yaw: box.rotation.y, wide: box.scale.x, high: box.scale.y, deep: box.scale.z }
    const share = swap.value
    if (share > 0) {
      const opened = { ...own, deep: Math.min(scale, (front - TABLE_Z) / depth), z: front, yaw: 0 }
      const pass = smooth(0, 0.24, share) * (1 - smooth(0.76, 1, share)) * PASS_MM
      this.setPose(box, opened, side(ownWidth), smooth(0.2, 0.72, share), smooth(0.02, 0.6, share), depth, 0)
      this.setPose(beside, side(width), opened, smooth(0.24, 0.76, share), smooth(0.24, 0.78, share), depth, pass)
      box.updateMatrixWorld()
    } else if (from && turn < 1) {
      const straight: CasePose = { x: from.x, y: from.y, z: mix(from.z, Math.max(from.z, near + depth), out), yaw: from.yaw, wide: 1, high: 1, deep: 1 }
      // It is above the open one on the board or below it, or beside it. So it goes behind it to the left side.
      this.setPose(beside, straight, side(width), turn, turn, depth, 0, field.asideAt(turn, from.y, low.y))
    } else {
      // The board of this case isn't in the view, so it comes over the left edge of the window. The floor is at the lower edge.
      const end = side(width)
      const outside = this.hand.toRoom(-place.width - 40, place.top, this.levelOf(plan), this.middle).x
      this.setPose(beside, { ...end, x: outside }, end, smooth(0.1, 1, turn), 1, depth, 0)
    }
    beside.updateMatrixWorld()
    const isReadable = turn > 0.35
    tags.place(tags.meshes[0], this.size.thickness, depth, isReadable)
    tags.place(tags.meshes[1], width, depth, isReadable)
  }

  /** @param way the share of the way @param turn the share of the turn @param pass how far it goes in front of the other case @param aside the share of the way to the side */
  private setPose(group: Group, from: CasePose, to: CasePose, way: number, turn: number, depth: number, pass: number, aside = way) {
    const yaw = mix(from.yaw, to.yaw, turn)
    const deep = mix(from.deep, to.deep, turn)
    // While it turns, its rear edge stays in front of the veil.
    const least = way > 0 || turn > 0 ? TABLE_Z + depth * deep * Math.cos(yaw) * Math.min(1, 6 * Math.max(way, turn)) : -Infinity
    group.rotation.set(0, yaw, 0, 'YZX')
    group.position.set(mix(from.x, to.x, aside), mix(from.y, to.y, way), Math.max(mix(from.z, to.z, way), least) + pass)
    group.scale.set(mix(from.wide, to.wide, turn), mix(from.high, to.high, way), deep)
  }

  /** The can comes straight out of its place in the case, and then it turns its lid to the reader and goes to the right. */
  private placeHand(plan: SeriesPlan, scale: number, front: number, deep: number) {
    const { hand, box, springs } = this
    const { can } = hand
    const way = clamp(springs.out.value)
    can.visible = this.shown !== null && springs.out.value > 0
    this.cans.hide(can.visible ? this.current % CANS_OF_CASE : null)
    if (!can.visible) return
    const { thickness, height, depth } = SEASON_CAN
    const forward = smooth(0, 0.42, way)
    const turn = smooth(0.36, 0.9, way)
    const back = smooth(0.8, 1, way)
    const away = this.hand.toRoom(plan.can.x, plan.can.y, this.levelOf(plan), this.axis)
    const long = mix(deep, scale, turn)
    can.rotation.set(0, -QUARTER * turn, 0)
    can.scale.set(scale, scale, long)
    const inCase = { x: box.position.x + slotOf(this.current % CANS_OF_CASE, cansInCase(this.all, caseOfCan(this.current))) * scale, y: box.position.y + CAN_IN_CASE.foot * scale, z: box.position.z - CAN_IN_CASE.front * deep }
    const goal = { x: away.x - (depth * scale) / 2, y: away.y - (height * scale) / 2, z: this.levelOf(plan) - (LID_FRONT_MM + thickness) * scale }
    // While it passes the cans beside it, its back stays in front of the case.
    const free = front + 3 + Math.cos(-QUARTER * turn) * depth * long
    can.position.set(mix(inCase.x, goal.x, turn), mix(inCase.y, goal.y, turn), mix(mix(inCase.z, free, forward), goal.z, back))
    can.updateMatrixWorld()
    const pose = openCanPose(clamp(springs.cover.value))
    // The can leaves with the lid nearly on it, and nothing may show at its sides then.
    hand.reel.visible = springs.cover.value >= NEARLY
    // A positive way is the left side of the reader.
    const beside = (plan.can.x - plan.lid.x) * (height / (2 * plan.can.radius))
    hand.placeLid(plan.isLidOnCase ? { ...pose, down: 0 } : pose, beside)
  }

  private placeCard(plan: SeriesPlan) {
    const { hand, springs: { cover, whole } } = this
    const { card } = hand
    const { rise, across } = openCanPose(clamp(cover.value))
    card.visible = cover.value >= NEARLY || whole.value > 0
    if (!card.visible) return
    const { left, top, width, height } = plan.card
    const scale = plan.unit * this.hand.unitAt(READING_Z)
    const ground = this.levelOf(plan)
    const mm = plan.scale * this.hand.unitAt(ground)
    // The card of a season comes out of its can, so it passes in front of the leather bar. The card of the series comes out from behind the strip.
    // A card over the case is at the depth of the other papers.
    const level = plan.isCardBeside ? ground + (cover.value > 0 ? BEFORE_BAR_MM : -0.3) * mm : READING_Z
    const levelUnit = plan.unit * this.hand.unitAt(level)
    const end = this.hand.toRoom(left + width / 2, top + height / 2, level, this.middle)
    if (cover.value > 0) {
      const start = hand.cardStart(this.axis)
      const small = Math.min(1, (plan.can.radius * ON_REEL) / (Math.hypot(SERIES_CARD.width, SERIES_CARD.height) / 2) / plan.unit)
      card.position.set(mix(start.x, end.x, across), mix(start.y, end.y, across), mix(start.z + cardLift('season', rise, across) * mm, level, across))
      card.scale.setScalar(mix(scale * small, levelUnit, across))
      hand.setCardShade(rise > 0)
    } else {
      const out = clamp(whole.value)
      const start = this.hand.toRoom(plan.strip.left + plan.strip.width - width / 2 - 12 * plan.scale, plan.strip.top + height / 2, ground, this.axis)
      const isAbove = !plan.isCardBeside
      const up = smooth(0, isAbove ? 0.8 : 1, out)
      card.position.set(mix(start.x, end.x, isAbove ? smooth(0.5, 1, out) : out), mix(start.y, end.y, up), mix(ground - 0.3 * mm, level, isAbove ? smooth(0.8, 1, out) : out))
      card.scale.setScalar(mix(scale, levelUnit, isAbove ? smooth(0.8, 1, out) : out))
      hand.setCardShade(out > 0.9)
    }
    hand.placeNote(SERIES_NOTE)
    card.updateMatrixWorld()
  }

  /** The strip in the lid: folded, on its way over the rods, or out. */
  private placeStrip(plan: SeriesPlan) {
    const { picture, springs, size: { thickness }, bars, rods, tips, strapEnd } = this
    if (!picture) return
    const { plan: strip } = picture
    const out = clamp(springs.strip.value)
    const folds = foldsOf(plan, thickness)
    // It lies in the tray, and goes up over the edge of the lid before it goes to the side.
    const z = mix(LID_FRONT_MM - TRAY.depth + 0.3, LID_FRONT_MM, smooth(0, 0.08, out))
    const whole = strip.head + strip.rowsHeight
    const bottom = STRIP_TOP_MM + STRIP_HEIGHT
    const ends = (this.ends = this.paper.lay(folds, out, [
      { top: STRIP_TOP_MM, bottom: STRIP_TOP_MM + strip.head, from: 0, to: strip.head / whole },
      { top: STRIP_TOP_MM + strip.head, bottom, from: (strip.head + this.run.value) / whole, to: (strip.head + this.run.value + strip.viewHeight) / whole },
    ], z))
    const middle = -STRIP_TOP_MM - STRIP_HEIGHT / 2
    const isTwoSided = folds.fixed > 0
    bars[0].visible = isTwoSided
    bars[0].position.set(ends.left - BAR.width / 2 + 2, middle, z + BAR.depth / 2)
    bars[1].position.set(ends.right - BAR.width / 2, middle, z + BAR.depth / 2)
    const long = Math.max(1, ends.right - ends.left)
    rods.forEach((rod, index) => {
      rod.scale.set(long, 1, 1)
      rod.position.set((ends.left + ends.right) / 2, index === 0 ? -STRIP_TOP_MM + ROD_RADIUS * 0.6 : -bottom - ROD_RADIUS * 0.6, z + 0.4)
    })
    const at = this.tip.value - this.run.value + strip.rowHeight / 2
    const isSeen = this.shown?.print.seasons.length !== 0 && strip.columns.length === 1 && at > 0 && at < strip.viewHeight
    const size = isSeen ? smooth(0.9, 1, out) : 0
    tips.forEach((tip, index) => {
      tip.visible = size > 0
      tip.scale.setScalar(Math.max(0.001, size))
      const isOnBar = index === 1 || isTwoSided
      tip.position.set(index === 1 ? ends.right - BAR.width / 2 : isTwoSided ? ends.left - BAR.width / 2 + 2 : ends.left + TIP.onPaper, -STRIP_TOP_MM - strip.head - at, isOnBar ? z + BAR.depth - 0.1 : z - 0.4)
    })
    strapEnd.position.set(Math.min(0, ends.left) + STRAP_END.width / 2 - STRAP_END.out * smooth(0.5, 1, out) + 1, -STRAP_END.top, 2)
    strapEnd.visible = out > 0.5
    this.placeLayer()
  }

  /** The buttons over the rows go with the paper. */
  private placeLayer() {
    if (!this.layer || !this.picture) return
    const run = `${String(Math.round(this.run.value * this.planNow(1).scale * 100) / 100)}px`
    if (this.layer.style.getPropertyValue('--run') !== run) this.layer.style.setProperty('--run', run)
  }

  private stripPlan(): StripPlan {
    const { strip, scale } = this.planNow(0)
    return planStrip(strip.width / scale - STRIP_SIDES_MM, this.shown?.print.seasons.map(({ label }) => label) ?? ['1'])
  }

  /** Draws the picture of the strip again when its texts or its size are other ones. */
  private paintStrip() {
    const { shown, materials } = this
    if (!shown) return
    const series = this.planNow(0)
    const { scale } = series
    const plan = this.stripPlan()
    const ratio = Math.min(2, window.devicePixelRatio)
    const key = [scale, ratio, plan.width, plan.rowsHeight].map((value) => value.toFixed(3)).join()
    if (key !== this.pictureKey) {
      this.picture?.dispose()
      this.picture = new StripPicture(plan, scale, ratio)
      this.pictureKey = key
      materials.strip.map = this.picture.texture
      this.run.jump(Math.min(this.run.target, farthestRun(plan)))
    }
    this.picture?.paint(this.printNow(shown).print, this.tip.value, foldsOf(series, this.size.thickness).fixed === 0)
  }

  /** The print with the holes that the punch made until now. */
  private printNow({ print }: SeriesShown) {
    const { punch } = this
    return prefersReducedMotion() || !punch ? { print, isAtEnd: true } : punchedPrint(punch.from, print, punch.seconds)
  }

  private build(item: BookView) {
    this.covers.hold(item)
    this.group.add(this.hand.can, this.hand.card)
    this.hand.can.visible = this.hand.card.visible = false
    this.table.visible = false
    this.writeCase(item)
    if (this.cases.length > 1) this.writeOther(item)
    this.group.visible = true
  }

  private buildCans(item: BookView, { cans }: SeriesShown) {
    this.cans.build(item, this.inActive(cans), Math.min(MOST_PIXELS, this.planNow(0).scale * Math.min(2, window.devicePixelRatio)), true)
    this.table.visible = true
    this.buildHand(item)
  }

  /** Gives the parts in the hand the look of the current season. */
  private buildHand(item: BookView) {
    const { hand, materials, cans } = this
    const { scale } = this.planNow(0)
    hand.clear()
    hand.build(item, {
      size: SEASON_CAN, card: SERIES_CARD, material: materials.seasonHand,
      pixels: Math.min(MOST_PIXELS, scale * Math.min(2, window.devicePixelRatio)),
    })
    cans.setPicture(hand.image !== null)
    this.writeHand(item)
    this.showPart()
  }

  private writeHand(item: BookView) {
    const { hand, shown, current, cans } = this
    const index = current % CANS_OF_CASE
    hand.number.show(shown?.cans[current]?.label ? cans.numberOf(index) : null)
    // The same look as in its place in the case, so nothing changes when it comes out.
    hand.write([item.variation / 10_000 + index * 0.07, posterOnRim(index, this.inActive(shown?.cans ?? []).length), 0], new Color(bandColors(item).paper), cans.rectOf(index))
  }

  /** The can and the cans in the case show one part of the poster, and the front of the case shows another one. @param front `null` for the usual part */
  chooseParts(poster: PicturePart | null, front: PicturePart | null) {
    this.hand.choosePart(poster)
    this.showPart()
    this.frontPart = front
    if (this.item) this.writeCase(this.item)
    this.parts.motor.redraw()
  }

  /** The rims of the cans show the same part as the lid. */
  private showPart() {
    const { picture } = this.hand
    if (picture) this.cans.setPart(rectOfPart(picture.part))
  }

  /** Gives a case the poster that it has on its board. @returns what the poster is, see `shares` in `bookMaterial.ts` */
  private dress(part: Single, itemId: string): number {
    const { picture: poster } = this.hand
    // Beside the light table, the front shows the picture of the table, also a new one. After that, it has the picture of its board again.
    const isPoster = part !== this.closed && poster?.image && (this.isBeside || this.springs.gone.value > 0)
    if (part !== this.closed) this.materials.casePicture.value = isPoster ? poster.texture : this.parts.materials.covers.value
    if (isPoster) {
      const shape = frontRatioAt(this.size.thickness, this.cases[this.active]?.cans ?? 1)
      part.setPicture(shape === null ? rectOfPart(poster.part) : this.frontPart ? rectOnFront(this.frontPart, shape) : rectOfPart(poster.part))
      return 2
    }
    const picture = this.field.pictureOf(itemId) ?? (this.item && this.field.pictureOf(this.item.itemId))
    if (picture) part.setPicture(picture.rect)
    return picture?.front ?? 0
  }

  /** The texts on the front. A folded case has no print for its real width, so it gets one here, and it shows that one while it is wider than on its board. @returns the place in the texture */
  private printOf(item: BookView): readonly number[] | null {
    const { materials: { casePrint }, parts, folded, active } = this
    const width = this.widthOf(active)
    if (folded !== width && (!this.print || this.printedCase !== active)) {
      this.print?.dispose()
      this.print = paintWhole(item, width, this.cases[active]?.cans ?? 1)
      this.printedCase = active
      // The case shows it in the middle of its way, and no frame may wait for it there.
      parts.renderer.initTexture(this.print)
    }
    if (!this.print || this.size.thickness === folded) {
      casePrint.value = parts.materials.book.uAtlas.value
      const text = this.atlas.find(this.home(item))
      return text?.isPainted ? text.rect : null
    }
    casePrint.value = this.print
    return [0, 0, 1, 1]
  }

  private inActive(cans: readonly CanPrint[]): readonly CanPrint[] {
    return cans.slice(this.active * CANS_OF_CASE, (this.active + 1) * CANS_OF_CASE)
  }

  /** Gives the closed case and both labels the look of now. */
  private writeOther(item: BookView) {
    const { closed, cases, active, other, size: { height, depth }, tags } = this
    const { view = item, home, cans = 1 } = cases[other] ?? {}
    const text = home ? this.atlas.find(view) : undefined
    closed.write([this.widthOf(other), height, depth], [item.variation / 10_000, frontTrait(cans), tapeOf(item), FREE], new Color(bandColors(item).paper), text?.isPainted ? text.rect : null, this.dress(closed, view.itemId))
    this.stickers[1].write(view, { thickness: this.widthOf(other), height, depth }, this.atlas)
    tags.paint(cases[active]?.label ?? '', cases[other]?.label ?? '')
  }

  private writeCase(item: BookView) {
    const { size: { thickness, height, depth }, body, front: wall, materials } = this
    const text = this.printOf(item)
    const paper = new Color(bandColors(item).paper)
    const cans = this.cases[this.active]?.cans ?? 0
    // On its board, a folded case has the print of the complete series.
    const front = frontTrait(cans, thickness === this.folded ? this.home(item).case?.cans.length : cans)
    const tape = tapeOf(item)
    for (const part of [body, wall]) part.write([thickness, height, depth], [item.variation / 10_000, front, tape, FREE], paper, text, this.dress(part, this.home(item).itemId))
    this.stickers[0].write(this.home(item), this.size, this.atlas)
    const [red, green, blue] = [Math.floor(tape / 65536), Math.floor(tape / 256) % 256, tape % 256].map((value) => (value / 255) ** 2) as [number, number, number]
    materials.strap.color.setRGB(red, green, blue)
  }

  coversChanged() {
    if (!this.item) return
    this.writeCase(this.item)
    if (this.cases.length > 1) this.writeOther(this.item)
    if (!this.shown || !this.hand.coversChanged()) return
    this.cans.setPicture(this.hand.image !== null)
    this.writeHand(this.item)
    this.writeCase(this.item)
    this.showPart()
  }

  /** The case, its labels, its cans, and the strip get the letters that are there now, if their words have one of them. */
  lettersChanged(hasNew: HasNewLetter) {
    const { item, shown } = this
    if (!item) return
    this.hand.lettersChanged(hasNew)
    if (!hasNew(...textsOf(item), JSON.stringify(shown?.print ?? ''))) return
    this.print?.dispose()
    this.print = null
    this.writeCase(item)
    if (this.cases.length > 1) this.writeOther(item)
    if (!shown) return
    this.cans.paint(item, this.inActive(shown.cans))
    this.paintStrip()
  }

  private clear() {
    this.covers.hold(null)
    this.item = this.shown = null
    this.setReading(false)
    this.hand.text.isReading = false
    this.tellStill({ strip: false, card: null, isTableFree: true })
    this.isWaitingForNote = false
    this.card = null
    this.hand.clear()
    this.cans.clear()
    this.cans.mesh.visible = false
    this.beside.visible = false
    for (const tag of this.tags.meshes) tag.visible = false
    this.tags.clear()
    this.materials.tag.map = blank
    this.group.visible = false
    this.materials.strip.map = blank
    this.picture?.dispose()
    this.picture = null
    this.pictureKey = ''
    this.print?.dispose()
    this.print = this.materials.casePrint.value = this.materials.casePicture.value = null
  }

  paintInk = (pages: HTMLElement, ratio: number) => { this.hand.text.paint(pages, ratio) }
  setLayer = (layer: HTMLElement | null) => { this.hand.text.setLayer(layer) }
  setCovered = (isCovered: boolean, isNoteCovered: boolean) => { this.hand.text.setCovered(isCovered, isNoteCovered) }
  showText = (ratio: number) => { this.hand.text.show(ratio) }

  dispose() {
    this.parts.motor.stop(this.step)
    this.sending.dispose()
    if (this.item) this.clear()
    this.cans.dispose()
    this.tags.dispose()
    for (const sticker of this.stickers) sticker.dispose()
    this.paper.dispose()
    for (const each of [...this.bars, ...this.rods, ...this.tips, this.strapEnd]) each.geometry.dispose()
    for (const { mesh } of [this.body, this.front, this.closed]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** The print of an unfolded case, for the front that the reader sees before it opens. */
function paintWhole(item: BookView, width: number, cans: number): CanvasTexture {
  const own = item.case
  const view = Object.create(item, { thicknessMm: { value: width }, ...(own && { case: { value: Object.create(own, { cans: { value: own.cans.slice(0, cans) } }) as typeof own } }) }) as BookView
  const canvas = document.createElement('canvas')
  const { width: across, height } = panelSize(width)
  canvas.width = Math.ceil(across * PRINT_PIXELS)
  canvas.height = Math.ceil(height * PRINT_PIXELS)
  const context = canvas.getContext('2d')
  context?.scale(PRINT_PIXELS, PRINT_PIXELS)
  if (context) paintCase(context, view)
  const texture = new CanvasTexture(canvas)
  texture.premultiplyAlpha = true
  // The picture starts at its upper edge, as the cells of the atlas. `prepareCell` can't read a cell that goes up.
  texture.flipY = false
  return texture
}

/** The panels of the strip. With a fixed panel, the strip opens to both sides, and each side has a bar. */
const foldsOf = ({ strip, hinge, scale }: SeriesPlan, thickness: number) =>
  foldStrip((strip.left - hinge.left) / scale + STRIP_SIDE_MM, strip.width / scale - STRIP_SIDES_MM, thickness)

/** An arrow that points to a row. @param side 1 for the one at the left, which points to the right */
function createTip(side: 1 | -1): BufferGeometry {
  const { width, height, depth, bevel } = TIP
  const arrow = new Shape()
  arrow.moveTo((-width / 2) * side, height / 2)
  arrow.lineTo((-width / 2) * side, -height / 2)
  arrow.lineTo((width / 2) * side, 0)
  arrow.closePath()
  return new ExtrudeGeometry(arrow, { depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 })
}
