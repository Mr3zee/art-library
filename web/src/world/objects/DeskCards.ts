import { BufferAttribute, ExtrudeGeometry, Group, Mesh, PlaneGeometry, Shape, Vector3, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { DESK, EDGE_MM, NAME_LINE_MM, type DeskPlan } from '../deskPlan.ts'
import { SoftSpring, Spring } from '../springs.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { fades } from './deskForm.ts'
import { Exchange } from './Exchange.ts'

/** The card of the reader, and the blank card of a new reader. */
export const CARDS = ['reader', 'new'] as const
export type CardName = (typeof CARDS)[number]

export const CARD = { ...DESK.card, thickness: 1.2, corner: 4 }
/** The cards stand one behind the other in the slot, so far from its middle. */
const GROOVE = 2.3
/** A card doesn't stand exactly straight, in radians. */
const ROLL: Record<CardName, number> = { reader: 0.005, new: -0.007 }

/** The distance from the desk top to the lower edge of a card, along the card. */
const FRONT = -DESK.inSlot
const BEHIND = -DESK.inSlotBehind
const TIP = NAME_LINE_MM - CARD.height
/** In the desk, with no part above it. */
const GONE = -CARD.height - 8
/** The steps of an exchange, in parts of its way: one card goes down into the slot, the other one steps to the front, and the first one comes up behind it. */
const STEPS = { down: [0, 0.42], across: [0.42, 0.58], lean: [0.53, 0.76], up: [0.58, 1] } as const
/** The soft shadows on the cards: at the slot, and above the upper edge of the front card on the one behind it. */
const FOOT_SHADE = 6
const EDGE_SHADE = 5
/** They are thin shadows of paper: 0 is none, and 1 is black. */
const SHADE_DARK = 0.62
/** A pushed card stands still for so long. Then the desk has an answer, or the card comes back. */
const HOLD_SECONDS = tokens['motion.fade'] / 1000

/** What the desk does with the cards. */
export interface CardsState {
  /** Up, half in the slot while the server reads the card, only the line with the name, only the upper edge, or completely in the desk. */
  state: 'up' | 'sending' | 'tip' | 'edge' | 'gone'
  front: CardName
  /** Another card stands behind the one in front. */
  hasOther: boolean
  /** The reader takes the card out of the slot. */
  isTaken: boolean
}

/** The part of the way of the front card for each state. The way goes from `TIP` to `FRONT`. */
const LEVEL = { up: 1, sending: 0.6, tip: 0, edge: (EDGE_MM - CARD.height - TIP) / (FRONT - TIP), gone: (GONE - TIP) / (FRONT - TIP) }

/** A card goes up or down in its slot. A push of the reader must win against it. */
const IN_SLOT = { duration: 0.55, bounce: 0.16 }

/** The cards in the slot of the desk. Each one moves only along its own plane, except above the slot. */
export class DeskCards {
  readonly groups: Record<CardName, Group> = { reader: new Group(), new: new Group() }
  /** The shadow of the card on the desk behind it, and the dark line at the slot. */
  readonly shades: Group = new Group()
  /** The dark air at the foot of the front card, and the shadow of the front card on the one behind it. */
  private readonly foot: Mesh
  private readonly between: Mesh
  private readonly level = new SoftSpring(LEVEL.gone, 0.0006, IN_SLOT, tokens['motion.take'])
  /** 1: the other card stands behind the front one. */
  private readonly other = new SoftSpring(0, 0.001, { ...IN_SLOT, bounce: 0 }, tokens['motion.take'])
  /** 0: the card of the reader is in front. 1: the blank card is. */
  private readonly order = new Exchange((tokens['motion.turn'] * 1.9) / 1000)
  /** The hand moves the card out of its place, in millimeters. */
  private readonly hand = new Spring(0, 0.02, tokens['motion.pull'])
  private readonly out = new Spring(0, 0.001, { duration: tokens['motion.settle'].duration, bounce: 0 })
  private wanted: CardsState = { state: 'gone', front: 'reader', hasOther: false, isTaken: false }
  private renewal: (() => void) | null = null
  private onTurned: (() => void) | null = null
  /** The hand pushed the card down and let it go. */
  private held = 0
  private isDragged = false
  private exit = 400
  /** The slot is for another thing, or it isn't in front of the reader. No card comes up then, except its edge, which is lower than all things there. */
  isSlotTaken = false

  constructor(materials: SharedMaterials) {
    for (const name of CARDS) {
      const body = new Mesh(roundedSheet(CARD), materials.deskCard)
      body.position.y = CARD.height / 2
      this.groups[name].add(body)
      this.groups[name].rotation.set(-DESK.lean, 0, ROLL[name])
    }
    const long = shadeOnDesk(CARD.width + 6, 118, materials.shade)
    const short = shadeOnDesk(CARD.width + 14, 34, materials.shade)
    const front = shadeOnDesk(CARD.width + 8, 16, materials.shade)
    front.rotation.y = Math.PI
    front.position.y = 1.4
    // The light comes from the left.
    long.position.x = 12
    short.position.x = 4
    const wide = CARD.width / 2 - 0.8
    // The corners go from the right to the left, so the shadows look to the reader.
    const soft = (...heights: number[]) => new Mesh(fades(heights.map((height) => ({ dark: [[wide, 0, 0], [-wide, 0, 0]], clear: [[wide, height, 0], [-wide, height, 0]] })), SHADE_DARK), materials.footShade)
    this.foot = soft(FOOT_SHADE)
    // Near the edge of the front card, the shadow has a narrow dark core.
    this.between = soft(EDGE_SHADE, EDGE_SHADE / 4)
    this.shades.add(long, short, front, this.foot, this.between)
  }

  setPlan(plan: DeskPlan, height: number) {
    this.exit = plan.above.desk + height / 2 / plan.unit + 20
  }

  /** Returns `true` when something has to move. */
  set(next: CardsState): boolean {
    const { state, front, hasOther, isTaken } = this.wanted
    if (state === next.state && front === next.front && hasOther === next.hasOther && isTaken === next.isTaken) return false
    this.wanted = next
    this.held = 0
    if (next.isTaken && !isTaken) {
      playSound('slide-out', { weight: 0.1 })
      this.out.jump(this.hand.value > 0 ? this.hand.value / this.exit : 0)
      this.hand.jump(0)
    } else if (next.front !== front) playSound('paper')
    else if (next.state !== state) playSound(next.state === 'up' ? 'slide-out' : 'label', { weight: 0.1 })
    return true
  }

  /** The card gets other words: it goes out of the view first, and then a card with the new words comes. */
  renew(show: () => void) {
    this.renewal = show
  }

  /** Calls the function one time, when the two cards have their new places. */
  whenTurned(show: () => void) {
    this.onTurned = show
  }

  /** @param distance how far the hand is above the place where it took the card, in millimeters */
  drag(distance: number, canLeave: boolean) {
    this.isDragged = true
    // Without a reason to leave, the desk holds the card.
    const free = distance < 0 ? Math.max(distance, FRONT - TIP - 200) : canLeave ? distance : 5 * (1 - Math.exp(-distance / 20))
    this.hand.jump(free)
  }

  /** @param isPushed the reader pushed the card into the slot. The slot holds it there, and it doesn't jump up from the hand. */
  drop(isPushed: boolean) {
    this.isDragged = false
    const { hand, level } = this
    if (!isPushed) {
      hand.aim(0)
      return
    }
    level.hold(Math.max(LEVEL.gone, level.value + hand.value / (FRONT - TIP)), 0)
    hand.jump(0)
    this.held = HOLD_SECONDS
  }

  /** A short push, also when the card comes back at once. */
  push() {
    this.level.push(-190 / (FRONT - TIP))
  }

  jump() {
    for (const spring of [this.level, this.other, this.out, this.hand]) spring.jump(spring.target)
    this.order.jump(Number(this.wanted.front === 'new'))
  }

  get isAllGone(): boolean {
    return this.level.value <= LEVEL.gone + 0.004 && this.other.value <= 0.004
  }

  /** Nothing of the cards is higher than the edge that stays there while the reader goes along the desk. */
  get isLow(): boolean {
    return this.isAllGone || (this.wanted.state === 'edge' && !this.wanted.isTaken && this.out.value === 0 && this.hand.value === 0 && this.level.value <= LEVEL.edge + 0.02)
  }

  step(seconds: number) {
    const { level, other, order, out, hand } = this
    const isLeaving = this.wanted.isTaken || out.value > 0
    if (this.renewal && (isLeaving ? out.value > 0.97 : this.isAllGone)) {
      const { renewal } = this
      this.renewal = null
      this.wanted = { ...this.wanted, isTaken: false }
      out.jump(0)
      hand.jump(0)
      level.jump(LEVEL.gone)
      other.jump(0)
      renewal()
    }
    const { wanted, renewal } = this
    const wantedOrder = Number(wanted.front === 'new')
    // Nobody sees the order of the cards in the desk.
    if (this.isAllGone) order.jump(wantedOrder)
    out.aim(wanted.isTaken || (renewal && out.value > 0) ? 1 : 0)
    if (out.value === 0 && !wanted.isTaken) {
      const isUp = wanted.state === 'up' || wanted.state === 'sending'
      const mustSink = (this.isSlotTaken && wanted.state !== 'edge') || !!renewal || (order.target !== wantedOrder && !(wanted.state === 'up' && wanted.hasOther))
      // The slot holds a card that the server reads, so the card never comes up a little before it goes down.
      const place = wanted.state === 'sending' ? Math.min(LEVEL.sending, level.value) : LEVEL[wanted.state]
      level.aim(mustSink ? LEVEL.gone : place)
      other.aim(Number(wanted.hasOther && !mustSink && isUp))
    }
    const areUp = [level, other].every((spring) => spring.target === 1 && Math.abs(spring.value - 1) < 0.005)
    if (areUp && Math.abs(hand.value) < 0.5) order.aim(wantedOrder)
    // A card changes its place only while both are above the slot.
    if (order.isAtRest) {
      if (this.held > 0) this.held -= seconds
      else level.step(seconds)
      other.step(seconds)
    } else order.step(seconds)
    if (!this.isDragged) hand.step(seconds)
    out.step(seconds)
    if (this.onTurned && order.value === wantedOrder) {
      const { onTurned } = this
      this.onTurned = null
      onTurned()
    }
  }

  apply() {
    const place = (name: CardName, bottom: number, groove: number) => {
      const group = this.groups[name]
      const out = name === this.front ? this.out.value : 0
      const along = new Vector3(0, 1, 0).applyEuler(group.rotation)
      const s = bottom + (this.exit - bottom) * out
      group.position.set(0, 0, groove).addScaledVector(along, s)
      group.position.z += 90 * smooth(0.3, 1, out)
      group.visible = s > GONE + 3
    }
    const order = this.order.value
    const down = smooth(...STEPS.down, order)
    const across = GROOVE * (1 - 2 * smooth(...STEPS.across, order))
    const lean = smooth(...STEPS.lean, order)
    const up = smooth(...STEPS.up, order)
    // The way is the same in both directions: the card of the reader goes down, and the blank card steps over its place.
    const level = TIP + (FRONT - TIP) * this.level.value + this.hand.value
    const behind = GONE + (BEHIND - GONE) * this.other.value
    if (order === 0) {
      place('reader', level, GROOVE)
      place('new', behind, -GROOVE)
    } else if (order === 1) {
      place('new', level, GROOVE)
      place('reader', behind, -GROOVE)
    } else {
      place('reader', mix(mix(FRONT, GONE, down), BEHIND, up), across)
      place('new', mix(BEHIND, FRONT, lean), -across)
    }
    const high = Math.max(0, Math.min(1, (this.heightOf(this.front) - 4) / 100)) * (1 - smooth(0, 0.35, this.out.value))
    this.shades.visible = high > 0
    const [long, short] = this.shades.children
    long?.scale.set(1, 1, Math.max(0.01, high))
    short?.scale.set(1, 1, Math.max(0.01, Math.min(1, high * 2)))
    this.shadeCards()
  }

  private shadeCards() {
    const { foot, between } = this
    const apart = this.grooveOf('reader') - this.grooveOf('new')
    const first = apart > 0 || !this.groups.new.visible ? 'reader' : 'new'
    const second = first === 'reader' ? 'new' : 'reader'
    const lay = (shade: Mesh, name: CardName, along: number, size: number) => {
      const { rotation, position } = this.groups[name]
      shade.visible = size > 0.02
      shade.scale.y = Math.max(0.02, size)
      shade.rotation.copy(rotation)
      // The place on the front of the card, so far along it from its lower edge.
      shade.position.set(0, along, CARD.thickness / 2 + 0.12).applyEuler(rotation).add(position)
    }
    const top = this.heightOf(first)
    const isIn = this.out.value === 0
    lay(foot, first, 1 - this.bottomOf(first), isIn ? Math.min(1, Math.max(0, top - 4) / FOOT_SHADE) : 0)
    const left = this.heightOf(second) - Math.max(0, top)
    lay(between, second, Math.max(0, top) - this.bottomOf(second), isIn && this.groups[second].visible && Math.abs(apart) > 2 * CARD.thickness ? Math.min(1, Math.max(0, left - 1) / EDGE_SHADE) : 0)
  }

  /** The card that the reader sees completely, or the one that will be there soon. */
  get front(): CardName {
    return this.order.value < 0.5 ? 'reader' : 'new'
  }

  /** Where the card goes through the desk top. */
  private grooveOf(name: CardName): number {
    return this.groups[name].position.z + this.groups[name].position.y * Math.tan(DESK.lean)
  }

  private bottomOf(name: CardName): number {
    return this.groups[name].position.y / Math.cos(DESK.lean)
  }

  private heightOf(name: CardName): number {
    return this.bottomOf(name) + CARD.height
  }

  /** What the desk and the other card hide of a card, at its upper and at its lower edge, in millimeters. */
  hiddenOf(name: CardName): { top: number; bottom: number } {
    const [low, high] = [this.bottomOf(name), this.heightOf(name)]
    if (!this.groups[name].visible) return { top: 0, bottom: CARD.height }
    let [top, bottom] = [0, Math.max(0, 1.8 - low)]
    const other = name === 'reader' ? 'new' : 'reader'
    const isBehind = this.groups[other].visible && this.grooveOf(other) > this.grooveOf(name)
    if (isBehind) {
      const [from, to] = [this.bottomOf(other), this.heightOf(other)]
      if (to >= high) top = Math.max(0, high - Math.max(from, low))
      else bottom = Math.max(bottom, to - low)
    }
    return { top, bottom }
  }

  /** For the tests: how far the order of the cards is on its way. */
  get turn(): number {
    return this.order.value
  }

  get isMoving(): boolean {
    return [this.level, this.other, this.order, this.out, this.hand].some((spring) => !spring.isAtRest)
  }
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share

export const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}

/** A shadow that is strong at the slot and soft at its far end. The lamp of the desk is in front of the card. */
function shadeOnDesk(width: number, length: number, material: Material): Mesh {
  const geometry = new PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(0, 0.2, -length / 2)
  const uv = geometry.getAttribute('uv')
  const position = geometry.getAttribute('position')
  // The soft edge of the material is only at the far side.
  for (let index = 0; index < uv.count; index++) uv.setY(index, position.getZ(index) < -1 ? 0 : 0.09)
  return new Mesh(geometry, material)
}

/** A sheet of stiff paper with round corners and a thin edge that takes the light. Its middle is at the origin. */
export function roundedSheet({ width, height, thickness, corner }: { width: number; height: number; thickness: number; corner: number }): BufferGeometry {
  const rim = thickness * 0.32
  const [x, y] = [width / 2 - rim, height / 2 - rim]
  const shape = new Shape()
  shape.moveTo(-x + corner, -y)
  shape.lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, -y + corner)
  shape.lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y)
  shape.lineTo(-x + corner, y).quadraticCurveTo(-x, y, -x, y - corner)
  shape.lineTo(-x, -y + corner).quadraticCurveTo(-x, -y, -x + corner, -y)
  const geometry = new ExtrudeGeometry(shape, { depth: thickness - 2 * rim, bevelEnabled: true, bevelThickness: rim, bevelSize: rim, bevelSegments: 1, curveSegments: 6 }).translate(0, 0, -(thickness - 2 * rim) / 2)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / 1300, position.getY(index) / 325)
  // The cut upper edge takes the light of the lamp, and the lower one is dark. So a sheet in front of another one has a clear outline.
  const normal = geometry.getAttribute('normal')
  geometry.setAttribute('tint', new BufferAttribute(Float32Array.from({ length: position.count }, (_, index) => 1 + 0.3 * normal.getY(index)), 1))
  return geometry
}
