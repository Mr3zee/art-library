import { Box3, Group, Matrix4, Mesh, Vector3, type BufferAttribute, type Object3D, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { t } from '../../texts/texts.ts'
import { smooth } from '../books/pose.ts'
import { inHandOf, litPaintNamed, PAPER_IN_ROOM } from '../materials/paintNamed.ts'
import { SOLID } from '../solidMarks.ts'
import type { PaperSpec } from '../papers/Papers.ts'
import type { Motor } from '../springs.ts'
import type { CardWords } from './DeliveryCard.ts'
import { cardPlace, TROLLEY_PAINT } from './deliveryCardPlan.ts'
import { SHARPNESS } from './PaintedSheet.ts'
import { PartsMesh, type PictureRect } from './PartsMesh.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem, type GroupItem, type Hotspot, type Public } from './RoomObject.ts'
import { backShadeHeight, buildShades, buildString, buildTrolley, openString, PART, SHADE, SLIP, WHEELS } from './trolleyForm.ts'
import { middleOfBundle, outOfView, Roll, rollSeconds, slipHome, STRING_HANGS, stringWay, TROLLEY, trolleyPlace, wheelAngle, type DeckBook, type TrolleyPlace, type View } from './trolleyPlan.ts'
import { TrolleyLoader } from './TrolleyLoader.ts'
import { TrolleyPicture, type Swatch } from './TrolleyPicture.ts'

/** The string is around the books at this height above the deck. */
const STRING_MM = 74
/** An open string falls onto the deck in this time, in seconds. */
const SINK_SECONDS = 0.55

/** The words that are on the trolley. */
export interface TrolleyWords {
  stencil: string
  label: string
}

/** The left bundle and the right one. */
const SIDES = ['left', 'right'] as const
export type BundleSide = (typeof SIDES)[number]

/** The depth of the delivery card on the deck: behind the divider's front, and in front of the slot. */
const CARD_ON_DECK = 130

type Stay = 'away' | 'coming' | 'here' | 'leaving'

/**
 * The strings bend, so their boxes say nothing about them. The corners of the box of a turning wheel go into the floor, and the fork beside the wheel is
 * solid instead. The slip in its slot is a part of the trolley.
 */
const buildParts = (bundles: readonly (readonly DeckBook[])[]) => new PartsMesh(buildTrolley(bundles), (part) => (part === PART.card ? 'delivery card' : part >= PART.wheels ? null : undefined))

/** The porter's trolley with a load of new books. It rolls in from the left and stands in front of the bookcase while the reader unpacks. */
export class TrolleyObject implements Body {
  readonly group = new Group()
  readonly place: TrolleyPlace
  onMove: () => void = () => undefined
  /** The books move with the trolley. @param shift how far it is from its place */
  onRoll: (shift: number) => void = () => undefined
  /** It starts to roll, it stands at its place, nothing of it is in the view any more, or a string is open. */
  onChange: () => void = () => undefined
  /** The trolley comes into the room or it is gone. While it is there, it draws the delivery card too. */
  onAppear: (isThere: boolean) => void = () => undefined
  /** The words of the delivery card have another place in the picture. */
  onCard: (rect: PictureRect) => void = () => undefined
  /** No book stands on the deck. */
  isDeckFree: () => boolean = () => true
  /** All places where the camera can stand. */
  views: () => readonly View[] = () => []
  private readonly motor: Motor
  private parts = buildParts([])
  private readonly body: Mesh
  /** The delivery card has the same one. */
  private readonly material: MeshStandardMaterial
  /** The soft shades on the floor, on the bookcase, and under the slip in the hand. */
  private readonly shades = new PartsMesh(buildShades(), () => null)
  private readonly cardAt: { x: number }
  private bundles: readonly (readonly DeckBook[])[] = []
  /** The points and the directions of each string after it fell, see `openString`. */
  private open: { position: BufferAttribute; normal: BufferAttribute }[] = []
  /** For each bundle: from 0 for a tied string to 1 for a string on the deck, and `null` for one that nobody pulled. */
  private readonly sinking: (number | null)[] = []
  private picture: TrolleyPicture | null = null
  private loader: TrolleyLoader | null = null
  /** The reader sent the trolley away while the slip was out. */
  private isLeaving = false
  private cardIn: { matrix: Matrix4; isOnDeck: boolean } | null = null
  private card: CardWords = { title: '', count: '' }
  private words: TrolleyWords = { stencil: '', label: '' }
  private stay: Stay = 'away'
  private roll: Roll | null = null
  /** The way from its place in millimeters, and the speed for each second. */
  private way = 0
  private speed = 0
  private isSlipOut = false
  private slipScale = TROLLEY.pocket.width / SLIP.width
  /** The part of the sheet that has words. The slip is only so high. */
  private slipShare = 1
  /** The words of the slip in its slot, and the part of the sheet that they need. */
  private slot: { words: HTMLCanvasElement | null; share: number } = { words: null, share: 1 }
  private readonly matrix = new Matrix4()
  private readonly inShare = new Matrix4()

  constructor({ materials, room, motor }: Pick<BodyParts, 'materials' | 'room' | 'motor'>) {
    this.motor = motor
    this.place = trolleyPlace(room)
    this.material = litPaintNamed(materials, TROLLEY_PAINT)
    this.cardAt = cardPlace(room)
    this.body = new Mesh(this.parts.geometry, this.material)
    this.group.position.set(this.place.x, this.place.floor, 0)
    this.group.add(this.body, new Mesh(this.shades.geometry, materials.shade))
    this.shades.place(SHADE.floor, this.matrix.identity())
    this.shades.place(SHADE.slip, null)
    this.shadeBookcase()
    this.body.receiveShadow = true
    this.body.userData[SOLID] = true
    this.parts.castShadow(this.body)
    this.parts.place(PART.body, this.matrix.identity())
    this.group.visible = false
    this.show()
    motor.lead(this.step)
  }

  /** How far it is from its place now. The books on the deck move with it. */
  get shift(): number {
    return this.way
  }

  /** The deck with the wheels, and the high back. They hide what is behind them from the pointer. */
  get covers(): readonly Box3[] {
    if (this.stay !== 'here') return []
    const { x, floor, top } = this.place
    const { left, right, high, z, thick } = TROLLEY.sheet
    return [
      new Box3(new Vector3(x, floor, TROLLEY.back), new Vector3(x + TROLLEY.width, top, TROLLEY.front)),
      new Box3(new Vector3(x + left, top, z), new Vector3(x + right, top + high, z + thick)),
    ]
  }

  get isHere(): boolean {
    return this.stay === 'here'
  }

  get isAway(): boolean {
    return this.stay === 'away'
  }

  /** Call it only while nobody sees the trolley. */
  load(words: TrolleyWords, bundles: readonly (readonly DeckBook[])[]) {
    this.words = words
    this.bundles = bundles.filter((books) => books.length > 0)
    this.sinking.splice(0, Infinity, ...this.bundles.map(() => null))
    this.parts.geometry.dispose()
    this.parts = buildParts(this.bundles)
    this.body.geometry = this.parts.geometry
    this.parts.castShadow(this.body)
    this.parts.place(PART.body, this.matrix.identity())
    this.open = this.bundles.map((books) => {
      const middle = middleOfBundle(books)
      const geometry = buildString(openString(stringWay(books), STRING_HANGS[middle < TROLLEY.spaces[1].left ? 0 : 1] - middle))
      const form = { position: geometry.getAttribute('position') as BufferAttribute, normal: geometry.getAttribute('normal') as BufferAttribute }
      geometry.dispose()
      return form
    })
    this.bundles.forEach((_, bundle) => { this.placeString(bundle) })
    this.shadeBookcase()
    this.write()
    this.dress()
    this.loader?.sendForms(this.parts.geometry)
  }

  /** The window can have another size since the trolley left, so the place where nobody sees it is another one. */
  startAway() {
    if (this.stay !== 'away') return
    this.way = outOfView(this.place, this.views())
    this.show()
  }

  rollIn() {
    this.isLeaving = false
    if (this.stay === 'here' || this.stay === 'coming') return
    this.startAway()
    this.appear(true)
    this.go('coming', 0)
  }

  /** The trolley waits until its slip is back in the slot. */
  rollOut() {
    if (this.stay === 'away' || this.stay === 'leaving') return
    this.isLeaving = this.isSlipOut
    if (this.isLeaving) return
    this.go('leaving', outOfView(this.place, this.views()))
  }

  private appear(isThere: boolean) {
    this.group.visible = isThere
    this.onAppear(isThere)
  }

  private go(stay: Stay, to: number) {
    this.stay = stay
    this.roll = new Roll(this.way, to, this.speed, prefersReducedMotion() ? 0 : rollSeconds(to - this.way, stay === 'leaving'))
    this.motor.start(this.step)
    // The things in front of the shelves give way before the trolley is there.
    this.onChange()
  }

  /** The bundles whose string is still tied. */
  get bows(): readonly BundleSide[] {
    return SIDES.filter((_, bundle) => this.isTied(bundle))
  }

  /** Where the hand finds the bow. */
  bowSpot(side: BundleSide): Hotspot | null {
    const books = this.bundles[SIDES.indexOf(side)]
    if (this.stay !== 'here' || !books) return null
    const [x, y, z] = [this.place.x + middleOfBundle(books), this.place.top + STRING_MM, this.place.spines]
    return { order: 3, box: new Box3(new Vector3(x - 26, y - 32, z), new Vector3(x + 26, y + 17, z + 8)) }
  }

  get labelSpot(): Hotspot | null {
    if (this.stay !== 'here') return null
    const { left, width, height } = TROLLEY.label
    const [x, y] = [this.place.x + left, this.place.top - TROLLEY.thick / 2 - height / 2]
    return { order: 3, box: new Box3(new Vector3(x - 3, y - 3, TROLLEY.front), new Vector3(x + width + 3, y + height + 3, TROLLEY.front + 3)) }
  }

  /** A pull on the bow opens the string, and it falls onto the deck. */
  untie(side: BundleSide) {
    this.untieBundle(SIDES.indexOf(side))
  }

  /** @param bundle its number from the left */
  untieBundle(bundle: number) {
    if (this.sinking[bundle] !== null) return
    this.sinking[bundle] = prefersReducedMotion() ? 1 : 0
    this.placeString(bundle)
    this.motor.start(this.step)
    this.onChange()
  }

  /** The string lies on the deck, so the hand can take the books. */
  isOpen(bundle: number): boolean {
    return this.sinking[bundle] === 1
  }

  private isTied(bundle: number): boolean {
    return this.sinking[bundle] === null
  }

  /** @param room the scene with its lights */
  connect(renderer: WebGLRenderer, room: () => Object3D) {
    this.loader = new TrolleyLoader(this.motor, renderer, room)
  }

  /** @returns `true` when the graphics card has the picture, so the delivery card can come. Otherwise it gets the next parts now, and the caller asks again. */
  prepareCard(): boolean {
    this.loader?.start()
    return this.loader?.isPictureThere ?? true
  }

  /** @returns `true` when the graphics card has the load too, so the trolley can come */
  prepare(): boolean {
    return this.prepareCard() && (this.loader?.isLoadThere ?? true)
  }

  print(density: number) {
    this.picture?.dispose()
    this.picture = new TrolleyPicture(density * SHARPNESS)
    this.material.map = this.picture.texture
    this.picture.writeCard(this.card)
    this.onCard(this.picture.cardRect)
    if (this.slot.words) this.picture.writeSlip(this.slot.words)
    this.write()
    this.dress()
    this.loader?.sendPicture(this.picture)
    this.showPicture()
  }

  /** The reader sees the picture on the trolley or on the delivery card, so all of it must be there. */
  private showPicture() {
    if (this.group.visible || this.cardIn) this.loader?.finishPicture()
  }

  /** The delivery card has its words in the same picture. */
  writeCard(words: CardWords) {
    this.card = words
    this.picture?.writeCard(words)
    this.loader?.sendChanges()
    this.motor.redraw()
  }

  private write() {
    this.picture?.writeStencil(this.words.stencil)
    this.picture?.writeLabel(this.words.label)
    this.loader?.sendChanges()
  }

  /** The slip in its slot shows its words. In the hand, it is a plain sheet below the words of the page. */
  private dressSlip() {
    if (this.picture) this.parts.dress(PART.slip, 'paper', this.isSlipOut ? this.picture.plainSlipRect(this.slipShare) : this.picture.slipRect(this.slot.share))
  }

  /** The slip in its slot has these words. @param words as wide as the sheet @param share the part of its full height that they need */
  printSlip(words: HTMLCanvasElement, share: number) {
    this.slot = { words, share }
    this.picture?.writeSlip(words)
    this.loader?.sendChanges()
    this.dressSlip()
    this.placeSlip()
    this.parts.settle()
    this.motor.redraw()
  }

  /** Other words for the label, while the reader sees the trolley. */
  relabel(words: TrolleyWords) {
    if (this.words.label === words.label) return
    this.words = words
    this.write()
    this.motor.redraw()
  }

  /** The words on the label. */
  get label(): string {
    return this.words.label
  }

  /** Gives each piece its place in the picture. */
  private dress() {
    const { picture } = this
    if (!picture) return
    this.parts.dress(PART.body, 'deck', picture.deckRect)
    this.parts.dress(PART.body, 'sheet', picture.sheetRect)
    this.parts.dress(PART.body, 'grip', picture.gripRect)
    this.parts.dress(PART.body, 'label', picture.labelRect)
    this.parts.dress(PART.card, 'card', picture.cardRect)
    this.dressSlip()
    const swatches: readonly Swatch[] = ['brass', 'rubber']
    for (const part of [PART.body, ...WHEELS.map((_, wheel) => PART.wheels + wheel)]) {
      this.parts.dress(part, 'steel', picture.steelRect)
      for (const swatch of swatches) this.parts.dress(part, swatch, picture.swatchRect(swatch))
    }
    this.bundles.forEach((_, bundle) => { this.parts.dress(PART.strings + bundle, 'twine', picture.swatchRect('twine')) })
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    this.sinking.forEach((share, bundle) => {
      if (share === null || share >= 1) return
      const next = Math.min(1, share + seconds / SINK_SECONDS)
      this.sinking[bundle] = next
      this.placeString(bundle)
      this.parts.settle()
      isMoving ||= next < 1
    })
    if (this.roll) {
      const { at, speed } = this.roll.step(seconds)
      this.way = at
      this.speed = speed ?? 0
      if (speed === null) this.rest()
      else isMoving = true
      this.show()
    }
    this.onMove()
    return isMoving
  }

  /** The load keeps the light from the shelf behind it. So the reader sees that it stands in front of the bookcase. */
  private shadeBookcase() {
    const highest = Math.max(0, ...this.bundles.flat().map(({ height }) => height))
    this.shades.place(SHADE.back, this.matrix.makeScale(1, backShadeHeight(highest), 1))
    this.shades.settle()
  }

  private rest() {
    this.roll = null
    this.stay = this.stay === 'leaving' ? 'away' : 'here'
    if (this.stay === 'away') this.appear(false)
    // The load changes only at a stop.
    this.motor.endFrame()
    this.onChange()
  }

  private show() {
    this.group.position.x = this.place.x + this.way
    this.onRoll(this.way)
    WHEELS.forEach(({ x, y, z }, wheel) => this.parts.place(PART.wheels + wheel, this.matrix.makeRotationZ(wheelAngle(this.way)).setPosition(x, y, z)))
    this.placeCard()
    this.placeSlip()
    this.parts.settle()
  }

  /** @param matrix the place of the delivery card in the room, or `null` without one @param isOnDeck it leaves with the trolley */
  setCard(matrix: Matrix4 | null, isOnDeck: boolean) {
    this.cardIn = matrix && { matrix: matrix.clone(), isOnDeck }
    // From the room to the trolley, once for a card on the deck.
    if (this.cardIn?.isOnDeck) this.cardIn.matrix.premultiply(this.matrix.makeTranslation(this.group.position).invert())
    this.placeCard()
    this.parts.settle()
    this.showPicture()
  }

  /** The card stays on the bookcase while the trolley rolls. */
  private placeCard() {
    const { cardIn } = this
    this.parts.place(PART.card, !cardIn ? null : cardIn.isOnDeck ? cardIn.matrix : this.matrix.makeTranslation(this.group.position).invert().multiply(cardIn.matrix))
  }

  /** The place for the card on the empty deck, or `null` while books stand there. */
  get cardSpot(): { x: number; y: number; z: number } | null {
    return this.isDeckFree() ? { x: this.cardAt.x, y: this.place.top, z: CARD_ON_DECK } : null
  }

  /** The slip stands in its slot until the reader takes it out. */
  private placeSlip() {
    if (this.isSlipOut) return
    const { x, y, z } = slipHome({ ...this.place, x: 0, floor: 0, top: TROLLEY.high }, SLIP.height * this.slot.share * this.slipScale)
    this.parts.place(PART.slip, this.matrix.makeScale(this.slipScale, this.slipScale * this.slot.share, this.slipScale).setPosition(x, y, z))
  }

  /** The slip in its slot is as wide as it is in front of the reader. @param scale millimeters for one unit of the sheet @param share the part of its full height that the page in the hand needs */
  setSlipSize(scale: number, share: number) {
    if (this.slipScale === scale && this.slipShare === share) return
    this.slipScale = scale
    this.slipShare = share
    this.dress()
    this.placeSlip()
    this.parts.settle()
    this.motor.redraw()
  }

  /** The slip as a paper for the reader. The sheet and its soft shade stay parts of the trolley, so the room gets no drawing more. */
  takeSlip(): Pick<PaperSpec, 'parts' | 'onPlace' | 'onWay' | 'dispose'> {
    const hand: Object3D = new Group()
    this.isSlipOut = true
    // The words of the page lie on the sheet now.
    this.dressSlip()
    return {
      parts: [hand],
      // Its light changes on the way, so it has no jump at either end.
      onWay: (way) => { inHandOf(this.material).value = PAPER_IN_ROOM + (1 - PAPER_IN_ROOM) * smooth(0, 1, way) },
      onPlace: () => {
        const paper = hand.parent
        if (!paper) return
        paper.updateMatrixWorld()
        this.group.updateMatrixWorld()
        this.matrix.copy(this.group.matrixWorld).invert().multiply(paper.matrixWorld).multiply(this.inShare.makeScale(1, this.slipShare, 1))
        this.parts.place(PART.slip, this.matrix)
        this.shades.place(SHADE.slip, this.matrix)
        this.parts.settle()
        this.shades.settle()
      },
      dispose: () => {
        this.isSlipOut = false
        inHandOf(this.material).value = PAPER_IN_ROOM
        this.dressSlip()
        this.shades.place(SHADE.slip, null)
        this.shades.settle()
        this.placeSlip()
        this.parts.settle()
        if (this.isLeaving) this.rollOut()
      },
    }
  }

  private placeString(bundle: number) {
    const form = this.bundles[bundle]
    if (!form) return
    const share = this.sinking[bundle] ?? 0
    const lying = this.open[bundle]
    const [middle, front] = [middleOfBundle(form), TROLLEY.front - TROLLEY.spines]
    // First the bow opens to both sides, and then the string falls.
    const [open, fall] = [smooth(0, 0.45, share), smooth(0.2, 1, share) ** 1.6]
    const [there, turned] = [new Vector3(), new Vector3()]
    let at = 0
    this.parts.bend(PART.strings + bundle, (point, normal) => {
      const isBow = Math.abs(point.x) < 24 && point.z > 0
      if (isBow) point.set(point.x * (1 + open * 0.8), point.y * (1 - open * 0.7), point.z)
      point.y += STRING_MM
      if (lying && fall > 0) {
        point.lerp(there.fromBufferAttribute(lying.position, at), fall)
        normal.lerp(turned.fromBufferAttribute(lying.normal, at), fall).normalize()
      }
      at++
      point.add(there.set(middle, TROLLEY.high, front))
    })
  }

  dispose() {
    this.motor.stop(this.step)
    this.loader?.dispose()
    this.picture?.dispose()
    this.group.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}

export const trolley = defineObject<Public<TrolleyObject>>({
  create: (parts) => new TrolleyObject(parts),
  describe: (body, { engine, delivery, model }) => {
    if (!body || !delivery.isUnpacking) return []
    const field = engine?.field
    const onDeck = new Set(field?.waiting)
    const books = (delivery.slip?.trips[0]?.bundles ?? []).flat().filter(({ itemId }) => onDeck.has(itemId))
    const group: GroupItem = {
      role: 'group',
      name: 'trolley-books',
      label: t('delivery.books.spoken'),
      items: books.map(({ itemId, title }) => ({
        role: 'button',
        name: `trolley-book ${itemId}`,
        bookId: itemId,
        label: t('delivery.book.spoken', { title }),
        isExpanded: delivery.page?.kind === 'book' && delivery.page.lineId === itemId,
        // The pointer finds the book itself.
        hotspot: () => null,
        use: () => { delivery.askFor(itemId) },
        lift: () => { model.pickUp(itemId) },
      })),
    }
    const bows = body.bows.map((side): ButtonItem => ({
      role: 'button',
      name: `trolley-bow ${side}`,
      label: t('delivery.trolley.bow.spoken', { side: side === 'left' ? 'left' : 'other' }),
      hotspot: () => body.bowSpot(side),
      use: () => { body.untie(side) },
    }))
    return [
      ...(books.length > 0 ? [group] : []),
      ...bows,
      { role: 'button', name: 'trolley-label', label: t('delivery.trolley.label.spoken'), isExpanded: delivery.page !== null, hotspot: () => body.labelSpot, use: delivery.page ? delivery.closeSlip : delivery.openSlip },
    ]
  },
  isMover: true,
})
