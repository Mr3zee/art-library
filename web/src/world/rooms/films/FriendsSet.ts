import { Box3, Color, Group, Matrix4, Mesh, Texture, Vector3, type Material, type MeshStandardMaterial } from 'three'
import { tokens } from '../../../design/design.ts'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { playSound } from '../../../sound/player.ts'
import { createSolidMaterial } from '../../materials/solidMaterial.ts'
import { withPlainShadow } from '../../objects/plainShadow.ts'
import type { WordHost } from '../../objects/DeskBell.ts'
import type { Body, BodyParts, Hotspot } from '../../objects/RoomObject.ts'
import type { Point } from '../../papers/cutOut.ts'
import { SOLID } from '../../solidMarks.ts'
import { SoftSpring, Spring, type Motor } from '../../springs.ts'
import { startFor } from '../../friends/rackPlan.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, PLACES, placeX, RACK, SET, SLOT } from './friendsSetPlan.ts'
import { buildDrawnFilm, FILM_LENGTH, FilmWay, firstPull } from './drawnFilm.ts'
import { buildCartridge, buildGlass, buildKnob, buildLeafletTip, buildLetterBands, buildLooseBand, buildMetal, buildPrinted, buildReel, buildWood, KNOB, LAMP_POINT, LEAFLET_TIP, MOUTH_Y, REEL, WHEEL } from './friendsSetForms.ts'
import { planBlankWay, planHandWay, planPostWay, planPushWay, sideCorners, type HandPoint, type TurningWay } from './handWay.ts'
import { smooth } from '../../books/pose.ts'
import { nearOf, paintOf } from './paints.ts'
import { PartsMesh } from './PartsMesh.ts'
import { FriendsRow, type RowPart } from './rowChange.ts'
import { LOOP_BODIES, RowLoop } from './rowLoop.ts'
import { CASES, type CaseColor, type CartridgeLook } from './rowLooks.ts'
import { SetPicture } from './SetPicture.ts'
import { INSIDE_LENGTH, outOfSlot, planLetterWay, planSlotWay, PUSHED, SLOT_STRAIGHT, type SlotWay } from './slotWay.ts'
import { planTube, TUBE_SECONDS, type TubeShow } from './tube.ts'
import { TubePicture } from './TubePicture.ts'

/** What the papers hear from the set. */
interface SetListener {
  /** The catch of the slot holds the cartridge. */
  onIn?: () => void
  /** The cartridge of a visit is at its place in the row again. */
  onOut?: () => void
  /** The cartridge of the hand is at its place in the row again. */
  onHome?: () => void
  /**
   * The paper on the broad side of the taken cartridge moved.
   *
   * @param corners in millimeters of the room, in the order of a `Quad`, or `null` when no cartridge is in the hand
   */
  onSide?: (corners: readonly { x: number; y: number; z: number }[] | null, isStill: boolean) => void
  /** The leaflet of the taken cartridge moved. @param outlines on the window, and empty when it is gone */
  onCover?: (outlines: readonly (readonly Point[])[]) => void
  /** The rubber on the leaflet moved. @param outline on the window, or `null` when it is away */
  onRubber?: (outline: readonly Point[] | null) => void
}

/** The bodies: "You", the ones of the loop, "+ New", and the one that has no place in the row any more. */
const YOU = 0
const NEW = LOOP_BODIES + 1
const LEAVER = LOOP_BODIES + 2
const BODIES = LOOP_BODIES + 3
/** The loose band and the film are the last parts: while they are away, nothing draws their triangles. */
const [PRINTED, REEL_PART, TIP_PART, BAND_PART, FILM_PART] = [BODIES, BODIES + 1, BODIES + 2, BODIES + 3, BODIES + 4]
/** The hand brings a new cartridge to the row, and takes one away, so far in front of it. */
const HAND_Z = 60
/** A thing that the hand lets go falls, in millimeters and seconds. */
const FALL = 1500
/** The case of an accepted request takes the color of the friend in this time, in seconds. */
const FADE = [0.15, 0.85] as const
const [FIXED, WHEEL_PART] = [0, 1]
/** Under the pointer, a cartridge comes forward by this way. */
const PEEK_MM = 5
/** A letter that nobody opened stands so far in front of the others. */
const NEW_LETTER_MM = 4
/** The thumb wheel turns by its circumference: a step moves the row by one place. */
const WHEEL_TURN = (placeX(1) - placeX(0)) / WHEEL.radius
/** One pixel of the window has so many pixels of the picture, so the edges of the letters stay sharp near the eye. */
const SHARPNESS = 1.5

/** The way to the slot is long: up to 40 cm in the room. */
const SLOT_SECONDS = 0.9
/** The knob turns with the click, because it is on the shaft of the catch. */
const KNOB_TURN = (80 * Math.PI) / 180
/** The reel turns so far in one second, and it needs this time to its full speed and to its stop. */
const REEL_SPEED = 2.6
const REEL_TAKES = 0.5
/** The catch takes the cartridge from the hand here and pulls it in. This is the click. */
const CLICK_MM = 5
/** Nobody sees so small a step of a thing that moves. */
const SAME_MM = 1
/** How bright a white part of the tube is. */
const TUBE_LIGHT = 1.25

/** Where the cartridge of a visit is, or where it goes. */
export type SlotState = 'row' | 'hand' | 'in' | 'half' | 'falls' | 'posted'

/** A cartridge that is out of the row, and its way: from the row to the hand, from the row into the slot, or from the hand into the slot. */
interface Out {
  id: string
  kind: 'hand' | 'slot' | 'push'
  way: SlotWay | TurningWay
  state: SlotState
  /** What comes when it is in the hand. */
  next: 'in' | 'row' | null
  /** It was on its way to the slot, so the hand let it go. */
  isVisit: boolean
  /** The rubber took its name away, so it goes into the closed half. */
  isBlank?: boolean
  /** It has another place in the row now: the row closes the old one and opens the new one while the hand waits. */
  home?: 'close' | 'turn'
  /** What it is at its new place. An accepted request is a friend. */
  look?: CartridgeLook
  /** An accepted request: the friend that it becomes, and the seconds since its band began to slide. */
  friend?: { look: CartridgeLook; seconds: number }
  /** Its friend is still there, see `bringBack`. */
  comesBack?: boolean
}

/** The television set for friends and the rack with a cartridge for each of them. */
export class FriendsSet implements Body, WordHost {
  readonly group = new Group()
  readonly hotspot: Hotspot
  onMove: () => void = () => undefined
  /** The lists that the row shows, see `FriendsSetObject.ts`. */
  source: { cards: unknown; links: unknown; letters: unknown } = { cards: null, links: null, letters: null }
  /** The friends were loaded at the last change. */
  hasList = false
  private readonly motor: Motor
  private readonly nearLight: { value: number }
  private readonly metal: PartsMesh
  private readonly printed: PartsMesh
  private readonly knob: Mesh
  private readonly print3D: Material & Pick<MeshStandardMaterial, 'map'>
  private readonly right: { x: number; y: number }
  private readonly loop = new RowLoop()
  private readonly peeks = Array.from({ length: BODIES }, () => new Spring(0, 0.01, tokens['motion.follow']))
  /** How far each unopened letter stands in front of the others. */
  private readonly stands = new Map<string, Spring>()
  private picture: SetPicture | null = null
  private density = 0
  /** The words of the telephone are in the print of the set. */
  private guest: Parameters<WordHost['hostWords']> | null = null
  private readonly row = new FriendsRow(this.loop)
  /** The reader wants a cartridge while the row still moves. */
  private later: { id: string; run: () => void } | null = null
  private readonly film = new Spring(0, 0.05, tokens['motion.settle'])
  private readonly filmWay = new FilmWay()
  /** How far the leaflet stands out of "You". */
  private readonly tip = new Spring(0, 0.02, tokens['motion.settle'])
  private isAsking = false
  private fallSeconds = 0
  /** Below the window, in millimeters, and the space beside the cartridge in the hand. */
  private outside = { below: -200, space: 60 }
  private you: CartridgeLook | null = null
  private blank: CartridgeLook | null = null
  private friends: readonly CartridgeLook[] = []
  private plates = { friends: '', letters: '' }
  private lettersOf: (names: readonly string[]) => string = () => ''
  /** What the picture has at the place of each body. */
  private readonly written = Array.from({ length: BODIES }, () => '')
  private readonly dressed = Array.from({ length: BODIES }, () => '')
  private wheel = 0
  private out: Out | null = null
  private hand: HandPoint = { x: 0, y: 0, z: 200, turn: -Math.PI / 2 }
  private isShown = false
  /** The hand holds the cartridge beside its usual place, in millimeters. */
  private readonly aside = { x: new Spring(0, 0.02, tokens['motion.settle']), y: new Spring(0, 0.02, tokens['motion.settle']) }
  /** The cartridge turns to its narrow side and back. The words change while nobody sees them. */
  private readonly over = new Spring(0, 0.002, tokens['motion.settle'])
  private onEdge: (() => void) | null = null
  private readonly watchers = new Set<() => void>()
  private readonly along = new SoftSpring(0, 0.05, { duration: SLOT_SECONDS, bounce: 0 }, tokens['motion.take'])
  /** The spring behind the slot: how far it has the cartridge. */
  private readonly spring = new Spring(0, 0.01, tokens['motion.catch'])
  private readonly turn = new Spring(0, 0.002, tokens['motion.settle'])
  private reel = { angle: 0, speed: 0, isOn: false }
  /** The picture of the tube is there only while the tube shows something. The dark glass has two colors of the print. */
  private tube: TubePicture | null = null
  private readonly glassForm = buildGlass()
  private readonly litGlass = Array.from(this.glassForm.getAttribute('uv').array)
  private readonly tubeLight = { uNight: { value: 0 }, uNightPage: { value: new Color(TUBE_LIGHT, TUBE_LIGHT, TUBE_LIGHT) }, uDayPage: { value: 0 }, uOwnLight: { value: 0 } }
  private readonly glass = createSolidMaterial({ color: 'white', map: new Texture(), roughness: 0.14, metalness: 0.1 }, { isMetal: true, isTinted: false, night: this.tubeLight })
  private tubeShow: { show: TubeShow; seconds: number; words: string; before: 'line' | 'room' | 'snow'; onEnd: (() => void) | null } = { show: 'dark', seconds: 0, words: '', before: 'line', onEnd: null }
  private readonly listeners = new Set<SetListener>()
  /** The row got a list already, so the reader can have seen it without friends. */
  private isRowKnown = false
  /** The last row that it got, see `setRow`. */
  private looks = ''
  private covers: readonly (readonly Point[])[] = []
  private readonly matrix = new Matrix4()

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.nearLight = nearOf(paintOf(materials, 'print'))
    this.right = { x: room.bookcase.right, y: room.bookcase.top }
    this.group.position.set(this.right.x, this.right.y, 0)
    const { form, casters } = buildWood()
    const wood = withPlainShadow(form, casters, materials.veneer)
    const { fixed, wheel } = buildMetal()
    this.metal = new PartsMesh([[{ geometry: fixed, slot: 'fixed' }], [{ geometry: wheel, slot: 'wheel' }]])
    this.printed = new PartsMesh([...Array.from({ length: BODIES }, (_, body) => [...buildCartridge(body !== NEW), ...(body === YOU || body === NEW ? [] : buildLetterBands())]), buildPrinted(), buildReel(), buildLeafletTip(), buildLooseBand(), buildDrawnFilm()], (part) => (part < BODIES ? `cartridge ${String(part)}` : part === TIP_PART ? `cartridge ${String(YOU)}` : part === FILM_PART || part === BAND_PART ? null : undefined))
    // The shader is made before the picture, and only with a picture it reads one.
    this.print3D = Object.assign(paintOf(materials, 'print'), { map: new Texture() })
    this.knob = new Mesh(buildKnob(), paintOf(materials, 'orange'))
    this.knob.position.set(KNOB.x, KNOB.y, KNOB.z)
    const cases = new Mesh(this.printed.geometry, this.print3D)
    this.group.add(wood, new Mesh(this.metal.geometry, materials.brass), new Mesh(this.glassForm, this.glass), cases, this.knob)
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    this.printed.castShadow(cases)
    this.metal.place(FIXED, this.matrix.identity())
    this.printed.place(PRINTED, this.matrix.identity())
    this.printed.place(REEL_PART, this.matrix.makeTranslation(REEL.x, REEL.y, REEL.z))
    const { position } = this.group
    // From far, the set and its rack are one thing: a press on a cartridge brings the reader near too.
    this.hotspot = { order: 1, box: new Box3(new Vector3(OUTLINE.left, 0, FRONT_Z - RACK.depth), new Vector3(OUTLINE.right, OUTLINE.height, FRONT_Z + 9)).translate(position) }
    this.show()
  }

  /** The place of a cartridge in the row, from "You" at 0 to "+ New". `null` for one in the closed half. */
  placeOf(id: string): number | null {
    if (id === this.you?.id) return 0
    if (id === this.blank?.id) return PLACES - 1
    const at = this.row.open.findIndex((look) => look.id === id)
    return at === -1 ? null : at + 1
  }

  /** Where the pointer finds the cartridge of a place. */
  boxOf(place: number): Box3 {
    const half = (placeX(1) - placeX(0)) / 2
    return new Box3(new Vector3(placeX(place) - half, CARTRIDGE.above, LANE_Z.open - CARTRIDGE.depth / 2), new Vector3(placeX(place) + half, CARTRIDGE.above + CARTRIDGE.height + 2, FRONT_Z + PEEK_MM)).translate(this.group.position)
  }

  /** The thumb wheel in the front of the base. */
  get wheelBox(): Box3 {
    return new Box3(new Vector3(WHEEL.x - WHEEL.radius, 0, FRONT_Z - 4), new Vector3(WHEEL.x + WHEEL.radius, CARTRIDGE.above, FRONT_Z + 4)).translate(this.group.position)
  }

  /** The slot with the rim around it. */
  get slotBox(): Box3 {
    return new Box3(new Vector3(SLOT.x - SLOT.width / 2, SLOT.bottom, FRONT_Z - 1), new Vector3(SLOT.x + SLOT.width / 2, SLOT.bottom + SLOT.height, FRONT_Z + PUSHED.half)).translate(this.group.position)
  }

  /** The friends, the sent requests, and the invites, in the order of the row. */
  get order(): readonly string[] {
    return this.row.ids
  }

  /** The names in the eight places that move. */
  get openNames(): string[] {
    return this.row.open.filter((look) => look.case !== 'mailer' && !look.letter).map(({ name }) => name)
  }

  /** A cartridge comes into the row or leaves it. */
  get isChanging(): boolean {
    return this.row.isChanging
  }

  /** No cartridge is out of the row. */
  get isHome(): boolean {
    return this.out === null
  }

  /** @returns stops it */
  follow(listener: SetListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** @param onMove runs when the row, the hand, or the camera moves. @returns stops it */
  watch(onMove: () => void): () => void {
    this.watchers.add(onMove)
    return () => {
      this.watchers.delete(onMove)
    }
  }

  /** The camera moved. @param nearShare 1 in the near view */
  place(nearShare: number) {
    this.nearLight.value = nearShare
    if (this.canChange) this.motor.start(this.step)
    this.tellSide()
    for (const watcher of this.watchers) watcher()
  }

  get start(): number {
    return this.loop.start
  }

  /** The same row again draws no frame. @param friends in the order of the row @param isFirst the list wasn't there before */
  setRow(you: CartridgeLook, friends: readonly CartridgeLook[], blank: CartridgeLook, isFirst: boolean) {
    const looks = JSON.stringify([you, friends, blank])
    if (looks === this.looks && !isFirst) return
    this.looks = looks
    this.you = you
    this.blank = blank
    this.friends = friends
    if (isFirst && this.isRowKnown && !prefersReducedMotion()) this.row.arrive(friends)
    else this.row.set(friends, isFirst || prefersReducedMotion())
    this.isRowKnown = true
    this.show()
    this.motor.start(this.step)
  }

  /** @param lettersOf the text for the names in the open places. The row can go on by itself. */
  setPlates(friends: string, lettersOf: (names: readonly string[]) => string) {
    this.lettersOf = lettersOf
    this.tellPlates(friends)
  }

  private tellPlates(friends = this.plates.friends) {
    const letters = this.lettersOf(this.openNames)
    if (this.plates.friends === friends && this.plates.letters === letters) return
    this.plates = { friends, letters }
    this.writePlates()
    this.motor.redraw()
  }

  /** The server refused a change, so a cartridge that fell comes into the row again. */
  bringBack() {
    if (this.out?.state === 'falls' || this.out?.isBlank) this.out.comesBack = true
    else this.row.set(this.friends, prefersReducedMotion())
    this.show()
    this.motor.start(this.step)
  }

  /** @param isAsking friends see nothing until the reader answers, so the leaflet stands out of "You" */
  askForSharing(isAsking: boolean) {
    if (this.isAsking === isAsking) return
    this.isAsking = isAsking
    this.motor.start(this.step)
  }

  /** The row goes to its place with this friend. */
  bring(id: string) {
    const index = this.row.looks.findIndex((look) => look.id === id)
    if (index !== -1) this.goTo(startFor(index, this.loop.start, this.row.looks.length))
  }

  goTo(start: number) {
    if (this.row.isChanging) return
    this.loop.goTo(start)
    if (prefersReducedMotion()) this.loop.finish()
    this.show()
    this.motor.start(this.step)
  }

  /** A finger lies on a cartridge. @param id `null` when it leaves the row */
  peek(id: string | null) {
    const place = id === null ? null : this.placeOf(id)
    for (const [body, spring] of this.peeks.entries()) spring.aim(place !== null && body === this.bodyAt(place) ? PEEK_MM : 0)
    this.motor.start(this.step)
  }

  /** Where a taken cartridge stands in front of the reader. The window can have a new size while one is there. */
  setHand(point: HandPoint, outside: { below: number; space: number }) {
    this.hand = point
    this.outside = outside
    const { out } = this
    if (!out || out.kind === 'slot' || out.state === 'falls') return
    const share = this.along.value / out.way.length
    if (out.kind === 'push') out.way = out.state === 'posted' ? planPostWay(point) : planPushWay(point)
    else {
      const place = this.placeOf(out.id)
      if (out.isBlank) out.way = planBlankWay(point)
      else if (place !== null) out.way = planHandWay(place, point)
    }
    this.along.hold(share * out.way.length, 0)
    this.sendOut()
  }

  cover(outlines: readonly (readonly Point[])[]) {
    this.covers = outlines
    this.tellCover()
  }

  coverWithRubber(outline: readonly Point[] | null) {
    for (const listener of this.listeners) listener.onRubber?.(outline)
  }

  tellCover() {
    for (const listener of this.listeners) listener.onCover?.(this.covers)
  }

  /** Moves the cartridge in the hand aside, for the leaflet that comes out of it. */
  setAside({ x, y }: { x: number; y: number }) {
    if (this.aside.x.target === x && this.aside.y.target === y) return
    this.aside.x.aim(x)
    this.aside.y.aim(y)
    this.motor.start(this.step)
  }

  /** The cartridge is at its place in front of the reader. The reader doesn't see the last part of the springs. */
  get isAtHand(): boolean {
    const { out, along, over, aside } = this
    return out?.kind === 'hand' && out.state === 'hand' && over.isAtRest && [along, aside.x, aside.y].every(({ value, target }) => Math.abs(target - value) < SAME_MM)
  }

  /** Where the cartridge is on its way. The part to the side counts only near the hand. */
  private atHand({ way }: Out, along: number) {
    const at = way.at(along)
    const turn = at.turn ?? 0
    const share = turn / this.hand.turn
    return { x: at.x + this.aside.x.value * share, y: at.y + this.aside.y.value * share - this.fallen, z: at.z, turn: this.turnOf(turn) }
  }

  /** The cartridge comes to the reader and turns its broad side. Its friend is in the row, see `bring`. */
  take(id: string) {
    if (this.waitForRow(id, () => { this.take(id) })) return
    const place = this.placeOf(id)
    if (this.out ? this.out.id !== id || this.out.kind !== 'hand' : place === null) return
    if (!this.out && place !== null) {
      this.along.jump(0)
      this.out = { id, kind: 'hand', way: planHandWay(place, this.hand), state: 'hand', next: null, isVisit: false }
    }
    if (this.out) Object.assign(this.out, { state: 'hand', next: null })
    this.sendOut()
  }

  /** Pushes the cartridge of a friend into the slot, from the hand or from the row. The friend is in the row, see `bring`. */
  insert(id: string) {
    if (this.waitForRow(id, () => { this.insert(id) })) return
    if (!this.out) {
      const place = this.placeOf(id)
      if (place === null) return
      this.along.jump(0)
      this.out = { id, kind: 'slot', way: planSlotWay(place), state: 'in', next: null, isVisit: true }
    }
    const { out } = this
    if (out.id !== id) return
    out.isVisit = true
    if (out.kind === 'hand') Object.assign(out, { state: 'hand', next: 'in' })
    else Object.assign(out, { state: 'in', next: null })
    this.spring.aim(0)
    this.sendOut()
  }

  /** The spring behind the slot pushes the cartridge out by a half, so the reader can push it in again. */
  pushHalfOut() {
    if (!this.out || this.out.kind === 'hand') return
    this.out.state = 'half'
    this.sendOut()
  }

  /** A cartridge that moves along the row can't leave it. */
  private waitForRow(id: string, run: () => void): boolean {
    this.later = !this.out && (this.loop.isMoving || this.row.isChanging) ? { id, run } : null
    return this.later !== null
  }

  /** The pulls that end a friendship. @param pull the first one shows the film, and `null` puts it back */
  pullFilm(pull: 'first' | null) {
    this.film.aim(pull ? firstPull(this.outside.space) : 0)
    this.motor.start(this.step)
  }

  /** The blank goes to the others in the closed half. The row makes room for it first. */
  putAway() {
    const { out } = this
    if (out?.kind !== 'hand' || out.isBlank) return
    out.isBlank = true
    if (prefersReducedMotion()) {
      this.endOut()
      return
    }
    this.row.makeRoom(out.id)
    out.way = planBlankWay(this.hand)
    this.along.jump(out.way.length)
    this.motor.start(this.step)
  }

  /** The second pull draws all of the film out. Then the hand lets the cartridge go, and it falls out of the view. */
  letFall() {
    const { out } = this
    if (out?.kind !== 'hand' || out.state === 'falls') return
    Object.assign(out, { state: 'falls', next: null })
    this.fallSeconds = 0
    this.film.aim(FILM_LENGTH)
    if (prefersReducedMotion()) this.endOut()
    this.motor.start(this.step)
  }

  private fall(seconds: number) {
    if (this.out?.state !== 'falls' || Math.abs(this.film.target - this.film.value) > SAME_MM) return
    this.fallSeconds += seconds
    // The film hangs below the cartridge.
    if (this.hand.y - this.fallen + CARTRIDGE.height + FILM_LENGTH / 2 < this.outside.below) this.endOut()
  }

  private get fallen(): number {
    return (FALL * this.fallSeconds ** 2) / 2
  }

  /** The cartridge of the hand has no place in the row any more. */
  private endOut() {
    const { out } = this
    if (!out) return
    this.out = null
    this.fallSeconds = 0
    this.film.jump(0)
    this.along.jump(0)
    this.row.drop(out.id)
    // The next list can have its friend again.
    this.looks = ''
    if (out.comesBack) this.row.set(this.friends, prefersReducedMotion())
    // The blank stands behind the opening, and the change of the row takes it over in the same frame.
    if (this.canChange) this.beginChange()
    for (const listener of this.listeners) listener.onHome?.()
  }

  /** The cartridge in the hand goes to the place of this one in the row. Its list is there already. */
  private bringHome(look: CartridgeLook) {
    const { out, row } = this
    if (out?.kind !== 'hand') return
    Object.assign(out, { state: 'hand', next: null, look, home: 'close' })
    if (prefersReducedMotion()) {
      row.set(this.friends, true)
      out.id = look.id
      out.home = 'turn'
    } else {
      row.closePlace(out.id)
      out.id = look.id
    }
    this.sendOut()
  }

  private goHome(out: Out) {
    const { row, loop } = this
    if (out.home === 'close' && out.look) {
      row.openPlace(out.look)
      out.home = 'turn'
      return
    }
    const place = this.placeOf(out.id)
    if (place === null) {
      this.bring(out.id)
      if (!loop.isMoving && this.placeOf(out.id) === null) this.endOut()
      return
    }
    delete out.home
    delete out.look
    Object.assign(out, { way: planHandWay(place, this.hand), state: 'row' })
    this.along.jump(out.way.length)
    this.sendOut()
  }

  /** The request in the hand is accepted: its band slides off, the case takes its color, and then it goes to its place in the alphabet. */
  befriend(id: string) {
    const { out } = this
    const look = this.friends.find((friend) => friend.id === id)
    if (out?.kind !== 'hand' || out.friend || !look) return
    if (prefersReducedMotion()) {
      this.bringHome(look)
      return
    }
    out.friend = { look, seconds: 0 }
    this.motor.start(this.step)
  }

  /** @returns `false` when no band slides */
  private slideBand(seconds: number): boolean {
    const { out } = this
    if (!out?.friend) return false
    out.friend.seconds += seconds
    const isAway = this.hand.y - this.bandFall + CARTRIDGE.height < this.outside.below
    if (!isAway || out.friend.seconds < FADE[1]) return true
    const { look } = out.friend
    delete out.friend
    this.bringHome(look)
    return true
  }

  private get bandFall(): number {
    return (FALL * (this.out?.friend?.seconds ?? 0) ** 2) / 2
  }

  private showBand(): boolean {
    const { out } = this
    if (!out?.friend) return this.printed.place(BAND_PART, null)
    const { x, y, z, turn } = this.atHand(out, this.along.value)
    return this.printed.place(BAND_PART, this.matrix.makeRotationY(turn).setPosition(x, y - this.bandFall, z))
  }

  /** A letter that needs no answer any more goes into the slot, and the set keeps it. */
  post() {
    const { out } = this
    if (out?.kind !== 'hand' || out.state === 'falls') return
    this.film.aim(0)
    if (prefersReducedMotion()) {
      this.endOut()
      return
    }
    Object.assign(out, { kind: 'push', way: planPostWay(this.hand), state: 'posted', next: null })
    this.along.jump(0)
    this.sendOut()
  }

  /** The cartridge goes back to its place in the row. */
  putBack() {
    const { out, later } = this
    if (!out && later) {
      this.later = null
      for (const listener of this.listeners) listener.onHome?.()
    }
    if (!out || out.state === 'falls' || out.state === 'posted' || out.isBlank || out.home || out.friend) return
    this.film.aim(0)
    const look = out.kind === 'hand' && !out.isVisit && this.row.wants(out.id) && !this.row.isAtPlace(out.id) ? this.row.looks.find(({ id }) => id === out.id) : undefined
    if (look) {
      this.bringHome(look)
      return
    }
    const fromSlot = out.way.length - this.along.value
    if (out.kind === 'push' && fromSlot > SLOT_STRAIGHT) {
      // It is still nearer to the hand, so it turns back there first.
      Object.assign(out, { state: 'hand', next: 'row' })
    } else {
      out.state = 'row'
      out.next = null
      // Its place can be another one now: the slot is the same end of each way.
      const place = this.placeOf(out.id)
      if (place !== null && out.kind !== 'hand') {
        const way = planSlotWay(place)
        this.along.hold(out.kind === 'push' || this.along.value > 0 ? way.length - fromSlot : 0, this.along.velocity)
        Object.assign(out, { way, kind: 'slot' })
      }
    }
    this.sendOut()
  }

  private sendOut() {
    const { out } = this
    if (!out) return
    const { length } = out.way
    const isAtStart = out.state === 'row' || (out.state === 'hand' && out.kind === 'push')
    this.along.aim(isAtStart ? 0 : length - (out.state === 'half' ? PUSHED.half : 0))
    if (out.state !== 'in') this.release()
    this.motor.start(this.step)
  }

  /** The visit is over: the picture falls to a dot, and the cartridge goes back to its place. */
  endVisit() {
    if (!this.out?.isVisit || this.out.state === 'row') return
    this.showOnTube('dot')
    this.putBack()
  }

  /** @param onEdge the reader sees only the narrow side now */
  turnOver(onEdge: () => void) {
    if (prefersReducedMotion() || this.out?.kind !== 'hand') {
      onEdge()
      return
    }
    this.onEdge = onEdge
    this.over.aim(1)
    this.motor.start(this.step)
  }

  /** The catch lets the cartridge go: the knob turns back, and the reel stops. */
  private release() {
    if (this.turn.target === 1) this.spring.aim(PUSHED.ready)
    this.turn.aim(0)
    this.turnReel(false)
  }

  /** The reel draws a frame each time, so it turns only while the reader sees it and waits. */
  turnReel(isOn: boolean) {
    this.reel.isOn = isOn
    this.motor.start(this.step)
  }

  /**
   * @param words the name of the friend for the room, or the reason for the snow
   * @param onEnd the picture is complete
   */
  showOnTube(show: TubeShow, words = '', onEnd: (() => void) | null = null) {
    const { tubeShow } = this
    if (tubeShow.show === show && tubeShow.words === words) return
    const isLit = tubeShow.show !== 'dark' && tubeShow.show !== 'dot'
    if (show === 'dot' && !isLit) return
    // The picture falls with its own words.
    this.tubeShow = { show, seconds: 0, words: show === 'dot' ? tubeShow.words : words, before: isLit ? (tubeShow.show as 'line' | 'room' | 'snow') : 'line', onEnd }
    this.motor.start(this.step)
  }

  private paintTube(seconds: number): boolean {
    const now = this.tubeShow
    const end = TUBE_SECONDS[now.show]
    const isMoving = now.seconds < end
    now.seconds = prefersReducedMotion() ? end : Math.min(end, now.seconds + seconds)
    const frame = planTube(now.show, now.seconds, now.before)
    this.lightGlass(frame.picture !== 'none')
    this.tube?.paint(frame, now.words)
    this.tubeLight.uNight.value = this.tubeLight.uOwnLight.value = frame.light
    if (now.seconds >= end && now.onEnd) {
      const { onEnd } = now
      now.onEnd = null
      onEnd()
    }
    return isMoving && now.seconds < end
  }

  private lightGlass(isLit: boolean) {
    if (isLit === (this.tube !== null)) return
    this.tube?.dispose()
    this.tube = isLit ? new TubePicture() : null
    if (this.tube) {
      this.glass.map = this.tube.texture
      this.glassForm.getAttribute('uv').array.set(this.litGlass)
      this.glassForm.getAttribute('uv').needsUpdate = true
    } else this.darkenGlass()
  }

  private darkenGlass() {
    const { picture, litGlass, glassForm } = this
    if (!picture) return
    this.glass.map = picture.texture
    const uv = glassForm.getAttribute('uv')
    const [glass, lamp] = [picture.swatchRect('glass'), picture.swatchRect('lampOff')]
    for (let at = 0; at < uv.count; at++) {
      const [left, bottom] = litGlass[at * 2] === LAMP_POINT.x && litGlass[at * 2 + 1] === LAMP_POINT.y ? lamp : glass
      uv.setXY(at, left, bottom)
    }
    uv.needsUpdate = true
  }

  private bodyAt(place: number): number {
    if (place === 0) return YOU
    if (place === PLACES - 1) return NEW
    return this.loop.bodies().findIndex(({ friend, isAway }) => !isAway && friend === this.loop.start + place - 1) + 1
  }

  readonly hostWords: WordHost['hostWords'] = (...guest) => {
    this.guest = guest
    if (this.density > 0) this.paintPrint()
  }

  print(density: number) {
    if (this.density === density && this.picture) return
    this.density = density
    this.paintPrint()
  }

  private paintPrint() {
    this.picture?.dispose()
    this.picture = new SetPicture(BODIES, this.density * SHARPNESS, this.guest?.[0] ?? null)
    this.written.fill('')
    this.dressed.fill('')
    this.print3D.map = this.picture.texture
    if (!this.tube) this.darkenGlass()
    const { picture, printed } = this
    printed.dress(FILM_PART, 'drawn', picture.filmRect)
    printed.dress(BAND_PART, 'ring', picture.swatchRect('band'))
    printed.dress(TIP_PART, 'leaflet', picture.swatchRect('paper'))
    printed.dress(PRINTED, 'frame', picture.swatchRect('ring'))
    printed.dress(PRINTED, 'friends', picture.plateRect('friends'))
    printed.dress(PRINTED, 'letters', picture.plateRect('letters'))
    printed.dress(REEL_PART, 'reel', picture.reelRect)
    this.writePlates()
    this.show()
    this.guest?.[1](picture.texture, picture.guestRects)
  }

  private writePlates() {
    this.picture?.writePlate('friends', this.plates.friends)
    this.picture?.writePlate('letters', this.plates.letters)
  }

  /** Gives a body the colors and the name of a friend. The same look again writes nothing. */
  private dress(body: number, look: CartridgeLook) {
    const { picture, printed } = this
    if (!picture) return
    const name = JSON.stringify([look.name, look.isPencil, look.isGray, look.letter !== undefined])
    if (this.written[body] !== name) {
      this.written[body] = name
      picture.writeName(body, { text: look.name, isPencil: look.isPencil, isGray: look.isGray, isLetter: look.letter !== undefined })
    }
    const colors = JSON.stringify([look.case, look.isPencil, look.isGray, look.letter?.isRequest])
    if (this.dressed[body] === colors) return
    this.dressed[body] = colors
    const { letter } = look
    // The case of a letter has a band of paper in place of a label.
    for (const [slot, isShown] of [['wrap', letter?.isRequest === false], ['word', letter?.isRequest === false], ['ring', letter?.isRequest === true], ['name', !letter], ['band', !letter]] as const) printed.show(body, slot, isShown)
    printed.dress(body, 'wrap', picture.swatchRect('wrap'))
    printed.dress(body, 'ring', picture.swatchRect('band'))
    printed.dress(body, 'word', picture.nameRect(body))
    const paper = picture.swatchRect(letter ? 'letterRecess' : look.isGray ? 'grayPaper' : 'paper')
    const band = picture.swatchRect(letter ? (letter.isRequest ? 'band' : 'wrap') : ['you', 'new', 'mailer'].includes(look.case) || look.isPencil || look.isGray ? 'noBand' : 'band')
    for (const slot of ['case', 'front']) printed.dress(body, slot, picture.swatchRect(look.case))
    printed.dress(body, 'film', picture.filmRect)
    printed.dress(body, 'paper', paper)
    // The reader reads the broad side in the hand, so it stays pale.
    printed.dress(body, 'side', picture.swatchRect('paper'))
    printed.dress(body, 'name', picture.nameRect(body))
    printed.dress(body, 'band', band)
    printed.dress(body, 'sideBand', band)
  }

  /** The case of an accepted request between its gray and the color of the friend. */
  private fadeCase(body: number, look: CartridgeLook) {
    const { picture, printed, out } = this
    if (!out?.friend || !look.letter || !picture) return
    const color = out.friend.look.case as CaseColor
    if (!CASES.includes(color)) return
    printed.show(body, 'ring', false)
    const share = smooth(FADE[0], FADE[1], out.friend.seconds)
    for (const slot of ['case', 'front']) printed.dress(body, slot, picture.fadeRect(color, share))
    // The next look of this body writes its colors again.
    this.dressed[body] = ''
  }

  /** The way of the hand between a place of the row and the space below the window. */
  private carriedAt(x: number, share: number) {
    const way = planHandWay(0, { x: placeX(0), y: this.outside.below, z: FRONT_Z + HAND_Z, turn: 0 })
    const { y, z } = way.at(share * way.length)
    return this.matrix.makeTranslation(x, y, z)
  }

  private showFilm(): boolean {
    const { out, film } = this
    if (out?.kind !== 'hand' || film.value <= 0) return this.printed.place(FILM_PART, null)
    const { x, y, z } = this.atHand(out, this.along.value)
    this.filmWay.lay(this.printed, FILM_PART, { x: x - CARTRIDGE.depth / 2, y: y + MOUTH_Y, z }, Math.min(FILM_LENGTH, film.value), this.outside.space)
    return true
  }

  /** The leaflet goes with "You", whose place `matrix` has now. */
  private showTip(): boolean {
    const { tip, matrix } = this
    if (!this.you || tip.value <= 0) return this.printed.place(TIP_PART, null)
    return this.printed.place(TIP_PART, matrix.multiply(new Matrix4().makeTranslation(0, Math.min(tip.value, LEAFLET_TIP) - LEAFLET_TIP, 0)))
  }

  private put(body: number, look: CartridgeLook | null | undefined, x: number, z: number): boolean {
    if (!look || this.row.isGone(look.id)) return this.printed.place(body, null)
    this.dress(body, this.out?.isBlank && this.out.id === look.id ? { ...look, name: '' } : look)
    const stand = this.stands.get(look.id)?.value ?? 0
    if (this.out?.id === look.id) {
      this.fadeCase(body, look)
      const { way, kind } = this.out
      const out = kind === 'hand' ? 0 : outOfSlot(way.length - this.along.value, this.spring.value)
      const at = this.atHand(this.out, kind === 'hand' ? this.along.value : way.length - out)
      return this.printed.place(body, this.matrix.makeRotationY(at.turn).setPosition(at.x, at.y, at.z - Math.max(0, -out) + stand))
    }
    const pose = this.row.poseOf(look.id)
    if (pose?.letter) {
      const way = planLetterWay(pose.letter.place)
      const { x: across, y, z: deep } = way.at(pose.letter.share * way.length)
      return this.printed.place(body, this.matrix.makeTranslation(across, y, deep + stand))
    }
    if (pose) return this.printed.place(body, pose.carried === null ? this.matrix.makeTranslation(pose.x, CARTRIDGE.above, pose.z + stand) : this.carriedAt(pose.x, pose.carried))
    return this.printed.place(body, this.matrix.makeTranslation(x, CARTRIDGE.above, z + stand + (this.peeks[body]?.value ?? 0)))
  }

  private show() {
    this.tellPlates()
    const moved = [this.put(YOU, this.you, placeX(0), LANE_Z.open), this.showTip(), this.put(NEW, this.blank, placeX(PLACES - 1), LANE_Z.open), this.showFilm(), this.showBand()]
    const bodies = this.loop.bodies()
    // While the row closes and opens a place, the cartridge in the hand is not in it.
    const isInLoop = bodies.some(({ friend, isAway }) => !isAway && friend !== null && this.row.looks[friend]?.id === this.out?.id)
    moved.push(this.put(LEAVER, this.row.leaver ?? (isInLoop ? null : this.out?.look), 0, 0))
    for (const [at, { friend, isAway, x, z }] of bodies.entries()) moved.push(this.put(at + 1, isAway || friend === null ? null : this.row.looks[friend], x, z))
    moved.push(this.printed.place(REEL_PART, this.matrix.makeTranslation(REEL.x, REEL.y, REEL.z).multiply(new Matrix4().makeRotationZ(-this.reel.angle))))
    if (moved.includes(true)) this.printed.settle()
    this.knob.rotation.z = -this.turn.value * KNOB_TURN
    if (this.metal.place(WHEEL_PART, new Matrix4().makeTranslation(WHEEL.x, WHEEL.y, WHEEL.z).multiply(new Matrix4().makeRotationY(this.wheel)))) this.metal.settle()
  }

  private readonly step = (seconds: number): boolean => {
    const from = this.loop.position
    // In the hand, the leaflet is in its cartridge until it comes out completely.
    this.tip.aim(this.isAsking && this.out?.id !== this.you?.id ? LEAFLET_TIP : 0)
    const isPulled = [this.film.step(seconds), this.tip.step(seconds)].includes(true)
    this.fall(seconds)
    const isSliding = this.slideBand(seconds)
    const isRolling = this.loop.move(seconds)
    const isMoving = [isPulled, isSliding, isRolling, this.changeRow(seconds)].includes(true)
    this.wheel += (from - this.loop.position) * WHEEL_TURN
    const wasCarried = [this.along.step(seconds), this.spring.step(seconds), this.aside.x.step(seconds), this.aside.y.step(seconds)].includes(true)
    this.findEnd()
    // The end of one way can be the start of the next one.
    const isCarried = wasCarried || this.out?.state === 'falls' || !this.along.isAtRest || !this.spring.isAtRest
    const isTurning = [this.turn.step(seconds), this.over.step(seconds)].includes(true)
    if (this.onEdge && this.over.value > 0.97) {
      const { onEdge } = this
      this.onEdge = null
      this.over.aim(0)
      onEdge()
    }
    const isReeling = this.windReel(seconds)
    const isOnTube = this.paintTube(seconds)
    const isPeeking = [this.moveStands(seconds), ...this.peeks.map((spring) => spring.step(seconds))].includes(true)
    this.show()
    this.tellSide()
    for (const watcher of this.watchers) watcher()
    // The reel and the picture have no shadow of their own.
    if (isMoving || isPeeking || isCarried || !this.over.isAtRest) this.onMove()
    return isMoving || isPeeking || isCarried || this.canChange || this.out?.home !== undefined || isTurning || !this.over.isAtRest || isReeling || isOnTube
  }

  /** An unopened letter comes forward when it is at its place, and goes back before it leaves it. */
  private moveStands(seconds: number): boolean {
    const letters = new Map(this.row.looks.flatMap((look) => (look.letter ? [[look.id, look.letter.isNew] as const] : [])))
    const leaver = this.row.leaver
    if (leaver?.letter) letters.set(leaver.id, false)
    for (const id of this.stands.keys()) if (!letters.has(id)) this.stands.delete(id)
    let isMoving = false
    for (const [id, isNew] of letters) {
      const spring = this.stands.get(id) ?? new Spring(0, 0.01, tokens['motion.follow'])
      this.stands.set(id, spring)
      const stands = isNew && this.out?.id !== id && this.placeOf(id) !== null && !this.row.poseOf(id)?.letter
      spring.aim(stands ? NEW_LETTER_MM : 0)
      if (prefersReducedMotion()) spring.jump(spring.target)
      isMoving = spring.step(seconds) || isMoving
    }
    return isMoving
  }

  /** The part of the row that can change now. The view is on its way between the two. */
  private get part(): RowPart | null {
    return this.nearLight.value === 0 ? 'letters' : this.nearLight.value > 0.98 ? 'friends' : null
  }

  /** The row changes only while the hand has nothing of it: friends in the near view, and letters when nobody is near. Only a late first list comes at once. */
  private get canChange(): boolean {
    const { row, part } = this
    return !this.out && (row.isArriving || (part !== null && row.isWaitingFor(part)))
  }

  private beginChange() {
    const { row, loop, part } = this
    // A letter comes to the start of the row (P-265).
    if (part === 'letters' && !row.isArriving && loop.start !== 0) {
      if (!loop.isMoving) loop.goTo(0)
      if (prefersReducedMotion()) loop.finish()
      return
    }
    row.begin(part ?? 'friends')
  }

  private changeRow(seconds: number): boolean {
    const { row, loop } = this
    const wasChanging = row.move(seconds)
    if (!wasChanging && this.canChange) this.beginChange()
    const isChanging = row.isChanging || loop.isMoving
    if (!isChanging && this.out?.isBlank && this.out.state === 'hand') {
      this.out.state = 'row'
      this.sendOut()
    }
    if (!isChanging && this.out?.home) this.goHome(this.out)
    if (!isChanging && this.later) {
      const { run } = this.later
      this.later = null
      run()
    }
    return isChanging
  }

  /** The words of the page follow the paper on the broad side. */
  tellSide() {
    const { out, along } = this
    // On the last part of the way into the slot, the broad side looks to the side.
    const isShown = out !== null && (out.kind === 'hand' || (out.kind === 'push' && out.way.length - along.value > SLOT_STRAIGHT + (out.state === 'posted' ? INSIDE_LENGTH : 0)))
    if (!isShown && !this.isShown) return
    this.isShown = isShown
    if (!isShown) {
      for (const listener of this.listeners) listener.onSide?.(null, true)
      return
    }
    const at = this.atHand(out, along.value)
    const { x, y } = this.group.position
    for (const listener of this.listeners) listener.onSide?.(sideCorners(at).map((corner) => ({ x: corner.x + x, y: corner.y + y, z: corner.z })), along.isAtRest && this.over.isAtRest && this.aside.x.isAtRest && this.aside.y.isAtRest)
  }

  private readonly turnOf = (turn: number) => turn * (1 - this.over.value)

  /** The cartridge comes to the catch, to the hand, or to its place in the row. */
  private findEnd() {
    const { out, along } = this
    if (!out) return
    // One way goes over into the next one without a stop at the hand.
    const isInHand = out.state === 'hand' && Math.abs(along.target - along.value) < SAME_MM
    if (isInHand && out.next === 'in') {
      along.jump(0)
      Object.assign(out, { kind: 'push', way: planPushWay(this.hand), state: 'in', next: null })
      this.sendOut()
    } else if (isInHand && out.next === 'row') {
      const place = this.placeOf(out.id)
      if (place === null) return
      Object.assign(out, { kind: 'hand', way: planHandWay(place, this.hand), state: 'row', next: null })
      along.jump(out.way.length)
      this.sendOut()
    } else if (out.state === 'in' && this.turn.target === 0 && out.way.length - along.value < CLICK_MM) {
      this.turn.aim(1)
      playSound('cartridge')
      // It goes a little too deep and comes back, as each thing on a spring.
      this.spring.hold(out.way.length - along.value, -along.velocity)
      along.jump(out.way.length)
      this.turnReel(!prefersReducedMotion())
      for (const listener of this.listeners) listener.onIn?.()
    } else if ((out.state === 'posted' || (out.state === 'row' && out.isBlank)) && along.isAtRest) this.endOut()
    else if (out.state === 'row' && along.isAtRest) {
      this.out = null
      this.spring.jump(0)
      if (out.kind === 'hand' && !out.isVisit) for (const listener of this.listeners) listener.onHome?.()
      else for (const listener of this.listeners) listener.onOut?.()
    }
  }

  private windReel(seconds: number): boolean {
    const { reel } = this
    const change = (REEL_SPEED / REEL_TAKES) * seconds
    reel.speed = reel.isOn ? Math.min(REEL_SPEED, reel.speed + change) : Math.max(0, reel.speed - change)
    reel.angle = (reel.angle + reel.speed * seconds) % (2 * Math.PI)
    return reel.isOn || reel.speed > 0
  }

  dispose() {
    this.motor.stop(this.step)
    this.picture?.dispose()
    this.tube?.dispose()
    this.glass.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The outline of the set and the rack, from the right end of the top of the cabinet. */
export const OUTLINE = { left: SET.left, right: RACK.left + RACK.width, height: SET.height } as const
