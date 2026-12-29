import type { LibraryCardView } from 'art-library-client'
import { Box3, Group, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { VERSION } from '../../version.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { smooth } from '../books/pose.ts'
import type { DeskGuest } from '../objects/DeskObject.ts'
import { Handled } from '../objects/handled.ts'
import { DESK } from '../deskPlan.ts'
import { PictureParts } from '../PictureParts.ts'
import { TextSheet } from '../objects/TextSheet.ts'
import type { GrabPoint, Grip, Hotspot } from '../objects/RoomObject.ts'
import { outlineOf, type Point } from '../papers/cutOut.ts'
import type { Rect } from '../papers/rect.ts'
import { BOARD, FOOT, SHOE } from './boardForm.ts'
import { BOX, NEAR_BOX } from './box/boxPlan.ts'
import type { BoxLook } from './box/boxLook.ts'
import { SignalBox } from './box/SignalBox.ts'
import { BrassKey } from './BrassKey.ts'
import { KeyCabinet, type CabinetLook } from './cabinet/KeyCabinet.ts'
import { CABINET, NEAR_CABINET } from './cabinet/cabinetPlan.ts'
import { isOutOfView, KEEPER_SIDE, KEY_PLACE, keyShare, nearestStop } from './keeperPlan.ts'
import type { KeyTag } from './keyTag.ts'
import { Ledger } from './Ledger.ts'
import { STAND } from './ledgerForm.ts'
import { LEDGER } from './ledgerPlan.ts'
import { LibraryCard } from './LibraryCard.ts'
import { LIBRARY_CARD, type CardSpot } from './libraryCardForm.ts'
import { linesOf } from './libraryCardText.ts'
import { NewReadersSign } from './NewReadersSign.ts'
import { unitOfPlace, type NearPlace } from './nearPlace.ts'
import { RACK, STAMP } from './rackForm.ts'
import { ARM_OUTLINES, REACH, SIGN } from './signForm.ts'
import type { Half, Mode } from './signTurn.ts'

/** What the app wants at the keeper's side. */
export interface KeeperState {
  /** The account has the role `ADMINISTRATOR` now. */
  isKeeper: boolean
  /** The reader is at the keeper's side, or on the way there. */
  isAtKeeper: boolean
  tag: KeyTag
}

/** A thing in the hand comes so near, in parts of the distance between the camera and the wall. The camera draws nothing in the last eighth of it. */
const NEAREST = 0.84

/** The way of the reader to the signal box or to the key cabinet, and back. First they lift their head, so they look over the things in front, and then they go near. */
const LEAN = { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 }
const [HEAD_UP, FORWARD] = [[0, 0.75], [0.12, 1]] as const
/** The things that the reader can come near to. */
const NEAR = { box: NEAR_BOX, cabinet: NEAR_CABINET } as const
export type NearThing = keyof typeof NEAR

/** The arm of the sign and its chain, on the desk top. */
const ARM_CORNERS = ARM_OUTLINES.map(({ left, right, low, high }) => [left, right].flatMap((x) => [low, high].map((y) => ({ x: SIGN.x + x, y, z: SIGN.z }))))
/** The box around the handle of the stamp in the rack. */
const STAMP_CORNERS = [-7.4, 7.4].flatMap((x) => [RACK.base, RACK.base + STAMP.height].map((y) => ({ x: RACK.x + STAMP.x + x, y, z: RACK.front + STAMP.z })))

/** The picture of the papers has this many times the pixels of the room, because the reader takes the ledger into the hand, and the sign is near. */
const SHARPNESS = 2

/** A shorter move of the hand on the board isn't a drag, in millimeters. */
const DRAG_MM = 3

/**
 * The 3D part of the keeper's side: the brass key and the walk along the desk. It holds no data of the administration.
 *
 * Invariant: without the role, the board with the key goes out of the view, and only then a card can come up. `join` tells then that
 * nothing of the keeper's side is in the room any more.
 */
export class KeeperSide implements RoomExtra, DeskGuest {
  readonly group = new Group()
  readonly kind = 'mover'
  readonly key: BrassKey
  readonly ledger: Ledger
  private readonly sign: NewReadersSign
  readonly card: LibraryCard
  readonly box: SignalBox
  readonly cabinet: KeyCabinet
  /** Where the reader is near, or was the last time. */
  private nearPlace: NearPlace = NEAR_BOX
  /** From 0 at the usual place of the reader to 1 near `nearPlace`. */
  private readonly near = new Handled(0, 0.0004, LEAN)
  /** The reader is near to the cabinet, or on the way there. */
  private isAtCabinet = false
  private onNear: (() => void) | null = null
  private onGone: () => void = () => undefined
  /** What the reader does at the end of the walk. */
  private onThere: (() => void) | null = null
  private readonly engine: Engine
  /** The things beside the board come into the view with the walk, so their pictures go to the graphics card while the card goes down before it. */
  private readonly sending: PictureParts
  /** The papers of the ledger and of the sign have one picture, so the film room keeps its budget of textures. */
  private papers: TextSheet | null = null
  private stops: readonly number[] = [KEEPER_SIDE.middle]
  /** The place of the board in the last step. */
  private boardWas: number | null = null
  private isSliding = false
  /** The card slot was in front of the reader in the last step. */
  private wasAtCard = true
  private state: KeeperState = { isKeeper: false, isAtKeeper: false, tag: 'NOTHING' }

  constructor(engine: Engine) {
    this.engine = engine
    // They go from room to room, and so does the keeper's side.
    const { shared } = engine
    this.sending = new PictureParts(engine.renderer)
    this.key = new BrassKey(shared)
    this.group.name = 'keeper'
    this.ledger = new Ledger((x, y, z) => engine.project(x, y, z), shared)
    this.sign = new NewReadersSign(shared, this.sending)
    this.card = new LibraryCard(shared)
    this.box = new SignalBox(shared, this.sending)
    this.cabinet = new KeyCabinet(shared, this.key.form, this.sending)
    this.group.add(this.key.group, this.ledger.group, this.sign.group, this.card.mesh, this.box.group, this.cabinet.group)
  }

  private get desk() {
    return this.engine.objects.desk
  }

  /**
   * The desk calls `step` from now on. Returns the function that ends it.
   *
   * @param onGone the key is out of the view, and the reader isn't at the keeper's side
   */
  join(onGone: () => void): () => void {
    this.onGone = onGone
    const leave = this.desk.addGuest(this)
    // Its forms would come to the graphics card in one frame of the walk with the ones of the stand.
    void this.engine.loadThing(this.cabinet.solids)
    return () => {
      leave()
      this.desk.releaseRail()
      this.desk.walkTo(0)
    }
  }

  /**
   * The window has another size. The reader stays at the same stop, or at the nearest one.
   *
   * @param away the place of the key board outside of the view
   */
  setStops(stops: readonly number[], away: number) {
    this.stops = stops
    this.key.away = away
    this.show()
    if (this.state.isAtKeeper) this.desk.walkTo(nearestStop(stops, this.desk.walk.wanted || KEEPER_SIDE.middle), true)
  }

  update(state: KeeperState) {
    const before = this.state
    this.state = state
    this.key.tag.setTag(state.tag)
    if (before.isAtKeeper !== state.isAtKeeper) this.walk(state.isAtKeeper ? (this.stops[0] ?? KEEPER_SIDE.middle) : 0)
    if (before.isKeeper !== state.isKeeper) this.desk.wakeGuests()
  }

  private walk(x: number) {
    if (prefersReducedMotion()) this.engine.fade()
    this.desk.walkTo(x, this.engine.isBeforeFirstPicture)
  }

  /** Does something when the reader stands at a stop of the keeper's side. Returns the function that forgets it. */
  whenThere(act: () => void): () => void {
    this.onThere = act
    this.desk.wakeGuests()
    return () => { this.onThere = null }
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

  get holdsCards(): boolean {
    const { way } = this.key
    if (!way.isAtRest) return true
    // A new key waits until the card is down. A key that has to go doesn't wait: the card makes way for it.
    if (this.state.isKeeper) return this.isAwaited
    return way.value === 1
  }

  /** The board isn't on the desk yet, and nothing is in its way. */
  private get isAwaited(): boolean {
    const { cards, walk } = this.desk
    return this.state.isKeeper && this.key.way.value === 0 && cards.isAllGone && walk.x === 0
  }

  private get pictures() {
    return [...this.box.pictures, ...this.card.pictures, ...(this.papers ? [this.papers.texture] : [])]
  }

  /** A keeper who only looks at the card needs none of the pictures, so they wait for the first walk. */
  private get isSending(): boolean {
    return this.state.isAtKeeper && this.desk.edge !== null && !this.sending.areThere(this.pictures)
  }

  /** The board goes along with the walk from its place beside the card, so a board that comes is there first. */
  get canWalk(): boolean {
    return this.key.way.isAtRest && !this.isAwaited && this.ledger.isHome && this.near.value === 0 && !this.isSending
  }

  get isMoving(): boolean {
    return this.holdsCards || this.isSending || this.key.isSwinging || this.ledger.isMoving || this.sign.isMoving || this.box.isMoving || this.cabinet.isMoving || !this.near.isAtRest
  }

  readonly step = (seconds: number) => {
    const { desk, key } = this
    const { way } = key
    const goal = Number(this.state.isKeeper)
    if (way.value !== goal || way.target !== goal) {
      // Nobody sees the desk, so the key is at its place when the desk comes.
      if (desk.edge === null || this.engine.isBeforeFirstPicture) {
        way.jump(goal)
        this.boardWas = null
      } else if (!way.isAtRest || (goal === 0 && desk.cards.isAllGone && desk.walk.isHome)) way.aim(goal)
      // The hook of the cord goes to the board first, and then the cord goes with the board.
      else if (this.isAwaited && desk.rail.reach(key.away - KEY_PLACE.halfWidth)) way.aim(goal)
    }
    way.step(seconds)
    if (this.isSending && desk.walk.x === 0) this.sending.sendNext(this.pictures)
    // Nobody sees the rest of the way, and the card comes only when the key and its board are gone.
    if (goal === 0 && !way.isAtRest && way.target === 0 && isOutOfView(key.boardX, key.away)) way.jump(0)
    // The board has its new place after the last step, see `show`.
    const moved = this.boardWas === null ? 0 : key.boardX - this.boardWas
    key.swing(seconds, seconds > 0 ? moved / seconds : 0)
    this.boardWas = key.boardX
    // The shoe of the board slides on the rail.
    if (moved !== 0 && !this.isSliding) playSound('slide-out', { weight: 0.2 })
    this.isSliding = moved !== 0
    this.ledger.step(seconds)
    this.sign.step(seconds)
    this.cabinet.step(seconds)
    this.box.canCover = this.cabinet.isShut
    this.box.step(seconds)
    this.cabinet.setOpen(this.isAtCabinet && this.box.isBare)
    this.cabinet.group.visible = !this.box.isUnderCloth
    this.near.step(seconds)
    if (this.near.value === 1) {
      this.onNear?.()
      this.onNear = null
    }
    if (goal === 0 && way.value === 0 && desk.walk.isHome && this.ledger.isHome) this.onGone()
  }

  readonly show = () => {
    const { key, desk } = this
    key.apply(keyShare(this.stops, desk.walk.x))
    // A walk without a way, and a new print beside the reader.
    if (desk.walk.x !== 0 && this.isSending) this.sending.finish(this.pictures)
    const { view, camera } = this.engine.rig
    // The words of the ledger need the place of the desk in this frame.
    this.group.position.copy(desk.group.position)
    this.box.setAbove(view.height)
    this.cabinet.setAbove(view.height)
    this.ledger.place({ ...view, y: camera.position.y }, desk.group.position)
    if (this.onThere && this.state.isAtKeeper && !desk.walk.isHome && !desk.walk.isMoving) {
      const act = this.onThere
      this.onThere = null
      act()
    }
    if (desk.walk.isHome && !this.wasAtCard) this.release()
    this.wasAtCard = desk.walk.isHome
    if (key.way.value > 0) desk.rail.carry({ left: key.boardX - KEY_PLACE.halfWidth, right: key.boardX + KEY_PLACE.halfWidth })
  }

  /** The keeper's side goes along with the desk top. */
  place() {
    this.group.position.copy(this.desk.group.position)
    const isInView = this.desk.edge !== null
    if (this.group.visible && !isInView) this.release()
    this.group.visible = isInView
    this.group.updateMatrixWorld()
  }

  /**
   * Frees the pictures of the keeper's side on the graphics card, as the desk does it: when the reader is back at the card, and when the desk goes. The tag
   * of the key also stands beside the card, so the next frame uploads its small picture again.
   */
  private release() {
    for (const thing of [this.key.tag, this.card, this.box]) thing.release()
    this.papers?.texture.dispose()
    this.sending.startAgain()
  }

  get texts(): readonly string[] {
    return [...(this.papers?.texts ?? []), ...this.card.texts, ...this.box.texts]
  }

  print(density: number) {
    this.key.tag.print(density)
    this.papers?.texture.dispose()
    const { texts } = this.ledger
    const ofSign = this.sign.texts
    this.papers = new TextSheet([...texts, ...ofSign, ...this.cabinet.texts], density * SHARPNESS, { hasGround: true })
    this.ledger.setPicture(this.papers)
    this.sign.setPicture(this.papers, texts.length)
    this.cabinet.setPicture(this.papers, texts.length + ofSign.length)
    this.card.print(density)
    this.box.print(density)
  }

  private spot(x: number, y: number, z: number, width: number, height: number, depth: number, order: number): Hotspot {
    const low = new Vector3(x, y, z).add(this.group.position)
    return { order, box: new Box3(low, low.clone().add(new Vector3(width, height, depth))) }
  }

  get keySpot(): Hotspot {
    return { ...this.spot(this.key.boardX - SHOE.width / 2 - 1, -2, KEY_PLACE.z - 20, SHOE.width + 2, BOARD.height + SHOE.top + FOOT.floor + 4, 30, 26), onHover: this.answer }
  }

  /** The hand takes the ledger from its stand, or puts it back. */
  setLedgerInHand(isInHand: boolean) {
    this.ledger.setInHand(isInHand)
    this.desk.wakeGuests()
  }

  /** The ledger has other pages, so the room draws a new picture. */
  ledgerChanged() {
    this.desk.wakeGuests()
  }

  /** The closed ledger with its stand. */
  get ledgerSpot(): Hotspot {
    return this.spot(STAND.x - STAND.half, 0, STAND.front - LEDGER.height, 2 * STAND.half, 90, LEDGER.height + 12, 27)
  }

  /** The keyboard comes to the ledger, so the walk stops in front of it. */
  showLedger() {
    if (!this.state.isAtKeeper) return
    const stop = nearestStop(this.stops, STAND.x)
    if (this.desk.walk.wanted !== stop) this.walk(stop)
  }

  /** @param offered the mode of the first motion, or `null` */
  showMode(mode: Mode | null, offered: Mode | null) {
    if (this.sign.show(mode, offered)) this.desk.wakeGuests()
  }

  /** One half of the sign "New readers". A press turns the side beside it to the front. */
  signSpot(half: Half): Hotspot {
    return this.spot(half === 'left' ? SIGN.x - SIGN.side / 2 : SIGN.x, SIGN.low, SIGN.z, SIGN.side / 2, SIGN.height, SIGN.side / 3, 28)
  }

  /** The keyboard comes to the sign, so the walk stops in front of it. */
  showSign() {
    if (!this.state.isAtKeeper) return
    const stop = nearestStop(this.stops, SIGN.x)
    if (this.desk.walk.wanted !== stop) this.walk(stop)
  }

  /** @param look what the server says about the contact with other libraries */
  showBox(look: BoxLook) {
    if (this.box.show(look)) this.desk.wakeGuests()
  }

  /** The reader comes near to a thing, or goes back to the usual place with `null`. @param onNear called when the thing fills the window */
  setNear(thing: NearThing | null, onNear?: () => void) {
    this.onNear = onNear ?? null
    const isNear = thing !== null
    if (isNear) this.nearPlace = NEAR[thing]
    this.isAtCabinet = thing === 'cabinet'
    this.cabinet.setOpen(this.isAtCabinet && this.box.isBare)
    this.desk.wakeGuests()
    if (this.near.target === Number(isNear)) return
    if (prefersReducedMotion()) {
      this.engine.fade()
      this.near.jump(Number(isNear))
    } else this.near.aim(Number(isNear))
    this.desk.wakeGuests()
  }

  /** The desk comes to the reader until the near thing fills the window. The room behind it stays where it is. */
  lean(usual: Readonly<Vector3>): Vector3 | null {
    const share = this.near.value
    if (share === 0) return null
    const { x, y } = this.engine.rig.camera.position
    const depth = this.engine.rig.view.distance - this.distanceFromNear
    const { lookAt } = this.nearPlace
    const [up, forward] = [smooth(...HEAD_UP, share), smooth(...FORWARD, share)]
    return new Vector3(usual.x + (x - lookAt.x - usual.x) * up, usual.y + (y - lookAt.y - usual.y) * up, usual.z + (depth - lookAt.z - usual.z) * forward)
  }

  /** From the camera to the front of the near thing, when it fills the window. */
  private get distanceFromNear(): number {
    const { distance, height } = this.engine.rig.view
    return ((window.innerHeight / height) * distance) / unitOfPlace(this.nearPlace, { width: window.innerWidth, height: window.innerHeight })
  }

  /** The depth of a paper before the near thing: in the middle between the nearest depth that the camera draws and what stands out of the thing. */
  get depthBeforeNear(): number {
    const { rig } = this.engine
    return rig.view.distance - (rig.camera.near + this.distanceFromNear - this.nearPlace.out) / 2
  }

  /** @param look what the server says about the key of this library */
  showCabinet(look: CabinetLook) {
    if (this.cabinet.show(look)) this.desk.wakeGuests()
  }

  /** The complete signal box above the ledger. */
  get boxSpot(): Hotspot {
    return this.spot(BOX.x - BOX.width / 2, BOX.foot, BOX.z - BOX.depth, BOX.width, BOX.height - BOX.foot, BOX.depth, 27)
  }

  /** The complete key cabinet at the right of the signal box. */
  get cabinetSpot(): Hotspot {
    return this.spot(CABINET.x - CABINET.width / 2, CABINET.foot, CABINET.z - CABINET.depth, CABINET.width, CABINET.height - CABINET.foot, CABINET.depth, 27)
  }

  /** The keyboard comes to the key cabinet, so the walk stops in front of it. */
  showCabinetPlace() {
    if (!this.state.isAtKeeper) return
    const stop = nearestStop(this.stops, CABINET.x)
    if (this.desk.walk.wanted !== stop) this.walk(stop)
  }

  /** The keyboard comes to the signal box, so the walk stops in front of it. */
  showBoxPlace() {
    if (!this.state.isAtKeeper) return
    const stop = nearestStop(this.stops, BOX.x)
    if (this.desk.walk.wanted !== stop) this.walk(stop)
  }

  /** @param facts what is on the card of the library, or `null` before the first answer of the server */
  writeCard(facts: LibraryCardView | null) {
    this.card.write(facts ? linesOf(facts, VERSION) : [])
    this.desk.wakeGuests()
  }

  /** While the card is in the hand, its block on the desk is empty. */
  setCardInHand(isInHand: boolean) {
    this.card.mesh.visible = !isInHand
    this.desk.wakeGuests()
  }

  get cardSpot(): Hotspot {
    const { x, z, width, height, foot } = LIBRARY_CARD
    return this.spot(x - width / 2, foot, z - 6, width, height, 8, 27)
  }

  /** A place on the desk top, on the window. `scale` is the number of CSS pixels for one millimeter there. */
  onWindow({ x, y, z }: Pick<CardSpot, 'x' | 'y' | 'z'>): Point & { z: number; scale: number } {
    const { position } = this.group
    const place = this.engine.project(x + position.x, y + position.y, z + position.z)
    return { x: place.x, y: place.y, z: z + position.z, scale: place.scale }
  }

  /** A point of the room, as the desk top sees it. */
  onDesk({ x, y }: Point, z: number) {
    const { position } = this.group
    return { x: x - position.x, y: y - position.y, z: z - position.z }
  }

  /** The depth where a thing with its real size has so many CSS pixels for one millimeter. It is always in front of the desk, and the camera still draws it. */
  depthForSize(unit: number): number {
    const { distance, height } = this.engine.rig.view
    const pixelsAtWall = window.innerHeight / height
    return Math.max(this.ledger.depthBeforeDesk, Math.min(distance * NEAREST, distance * (1 - pixelsAtWall / unit)))
  }

  /** The outlines on the window of the sign with its arm, the stamp, and the ledger, as far as they are in front of a depth. */
  outlinesBefore(depth: number): Point[][] {
    const things = [this.sign.corners(), ...ARM_CORNERS, STAMP_CORNERS, this.ledger.corners]
    return things
      .filter((corners) => Math.max(...corners.map(({ z }) => z)) + this.group.position.z > depth)
      .map((corners) => outlineOf(corners.map((corner) => this.onWindow(corner))))
  }

  /** The place of the sign on the window, with the space for its turn. */
  signOnWindow(): Rect {
    const { x, y, z } = this.group.position
    // The board is still on its way to the stop when the slip comes.
    const left = x + SIGN.x - (nearestStop(this.stops, this.desk.walk.wanted) - this.desk.walk.x)
    const front = z + SIGN.z + REACH
    const [low, high] = [this.engine.project(left - REACH, y + SIGN.low, front), this.engine.project(left + REACH, y + SIGN.low + SIGN.height, front)]
    return { left: low.x, top: high.y, width: high.x - low.x, height: low.y - high.y }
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

  /** `front` is the depth of the nearest point of all things in the room. */
  probe() {
    const { way, metal, boardX } = this.key
    const box = new Box3().setFromObject(metal).translate(this.group.position.clone().negate())
    return { stops: this.stops, way: way.value, x: boardX, rail: this.desk.rail.probe(), isLedgerHome: this.ledger.isHome, near: this.near.value, box: this.box.probe(), cabinet: this.cabinet.probe(), front: new Box3().setFromObject(this.group).max.z, metal: { min: box.min.toArray(), max: box.max.toArray() } }
  }

  dispose() {
    this.cabinet.dispose()
    this.key.dispose()
    this.ledger.dispose()
    this.sign.dispose()
    this.card.dispose()
    this.box.dispose()
    this.papers?.texture.dispose()
    this.sending.dispose()
  }
}
