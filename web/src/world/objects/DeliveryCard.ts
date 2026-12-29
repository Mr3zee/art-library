import { Box3, Group, Matrix4, Mesh, Vector3 } from 'three'
import { t } from '../../texts/texts.ts'
import { litPaintNamed } from '../materials/paintNamed.ts'
import { SOLID } from '../solidMarks.ts'
import type { Motor } from '../springs.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { foldingTent } from '../visit/tentForm.ts'
import { cardAt, matrixOf, wayFromDrawer, wayFromFront, wayToDeck, wayToFront, type CardView, type CardWay } from './cardWay.ts'
import { CARD_PAPER, cardPlace, DELIVERY_CARD, TROLLEY_PAINT } from './deliveryCardPlan.ts'
import type { PictureRect } from './PartsMesh.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type Public } from './RoomObject.ts'

/** The words on the card: "Delivery", and below it the count. */
export interface CardWords {
  title: string
  count: string
}

/** After this part of its way, the card is clear of its drawer. */
const FREE = 0.4

/** `away`: not in the room. `there`: on the bookcase. `down`: on the deck, and it leaves with the trolley. */
type CardStay = 'away' | 'coming' | 'there' | 'leaving' | 'falling' | 'down'

/** The things that the ways of the card need from the room. */
export interface CardGates {
  /** Nothing is in front of the bookcase or in the hand, and the trolley is out. */
  canCome: () => boolean
  /**
   * The hand of the reader holds nothing where the card passes. Books don't count: one of them can wait for the trolley to go, the trolley waits for its
   * card, and the card must not wait for the book.
   */
  areHandsEmpty: () => boolean
  /** The free space of the drawer where the list was, or `null` while the drawer still moves. */
  spaceOf: (drawer: number) => Parameters<typeof wayFromDrawer>[1] | null
  /** The place on the empty deck of the trolley, `null` when the card can't fall there, or `wait` while the last books leave the deck. */
  deck: () => { x: number; y: number; z: number } | 'wait' | null
  view: () => CardView
}

/** The folded card that says how many new books wait. The trolley has the words in its own picture, so the room has one picture for both. */
export class DeliveryCard implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined
  /** The trolley prints the words too. */
  onWords: (words: CardWords) => void = () => undefined
  private readonly paper: Mesh
  private readonly motor: Motor
  private words: CardWords | null = null
  /** The words that the room wants. The card gets there with its next way. */
  private wanted: CardWords | null = null
  /** The drawer where the reader wrote the list, for a card that comes next. */
  private drawer: number | null = null
  private stay: CardStay = 'away'
  private isReady = false
  private way: (CardWay & { time: number }) | null = null
  private form = foldingTent(DELIVERY_CARD.width, DELIVERY_CARD.height)
  private readonly place: { x: number; y: number; z: number }
  private readonly matrix = new Matrix4()
  gates: CardGates = { canCome: () => true, areHandsEmpty: () => true, spaceOf: () => null, deck: () => null, view: () => ({ x: 0, y: 0, height: 1000, distance: 1000, floor: -500 }) }
  /** The card left its drawer, so the drawer can shut. */
  onOut: () => void = () => undefined
  /** The card begins or ends a way. */
  onStay: () => void = () => undefined
  /** The trolley draws the card while it is in the room. @param matrix the place in the room, or `null` @param isOnDeck it moves with the trolley */
  onPlace: (matrix: Matrix4 | null, isOnDeck: boolean) => void = () => undefined

  constructor({ materials, room, motor }: Pick<BodyParts, 'materials' | 'room' | 'motor'>) {
    this.motor = motor
    const { width, height } = DELIVERY_CARD
    this.place = cardPlace(room)
    // The trolley has the same paint, and it gives it the picture.
    this.paper = new Mesh(this.form.geometry, litPaintNamed(materials, TROLLEY_PAINT))
    this.paper.matrixAutoUpdate = false
    this.paper.castShadow = this.paper.receiveShadow = true
    this.paper.userData[SOLID] = true
    this.group.add(this.paper)
    this.group.visible = false
    this.hotspot = { order: 1, box: new Box3(new Vector3(-width / 2 - 3, -2, -11), new Vector3(width / 2 + 3, height + 3, 11)).translate(new Vector3().copy(this.place)) }
    motor.lead(this.step)
  }

  /** The words on the card, or `null` when nothing waits. */
  get text(): CardWords | null {
    return this.words
  }

  get isThere(): boolean {
    return this.stay === 'there'
  }

  /** The card goes up along the bookcase or down, so nothing else can be there. */
  get isOnWay(): boolean {
    return this.front !== null
  }

  /** Everything of the card on its way is behind this depth. */
  get front(): number | null {
    return this.way && this.stay !== 'down' ? this.way.front : null
  }

  /** The card falls, or it still has to, so the trolley waits. */
  get isFalling(): boolean {
    return this.stay === 'falling' || (this.stay === 'there' && !this.wanted)
  }

  /** Nothing of the card is between its places. */
  get isAtRest(): boolean {
    return this.stay === 'away' ? !this.wanted : this.stay === 'there' && !!this.wanted
  }

  /** The trolley draws the card with its own parts while it is in the room, so the two are one drawing. */
  letTrolleyDraw(isTrolleyThere: boolean) {
    this.paper.visible = !isTrolleyThere
    // The card on the deck went out with the trolley.
    if (!isTrolleyThere && this.stay === 'down') this.setStay('away')
    this.motor.redraw()
  }

  /**
   * @param words `null` when nothing waits
   * @param drawer the drawer where the reader wrote the list, or `null` for a list of another device
   * @param isReady the library is there. The room begins with the card of its first library, so nothing moves then
   */
  show(words: CardWords | null, drawer: number | null, isReady: boolean) {
    const isAtOnce = !this.isReady
    this.isReady ||= isReady
    this.drawer = drawer
    if (words?.title === this.wanted?.title && words?.count === this.wanted?.count) return
    this.wanted = words
    if (words && (this.stay === 'there' || this.stay === 'coming')) this.write(words)
    if (words && isAtOnce) {
      this.write(words)
      this.setStay('there')
    }
    if (!this.isAtRest) this.motor.redraw()
  }

  private write(words: CardWords) {
    this.words = words
    this.onWords(words)
  }

  private go(stay: CardStay, way: CardWay) {
    this.way = { ...way, time: prefersReducedMotion() ? way.seconds : 0 }
    this.setStay(stay)
    this.motor.start(this.step)
  }

  private setStay(stay: CardStay) {
    this.stay = stay
    if (stay === 'there' || stay === 'away' || stay === 'down') this.way = stay === 'down' ? this.way : null
    this.group.visible = stay !== 'away'
    this.draw()
    this.onStay()
    this.onMove()
    this.motor.redraw()
  }

  /** Puts the card where it is now, also for the trolley. */
  draw() {
    if (this.stay === 'away') {
      this.onPlace(null, false)
      return
    }
    const pose = this.way ? this.way.at(this.way.time / this.way.seconds) : cardAt(this.place)
    this.form.fold(pose.lean)
    matrixOf(pose, this.matrix)
    this.paper.matrix.copy(this.matrix)
    this.paper.matrixWorldNeedsUpdate = true
    this.onPlace(this.matrix, this.stay === 'down')
  }

  /** Starts the next way as soon as the room lets it. The engine calls it in each frame after the motions, so the card waits without frames of its own. */
  follow() {
    if (this.way) return
    const { gates, wanted, drawer } = this
    if (this.stay === 'away' && wanted) {
      const space = drawer === null ? null : gates.spaceOf(drawer)
      if (!gates.canCome() || !gates.areHandsEmpty() || (drawer !== null && !space)) return
      this.write(wanted)
      this.go('coming', space ? wayFromDrawer(this.place, space) : wayFromFront(this.place, gates.view()))
    } else if (this.stay === 'there' && !wanted) {
      const deck = gates.deck()
      if (deck === 'wait' || !gates.areHandsEmpty()) return
      this.go(deck ? 'falling' : 'leaving', deck ? wayToDeck(this.place, deck) : wayToFront(this.place, gates.view()))
    }
  }

  private readonly step = (seconds: number): boolean => {
    const { way } = this
    if (!way || this.stay === 'down') return false
    const before = way.time / way.seconds
    way.time = Math.min(way.seconds, way.time + seconds)
    const share = way.time / way.seconds
    if (this.stay === 'coming' && this.drawer !== null && before < FREE && share >= FREE) this.onOut()
    if (share < 1) {
      this.draw()
      this.onMove()
      return true
    }
    this.setStay(this.stay === 'coming' ? 'there' : this.stay === 'falling' ? 'down' : 'away')
    this.motor.endFrame()
    return false
  }

  /** The reader sees the room already, so also the first card comes with its motion. */
  joinOpenRoom() {
    this.isReady = true
  }

  /** @param rect the place of the words in the picture of the trolley */
  dress(rect: PictureRect) {
    this.form.geometry.dispose()
    this.form = foldingTent(DELIVERY_CARD.width, DELIVERY_CARD.height, { rect, length: CARD_PAPER.height })
    this.paper.geometry = this.form.geometry
    this.draw()
  }

  dispose() {
    this.motor.stop(this.step)
    this.paper.geometry.dispose()
  }
}

export const deliveryCard = defineObject<Public<DeliveryCard>>({
  isMover: true,
  create: (parts) => new DeliveryCard(parts),
  update: (body, { delivery, isReady }) => {
    const { card, cardDrawer } = delivery
    body.show(card && { title: t('delivery.card'), count: card.books > 0 ? t('delivery.card.books', { count: card.books }) : t('delivery.card.nothing') }, cardDrawer, isReady)
  },
  describe: (body, { delivery }) => {
    const { card } = delivery
    if (!card) return []
    return [{
      role: 'button',
      name: 'delivery-card',
      label: card.books > 0 ? t('delivery.card.spoken', { count: card.books }) : t('delivery.card.nothing.spoken'),
      isExpanded: delivery.isUnpacking,
      hotspot: () => (body?.isThere ? body.hotspot : null),
      use: delivery.open,
    }]
  },
})
