import { Box3, Group, Vector3 } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import type { DeskGuest } from '../objects/DeskObject.ts'
import { DESK } from '../deskPlan.ts'
import type { GrabPoint, Grip, Hotspot } from '../objects/RoomObject.ts'
import { BOARD } from './boardForm.ts'
import { BrassKey } from './BrassKey.ts'
import { KEEPER_SIDE, KEY_PLACE, keyShare, nearestStop } from './keeperPlan.ts'
import type { KeyTag } from './keyTag.ts'

/** What the app wants at the keeper's side. */
export interface KeeperState {
  /** The account has the role `ADMINISTRATOR` now. */
  isKeeper: boolean
  /** The reader is at the keeper's side, or on the way there. */
  isAtKeeper: boolean
  tag: KeyTag
}

/** The hand hangs the key on the hook when it is so near to it, in parts of the walk. The ring has 2 mm around the hook. */
const NEAR = 0.0015
/** The desk moves when the hand holds the key this high. */
const HIGH = 0.6
/** A shorter move of the hand on the board isn't a drag, in millimeters. */
const DRAG_MM = 3

/**
 * The 3D part of the keeper's side: the brass key and the walk along the desk. It holds no data of the administration.
 *
 * Invariant: without the role, the key goes into the slot, and only then a card can come up. `join` tells then that
 * nothing of the keeper's side is in the room any more.
 */
export class KeeperSide implements RoomExtra, DeskGuest {
  readonly group = new Group()
  readonly kind = 'mover'
  readonly key: BrassKey
  private onGone: () => void = () => undefined
  private readonly engine: Engine
  private stops: readonly number[] = [KEEPER_SIDE.middle]
  /** The place of the walk in the last step. */
  private walked = 0
  private state: KeeperState = { isKeeper: false, isAtKeeper: false, tag: 'NOTHING' }

  constructor(engine: Engine) {
    this.engine = engine
    this.key = new BrassKey(engine.materials)
    this.group.name = 'keeper'
    this.group.add(this.key.group)
  }

  private get desk() {
    return this.engine.objects.desk
  }

  /**
   * The desk calls `step` from now on. Returns the function that ends it.
   *
   * @param onGone the key is in the slot, and the reader isn't at the keeper's side
   */
  join(onGone: () => void): () => void {
    this.onGone = onGone
    this.desk.setGuest(this)
    return () => {
      this.desk.setGuest(null)
      this.desk.walkTo(0)
    }
  }

  /** The window has another size. The reader stays at the same stop, or at the nearest one. */
  setStops(stops: readonly number[]) {
    this.stops = stops
    if (this.state.isAtKeeper) this.desk.walkTo(nearestStop(stops, this.desk.walk.wanted || KEEPER_SIDE.middle), true)
  }

  update(state: KeeperState) {
    const before = this.state
    this.state = state
    this.key.tag.setTag(state.tag)
    if (before.isAtKeeper !== state.isAtKeeper) this.walk(state.isAtKeeper ? (this.stops[0] ?? KEEPER_SIDE.middle) : 0)
    if (before.isKeeper !== state.isKeeper) this.desk.wakeGuest()
  }

  private walk(x: number) {
    if (prefersReducedMotion()) this.engine.fade()
    this.desk.walkTo(x, this.engine.isBeforeFirstPicture)
  }

  /** Goes to the next stop. @param step 1 is to the right, back to the card. Returns `false` at the last stop */
  goBy(step: 1 | -1): boolean {
    const index = this.stops.indexOf(nearestStop(this.stops, this.desk.walk.wanted))
    const next = this.stops[index - step]
    if (next === undefined) return false
    playSound('paper', { weight: 0.1 })
    this.walk(next)
    return true
  }

  /** The keyboard comes to the key, which stands near the first stop. */
  showKey() {
    const first = this.stops[0]
    if (this.state.isAtKeeper && first !== undefined && this.desk.walk.wanted !== first) this.walk(first)
  }

  /** The hand moves the board from stop to stop. A click on the board does nothing. */
  grabBoard(start: GrabPoint): Grip {
    const { walk } = this.desk
    const from = walk.x
    const last = this.stops.at(-1) ?? from
    const first = this.stops[0] ?? from
    // The point is on the plane of the bookcase, and the board is nearer to the reader.
    const { distance } = this.engine.rig.view
    const nearer = (distance - this.desk.group.position.z) / distance
    // The camera goes a little with the board, so the hand counts from the middle of the view.
    const handAt = ({ x }: GrabPoint) => (x - this.engine.rig.view.x) * nearer
    const handStart = handAt(start)
    let isDragged = false
    const placeAt = (point: GrabPoint) => Math.max(last, Math.min(first, from - handAt(point) + handStart))
    const settle = (x: number) => {
      if (isDragged && this.state.isAtKeeper) this.walk(nearestStop(this.stops, x))
    }
    return {
      move: (point) => {
        if (!this.state.isAtKeeper || (!isDragged && Math.abs(handAt(point) - handStart) < DRAG_MM)) return
        isDragged = true
        this.desk.walkTo(placeAt(point), true)
      },
      end: (point) => {
        settle(placeAt(point))
      },
      cancel: () => {
        settle(walk.x)
      },
    }
  }

  /** The key is at one of its two places when the difference is 0. */
  private get shareLeft(): number {
    const { x, wanted } = this.desk.walk
    return Math.abs(keyShare(this.stops, wanted) - keyShare(this.stops, x))
  }

  get needsSlot(): boolean {
    const { way } = this.key
    if (!way.isAtRest) return true
    // A new key waits until the card is down. A key that has to go doesn't wait: the card makes way for it.
    if (this.state.isKeeper) return way.value === 0 && this.desk.cards.isAllGone && this.desk.walk.isHome
    return way.value === 1
  }

  get isLifted(): boolean {
    return this.key.way.value === 0 || this.key.lift.value > HIGH || this.shareLeft < NEAR
  }

  get isMoving(): boolean {
    const { way, lift } = this.key
    // On the desk top, the lift is 0. So a key in the hand still has to go down.
    return this.needsSlot || lift.value !== 0 || this.key.isSwinging || (this.shareLeft >= NEAR && way.value === 1)
  }

  readonly step = (seconds: number) => {
    const { desk, key } = this
    const { way, lift } = key
    const goal = Number(this.state.isKeeper)
    if (way.value !== goal || way.target !== goal) {
      // Nobody sees the desk, so the key is at its place when the desk comes.
      if (desk.edge === null || this.engine.isBeforeFirstPicture) {
        way.jump(goal)
        lift.jump(0)
      } else if (!way.isAtRest || (desk.cards.isAllGone && desk.walk.isHome && lift.value === 0)) way.aim(goal)
    }
    way.step(seconds)
    key.setLifted(way.value === 1 && this.shareLeft >= NEAR)
    lift.step(seconds)
    key.swing(seconds, seconds > 0 ? (desk.walk.x - this.walked) / seconds : 0)
    this.walked = desk.walk.x
    if (goal === 0 && way.value === 0 && desk.walk.isHome) this.onGone()
  }

  readonly show = () => {
    this.key.apply(keyShare(this.stops, this.desk.walk.x))
  }

  /** The keeper's side goes along with the desk top. */
  place() {
    this.group.position.copy(this.desk.group.position)
    this.group.visible = this.desk.edge !== null
    this.group.updateMatrixWorld()
  }

  print(density: number) {
    this.key.tag.print(density)
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  get keySpot(): Hotspot {
    return { ...this.spot(this.key.boardX - BOARD.width / 2 - 4, -2, KEY_PLACE.z - 20, BOARD.width + 8, BOARD.height + 4, 30, 26), onHover: this.answer }
  }

  /** The key swings on its hook under the pointer. */
  private readonly answer = (isHovered: boolean) => {
    if (!isHovered) return
    this.key.touch()
    this.desk.start()
  }

  /** The complete desk top with its front, for the hand that moves it. */
  get boardSpot(): Hotspot {
    return this.spot(KEEPER_SIDE.left - 600, DESK.drawer.bottom - 20, DESK.back, 2400, -DESK.drawer.bottom + 20, DESK.front - DESK.back, 21)
  }

  probe() {
    const { way, lift, metal, boardX } = this.key
    const box = new Box3().setFromObject(metal).translate(this.group.position.clone().negate())
    return { stops: this.stops, way: way.value, lift: lift.value, x: boardX, metal: { min: box.min.toArray(), max: box.max.toArray() } }
  }

  dispose() {
    this.key.dispose()
  }
}
