import type { BookcaseView, BookView, RefusedTurnView } from 'art-library-client'
import { BackSide, Box3, DoubleSide, FrontSide, Group, Mesh, MeshDepthMaterial, MeshStandardMaterial, PlaneGeometry, Raycaster, Scene, SpotLight, Texture, Vector2, Vector3, WebGLRenderTarget, type BufferGeometry, type Object3D, type WebGLRenderer } from 'three'
import { tokens } from '../design/design.ts'
import type { HasNewLetter } from './hasNewLetter.ts'
import { prefersReducedMotion } from '../design/reducedMotion.ts'
import { playSound } from '../sound/player.ts'
import { t } from '../texts/texts.ts'
import { unitOf } from './books/positions.ts'
import type { Area, Place } from './books/Actor.ts'
import { crateFront, type PlacedInCrate } from './objects/crateForm.ts'
import { AREAS } from './books/Boards.ts'
import { crossedTrayIn, newTrayIn, withNewTray } from './books/newTray.ts'
import { ShelfRack, WheelRack, type Rack } from './books/racks.ts'
import { isWhole, nextTurn, type WheelWay } from './objects/wheelPlan.ts'
import { LinesAhead } from './books/LinesAhead.ts'
import { CameraRig, LENS } from './CameraRig.ts'
import { WallChange } from './WallChange.ts'
import { planDesk, type DeskPlan, type DeskView } from './deskPlan.ts'
import type { Framing } from './framing.ts'
import { isMovingWithKeyboard } from './keyboard.ts'
import { createSharedMaterials, type Materials } from './materials/materials.ts'
import { graphicsDone, nextTask, PatientCompiler } from './materials/patience.ts'
import { RestGate } from './roomAhead.ts'
import { NO_END } from './materials/solidMaterial.ts'
import { DeskObject } from './objects/DeskObject.ts'
import { joinGeometries } from './objects/joinGeometries.ts'
import { planCart, type CartPlan } from './objects/plans.ts'
import type { FriendsForm } from './objects/FriendsForm.ts'
import type { Bodies } from './objects/roles.ts'
import type { TrolleyScript } from './objects/trolleyScript.ts'
import type { Porter } from './objects/Porter.ts'
import { DELIVERY_CARD, hasDeliveries, TROLLEY_PAINT } from './objects/deliveryCardPlan.ts'
import { TROLLEY, trolleyRegion } from './objects/trolleyPlan.ts'
import type { Hotspot, Item, RoomItem } from './objects/RoomObject.ts'
import { labelSize, lowestInHand } from './objects/labelForm.ts'
import { besideHook, planNearView, riseOver, viewOn } from './objects/ringPlan.ts'
import { WALL_Z } from './objects/parts.ts'
import type { StayReason } from './objects/WaySigns.ts'
import { outlineOf } from './papers/cutOut.ts'
import { Papers, type Paper } from './papers/Papers.ts'
import { RubberTool } from './papers/RubberTool.ts'
import { StampTool } from './papers/StampTool.ts'
import { FormLoader, formsOf, type SentForms } from './picture/FormLoader.ts'
import { Picture } from './picture/Picture.ts'
import { PicturesAhead } from './picture/PicturesAhead.ts'
import type { Quality } from './quality.ts'
import type { RoomDescription } from './rooms/RoomDescription.ts'
import type { Room, Shape } from './room.ts'
import { locate, planShelving, type Hit, type Shelving } from './sections.ts'
import { Motor, Spring } from './springs.ts'
import { StandingRoom } from './StandingRoom.ts'
import { hasSameWays, NO_WAYS, SIDES, stepTo, waysOf, type Side, type Ways } from './ways.ts'
import { Travel } from './Travel.ts'
import { VEIL_Z } from './depths.ts'

export type Target = { kind: 'book'; place: Place } | { kind: 'item'; item: Item }

/** The room is still for this number of frames before its shutter goes up. */
const STILL_FRAMES = 3
/** The shutter behind the desk waits for the covers as the one of the start does, see `useShutter`. */
const LONGEST_COVERS_MS = 2000
/** The room is dark already at night, so the air behind an open book needs less of the veil. */
const DIM_LESS_AT_NIGHT = 0.35

/** The shutter behind the desk, see `RoomShutter`. */
export interface RoomCover {
  /** It is completely down, so nobody sees the room. */
  readonly isShut: boolean
  readonly isMoving: boolean
  /**
   * @param change runs while the room is hidden. The shutter stays down until its end.
   * @param onUp runs when the reader sees the room again
   * @param look the ID of the room that has this shutter, and the light of the room when the shutter goes up: from 0 for the lamp to 1 for the night
   */
  hide: (change: () => void | Promise<void>, onUp: () => void, look: { room: string; night: number }) => void
}

/** What the app knows about a change of the rooms, and what it wants to hear. */
export interface RowWatch {
  /** The walls have the new ways. */
  onChange: () => void
  /** The shutter comes down in front of the room, and with `false` it is up again. */
  onCover: (isCovered: boolean) => void
  /** Nothing of the app is open or in the hand of the reader, so the shutter can come down in the library. */
  isFree: () => boolean
  /** Something hides the complete room, for example the shutter of the first picture. */
  isHidden: () => boolean
}

const NO_WATCH: RowWatch = { onChange: () => undefined, onCover: () => undefined, isFree: () => true, isHidden: () => false }

/** A 3D thing of a feature that isn't in the room from the start. */
export interface RoomExtra {
  readonly group: Group
  /** For the collision check: a `mover` moves, and a `thing` stays at its place. */
  readonly kind: 'mover' | 'thing'
  /** The camera moved. */
  place?: () => void
  /** It comes to the desk only while nobody sees the desk. A desk on its way down then goes down completely before it comes up again. */
  readonly isWaitingForDesk?: boolean
  /** Draws the texts again. @param density pixels for one millimeter */
  print?: (density: number) => void
  /** See `Body.texts`. */
  readonly texts?: readonly string[]
  /** The measured values for the tests. */
  probe?: () => unknown
  dispose: () => void
}

/** A thing with a print. */
type Printed = Pick<RoomExtra, 'print' | 'texts'>

export interface FrameWatcher {
  /** Called after the motions of each frame. */
  onFrame: (isMoving: boolean) => void
  /** A sharper picture follows when nothing moves. */
  isPending: () => boolean
}

export interface EngineListeners {
  onRead: (isReading: boolean) => void
  onReturned: (itemId: string) => void
  onLanded: (itemId: string) => void
  onShown: () => void
  /** The room waits for the shelves of the last reader, or not anymore. See `Engine.isSwitching`. */
  onSwitch: (isSwitching: boolean) => void
}

/** A change of the library that waits for the motions before it. */
interface Change {
  view: BookcaseView
  /** The book of an index card that comes with the lift. */
  expected: BookView | null
  /** The books in the crate, from the oldest to the newest one. */
  crate: readonly PlacedInCrate[]
}

/** The room that the reader enters next, or the parts of it that are there. */
interface Ahead {
  id: string
  description: RoomDescription
  /** `null` until all parts of it are built. */
  room: StandingRoom | null
  isReady: boolean
  whenReady: Promise<StandingRoom | null>
  gate: RestGate
}

/** Does all parts of a work at once. */
function complete<Result>(work: Generator<undefined, Result>): Result {
  for (;;) {
    const { done, value } = work.next()
    if (done) return value
  }
}

const hasSameBooks = (before: readonly PlacedInCrate[], after: readonly PlacedInCrate[]) => before.length === after.length && before.every(({ book }, index) => book.itemId === after[index]?.book.itemId)

const idsOf = ({ cart, shelves }: BookcaseView) => new Set([cart, ...shelves].flatMap(({ books }) => books.map(({ book }) => book.itemId)))

/**
 * Pixels for one millimeter in the pictures of the texts, for one device pixel in a CSS pixel. The number doesn't depend
 * on the window: a larger window shows a little softer texts, and a smaller one uses the small versions of the pictures.
 */
const TEXT_DENSITY = 1.6
/** The ring of old labels is so much larger from near. */
const NEAR_TEXT = 2.2
const FOCUS_MARGIN = 5
/** The side of a closed thing that casts its shadow is the one that the light doesn't reach. */
const SHADOW_SIDES = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide } as const
/** More than the width of a room. */
const FAR_MM = 10_000
const NONE: ReadonlySet<string> = new Set()
/** The first frames of a canvas can be incomplete, so the page shows it after these. */
const SHOWN_FRAMES = 3
/** The camera goes this part of a walk along the desk. The desk slides the rest of the way. */
const ASIDE_SHARE = 0.15

/**
 * The 3D scene. React creates it one time for the fixed room and gives it the library and the size of the window. The
 * motions don't go through React.
 */
export class Engine {
  readonly motor = new Motor()
  readonly renderer: WebGLRenderer
  /** What the canvas shows. Each frame draws only the parts of it that change. */
  readonly picture: Picture
  /** The materials that go from room to room. */
  readonly shared
  readonly rig = new CameraRig(this.motor)
  /** The current room. */
  private standing: StandingRoom
  private readonly desk: DeskObject
  /** The papers in front of the reader, and the stamp. */
  readonly papers: Papers
  /** The slip about a problem, while it is in the window. */
  private slip: Paper | null = null
  /** The stamp with the number. It lies beside its pad. */
  readonly stamp: StampTool
  /** The stamp with a word, for a format or a place. The hand brings it from outside of the window. */
  readonly wordStamp: StampTool
  readonly rubber: RubberTool
  readonly extras = new Map<string, RoomExtra>()
  /** Hides the room behind the desk while its walls change. Without a choice of rooms, nothing changes them there. */
  cover: RoomCover | null = null
  /** The room is the one of a friend. The number is another one for each change of the library behind the door. */
  private guest = { isFriend: false, number: 0 }
  /** Where the reader was in the own room before the visit. */
  private home: { shelves: Record<Area, number>; x: number } | null = null
  /** All things of the scene: the current room, the desk, and the papers. */
  readonly root = new Group()
  private isEmpty = false
  /** 0: the shelves of the reader are in the case. 1: they are above it, and the case has empty boards. */
  /** The trays that the wheel turned back without the things of the room, see `turnAway`. */
  private turned = 0
  private readonly absence = new Spring(0, 0.0006, { ...tokens['motion.shelf'], duration: tokens['motion.arrival'] / 1000 })
  /** The books on the shelves belong to a reader who left. */
  private isStale = false
  /** A reader signed in before the shelves of the last one were gone. The new library waits for that. */
  private isReturnWaiting = false
  private newLibrary: BookcaseView | null = null
  private crate: readonly PlacedInCrate[] = []
  private onSwitch: EngineListeners['onSwitch'] = () => undefined
  private deskPlan: DeskPlan | null = null
  private framing: Framing | null = null
  private deskView: DeskView = 'library'
  /** New walls that aren't complete yet. */
  private wallChange: WallChange | null = null
  private rowWatch: RowWatch = NO_WATCH
  private isWaitingForShutter = false
  /** From 0 to 1 when the reader has no room. */
  private readonly noRoom = new Spring(0, 0.001, tokens['motion.camera'])
  private readonly focusLine: Mesh
  private readonly veil: Mesh
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()
  private readonly touchPoint = new Vector3()
  private view: BookcaseView | null = null
  /** The last change that the room shows. The next ones can still wait. */
  private shown: Change | null = null
  /** The library with the things of all rooms. */
  private whole: BookcaseView | null = null
  /** The next states of the library. They wait until the motions before them end. */
  private readonly next: Change[] = []
  /** The drawer of the new books and of the books that go back. A change of the library keeps it while it waits. */
  /** The number of the last dropped or turned book in the state that the room shows. */
  private placedNumber = 0
  private expected: BookView | null = null
  /** The motions play faster while a state of the library waits for them. */
  private pace = 1
  /** The reader wants this book. It waits until its board has its last state. */
  private wanted: BookView | null = null
  /** A press on a label that the trolley hides. The label comes when the trolley is out of its way. */
  private wantedLabel: { shelfId: string; bring: () => void } | null = null
  private items: readonly Item[] = []
  private hovered: Item | null = null
  private focusedItem: string | null = null
  private landing: string | null = null
  private isGapMarked = false
  private density = 0
  private nearTimes = 1
  /** The last near view was the one of the friends. */
  private isAtFriends = false
  /** The keyboard has a book in the hand. It waits in front of its place. */
  private waitingId: string | null = null
  private onPrepared: (share: number) => void = () => undefined
  /** Called when the room is complete on the screen. */
  onShown: () => void = () => undefined
  /** Called in each frame in which the boards or the camera move, and when they come to rest. */
  onShift: () => void = () => undefined
  onStill: () => void = () => undefined
  /** The user or a list moved the shelves while a book was on its way to them. They show its board, and then they go on to `back`. */
  private readonly detours = new Map<Area, { back: number; at: number }>()
  private watcher: FrameWatcher | null = null
  /** The collision check of a test. It runs the motions in small steps and looks at the room after each one. */
  inspect: ((seconds: number, step: (seconds: number) => void) => void) | null = null
  private wasMoving = false
  private hasLateScripts = false
  private readonly picturesAhead: PicturesAhead
  private readonly linesAhead = new LinesAhead(() => this.motor.isMoving, [() => { this.stamp.prepare() }], () => this.picturesAhead.send(this.standing.group), (end) => this.field.paintHidden(end), (context, book) => { this.field.kind.edge.plan(context, book) })
  private shadowEvery = 1
  /** The pixels for one CSS pixel. 0: the quality isn't known yet. */
  private ratio = 0
  private isInFrame = false
  /** The scene of the canvas, also while the room isn't in it yet. */
  private scene: Scene | null = null
  private preparation: Promise<void> | null = null
  private readonly compiler: PatientCompiler
  /** The canvas shows nothing until all shaders and textures are there. */
  private isPreparing = false
  private isDisposed = false
  /** The graphics card did all the work of the first frames, and the next one isn't late. */
  private isCalm = false
  /** The number of the frames since the start. */
  frames = 0
  /** The number of the times that an object got its texts. */
  private prints = 0
  /** The things without the letters that came later, see `renew`. */
  private readonly oldPrints = new Set<Printed>()
  private renewedAt = -1
  private quality: Quality | null = null
  private cardListener: () => void = () => undefined
  private trolleyListener: () => void = () => undefined
  /** `null` before the script of the trolley is there. */
  private trolleyScript: Pick<TrolleyScript, 'deliveryCard' | 'trolley' | 'Porter'> | null = null
  private porter: Porter | null = null
  private shelfListener: () => void = () => undefined
  private listeners: EngineListeners | null = null
  /** Another room is on its way, see `enterRoom` and `goTo`. */
  private isChanging = false
  /** The next room is there, and the camera didn't start on its way. */
  /** The camera waits for the pictures and the forms of another room, so the canvas keeps its picture until all of them are there. */
  private isSending = false
  private readonly sentForms: SentForms = new WeakMap()
  /** The IDs of the rooms of the reader, from the left to the right. */
  private row: readonly string[] = []
  /** The room that the reader enters next. It isn't in the scene. */
  private ahead: Ahead | null = null
  private onAhead: () => void = () => undefined
  /** When the reader came to this room. */
  private arrivedAt = -Infinity
  /** Where the reader was in each room. */
  private readonly leftAt = new Map<string, { shelves: Record<Area, number>; x: number }>()
  /** The user got another room, so everything that depends on the engine must read it again. */
  onRoom: () => void = () => undefined
  /** The own library that a room will show, or `null` while it isn't there. The preparation of the room uses it. */
  libraryOf: (description: RoomDescription) => BookcaseView | null = () => null

  /**
   * @param shape the measures of the library, which are the same in all rooms
   * @param isSlow the computer of the tests has no graphics card, so the objects can be simpler
   */
  constructor(renderer: WebGLRenderer, description: RoomDescription, shape: Shape, isSlow: boolean) {
    this.renderer = renderer
    this.picture = new Picture(renderer, !isSlow)
    this.picturesAhead = new PicturesAhead(renderer)
    const compiler = new PatientCompiler(renderer)
    const shared = createSharedMaterials(renderer, tokens, isSlow, compiler)
    this.shared = shared
    this.papers = new Papers({ motor: this.motor, materials: shared, pointAt: (x, y, z) => this.pointAt(x, y, z), onChange: () => {
      this.changeShadows()
      this.field.tipOutAgain()
      if (this.papers.hasWordsBehind) this.uncover()
    } })
    const stamps = StampTool.createBoth(this.papers.stage)
    this.stamp = stamps.rating
    this.wordStamp = stamps.format
    this.rubber = new RubberTool(this.papers.stage)
    this.papers.group.add(this.stamp.group, this.wordStamp.group, this.rubber.group)
    this.rig.onMove = () => {
      this.placeDesk()
      this.pulled.place()
      this.friends.place()
      this.objects.oldLabels.light(this.rig.nearShare)
      this.papers.place()
      this.stamp.place()
      this.wordStamp.place()
      this.rubber.place()
      for (const extra of this.extras.values()) extra.place?.()
      this.motor.redraw()
      this.onShift()
    }
    this.rig.onStill = () => {
      this.onStill()
    }
    this.desk = new DeskObject({ materials: shared, motor: this.motor })
    this.desk.project = (x, y, z) => this.project(x, y, z)
    this.desk.group.name = 'desk'
    this.desk.onMove = this.changeShadows
    this.desk.onWalk = (x) => {
      this.rig.stepAside(x * ASIDE_SHARE)
    }
    // The reader waits for the first room, and nothing else needs the page. So all parts of it are one task.
    this.standing = complete(this.build(description, shape, compiler, null, NO_WAYS))
    this.focusLine = new Mesh(new PlaneGeometry(1, 1), shared.focus)
    this.focusLine.renderOrder = 5
    this.veil = new Mesh(createVeil(this.room), shared.veil)
    this.focusLine.visible = this.veil.visible = false
    this.root.add(this.standing.group, this.desk.group, this.focusLine, this.veil, this.papers.group)
    this.connect()
    this.compiler = compiler
  }

  /** The 3D parts of the objects of the current room. See `objects/roles.ts`. */
  get friends(): FriendsForm {
    return this.standing.friends
  }

  get objects(): Bodies {
    return this.standing.objects
  }

  get description(): RoomDescription {
    return this.standing.description
  }

  get room(): Room {
    return this.standing.room
  }

  get materials(): Materials {
    return this.standing.materials
  }

  get atlas() {
    return this.standing.items.atlas
  }

  get covers() {
    return this.standing.items.covers
  }

  get field() {
    return this.standing.items.field
  }

  get pulled() {
    return this.standing.items.pulled
  }

  get travels(): Record<Area, Travel> {
    return this.standing.travels
  }

  get shelves(): Group {
    return this.standing.shelves
  }

  get cart(): CartPlan {
    return this.standing.cart
  }

  get plan(): Shelving {
    return this.standing.plan
  }

  /** The number of the geometries and pictures that the engine made, for the tests. */
  get builds(): number {
    return this.prints + this.standing.builds
  }

  /** @returns the work in parts, with the room at its end */
  private build(description: RoomDescription, shape: Shape, compiler: PatientCompiler, before: StandingRoom | null, ways: Ways): Generator<undefined, StandingRoom> {
    const { renderer, shared, motor, rig, desk } = this
    return StandingRoom.inParts(description, shape, { renderer, shared, motor, rig, compiler, desk, before, ways, createTravel: (area, way) => this.createTravel(area, description, way) })
  }

  /** What the reader moves the boards with. */
  private driveOf(area: Area) {
    const { lever, wheel } = this.objects
    return area === 'bookcase' ? lever : wheel
  }

  private createTravel(area: Area, { sounds }: RoomDescription, way: WheelWay | null): Travel {
    const travel = new Travel(this.motor, tokens['motion.shelf'].duration, () => {
      this.applyScroll(area)
      this.driveOf(area).follow()
      this.onShift()
    }, way)
    travel.onPass = () => {
      playSound(sounds.row)
    }
    travel.onStop = () => {
      playSound(sounds.stop)
      this.onStill()
    }
    // Without the motion, the new shelves appear in a short cross-fade.
    travel.onJump = () => {
      this.fade()
    }
    return travel
  }

  /** Connects the current room with the reader, the papers, and the library. */
  /** The slip about a problem moved, or it is gone. */
  setSlip(slip: Paper | null) {
    if (slip === null && this.slip === null) return
    this.slip = slip
    this.friends.setSlip(slip === null ? [] : [slip.outline])
    this.uncover()
  }

  /** The books in motion and the slip are in front of the papers. The crate and its books are in front of the strip that stands behind them. */
  private uncover() {
    const { slip } = this
    const outlineInRoom = (corners: readonly { x: number; y: number; z: number }[]) => ({
      outline: outlineOf(corners.map(({ x, y, z }) => this.project(x, y, z))),
      z: Math.min(...corners.map(({ z }) => z)),
    })
    const { box: { left, right, top, bottom }, z } = crateFront(this.room)
    this.papers.uncover([
      ...this.field.carried.map(outlineInRoom),
      ...(this.papers.hasWordsBehind ? [...this.field.inCrate, ...this.field.deckCorners, [left, right].flatMap((x) => [top, bottom - this.room.floor].map((y) => ({ x, y, z })))].map(outlineInRoom) : []),
      ...(slip ? [{ outline: slip.outline, z: slip.depth }] : []),
    ])
  }

  private connect() {
    this.objects.waySign.eye = () => this.rig.camera.position
    this.desk.group.position.x = this.room.width / 2
    const loadPictures = this.covers.onReady
    this.covers.onReady = () => {
      loadPictures()
      this.pulled.coversChanged()
    }
    this.field.onHiddenTexts = () => {
      if (!this.motor.isMoving) this.linesAhead.start(this.field.ahead)
    }
    this.field.onChange = () => {
      this.changeShadows()
      this.uncover()
    }
    this.pulled.onChange = this.changeShadows
    const { duster, doors, labels, oldLabels } = this.objects
    duster.onTags = () => {
      this.placeFocusLine()
    }
    duster.frontOf = () => this.field.front
    for (const thing of [duster, labels, oldLabels]) thing.clearAt = (left: number, right: number, bottom?: number) => this.field.clearAt(left, right, bottom)
    oldLabels.topInCrate = (left, right) => this.field.topInCrate(left, right)
    this.field.trap = this.objects.crate.trap
    this.field.crateTop = this.objects.crate.rim
    this.field.onTrap = () => {
      this.objects.crate.showTrap()
    }
    this.objects.crate.isGapAtRest = () => this.field.isGapOpen
    this.objects.crate.canTurn = () => !this.field.isInUse(this.objects.crate.tagRegion, false) && !this.field.isOverRim(this.objects.crate.raisedTag) && !this.papers.hasPaperBehind
    const hook = this.room.duster
    duster.isHookFree = () => !this.field.isInUse({ left: hook.x - HOOK_MM, right: hook.x + HOOK_MM, bottom: hook.y - tokens['size.duster'] - HOOK_MM, top: hook.y + HOOK_MM })
    duster.isBusy = () => this.field.isBehindDuster
    this.field.isDusterAway = (depth) => duster.isAway(depth)
    doors.canTurn = (isOpening) => !labels.isInWay && !oldLabels.isInWay && this.field.isFrontFree(isOpening) && this.papers.makeWay()
    labels.canMove = () => !doors.isInWay && this.objects.lift.run.isShut && !this.field.isRowCrossed && this.pulled.awayId === null && this.papers.makeWay()
    this.field.isWayFree = (depth, isGroup) => !doors.isInWay && (depth === 0 || duster.makeWay(depth + SWING_MM, isGroup))
    this.field.areDoorsStill = () => !doors.isTurning
    labels.onLeave = (shelfId, place) => {
      oldLabels.moveLeaving(shelfId, place)
    }
    this.field.areLabelsStill = () => !labels.isCrossing && !oldLabels.isInWay
    this.field.isLabelBefore = () => labels.isBeforeBooks
    this.field.isStill = (area) => !this.travels[area].isMoving && (this.absence.isAtRest || this.isLeaving)
    for (const area of AREAS) this.travels[area].isHeld = () => this.field.isAwaited(area) || (area === 'cart' && this.pulled.progress > READ_FROM)
    this.connectTrolley()
    this.friends.connect({
      view: () => this.rig.view,
      project: (x, y, z) => this.project(x, y, z),
      // The way of the things goes through the lanes of the books and through the place of the cards.
      canLeave: () => this.next.length === 0 && this.field.isFrontEmpty && !this.papers.hasCard && duster.isAtHook && !doors.isInWay && !labels.isInWay && !oldLabels.isInWay && this.pulled.awayId === null,
      nearShare: () => (this.isAtFriends ? this.rig.nearShare : 0),
      // After a sign-out, the letters go also while the reader is at the desk.
      isCalm: () => !this.motor.isMoving && !this.guest.isFriend && (this.absence.target > 0 || (this.isRoomFree && this.absence.isAtRest)),
    })
    for (const body of this.standing.bodies) body.onMove = this.changeShadows
    labels.onMove = () => {
      this.changeShadows()
      this.field.followLabels(labels.places)
    }
    this.field.onGiven = (weight) => {
      this.objects.crate.land(weight)
    }
    this.field.onEmerge = (place) => {
      this.showNew(place)
    }
    this.field.onAcross = (place) => {
      const { left, right } = this.field.spaceOf(place)
      this.rig.reveal(left, right)
    }
    this.field.isBehindCard = ({ front }) => {
      const low = this.project(front.left, front.bottom, 0)
      const high = this.project(front.right, front.top, 0)
      return this.papers.all.some((paper) => paper.isStanding && paper.covered.some(({ left, top, width, height }) => left < high.x + NEAR_CARD && left + width > low.x - NEAR_CARD && top < low.y + NEAR_CARD && top + height > high.y - NEAR_CARD))
    }
    this.field.isCardAway = () => this.papers.makeWay()
    this.field.isCardWaiting = () => this.papers.isWaiting
    this.field.isStripAway = () => !this.papers.hasPaperFromBehind
    this.field.isStripLeaving = () => this.papers.isPassing
    this.papers.isFrontFree = () => this.field.isFrontEmpty && this.objects.lift.run.isShut && duster.isAtHook && !doors.isTurning && !labels.isInWay && !oldLabels.isInWay && this.pulled.awayId === null
    this.papers.isFrontWanted = () => this.next.length > 0 || this.field.hasQueue || doors.isInWay || labels.isWaiting
    duster.hasCard = () => this.papers.hasCard
    const { lift } = this.objects
    this.field.useLift(lift)
    lift.needs = this.field.needsOfLift
    lift.onMove = () => {
      this.changeShadows()
      this.field.followLift()
    }
    this.field.onHidden = (place) => {
      const { area } = place
      const travel = this.travels[area]
      const back = this.detours.get(area)?.back ?? travel.shelf
      this.revealBoard(place)
      this.detours.set(area, { back, at: travel.shelf })
      return false
    }
    this.field.isHeld = (area) => this.travels[area].isWaiting
    this.field.isPaused = () => this.next.length > 0 || this.wanted !== null || !!this.cover?.isMoving || (this.isWaitingForShutter && this.desk.edge !== null) || !(this.absence.isAtRest || this.isLeaving)
    for (const area of AREAS) this.applyScroll(area)
  }

  /** @param listener the delivery card left its drawer */
  listenToCard(listener: () => void) {
    this.cardListener = listener
  }

  private connectCard() {
    const { delivery, drawers } = this.objects
    if (!delivery) return
    delivery.onOut = () => { this.cardListener() }
    delivery.gates = {
      canCome: () => this.objects.trolley?.isAway !== false && this.isRoomQuiet && this.field.isFreeForTrolley(this.cardRegion) && this.objects.trolley?.prepareCard() !== false,
      areHandsEmpty: () => this.areHandsEmpty,
      spaceOf: (drawer) => (drawers.restOf(drawer) < 1 ? drawers.spaceOf(drawer) : null),
      deck: () => {
        const { trolley } = this.objects
        if (!trolley?.isHere) return null
        // A list that goes back leaves with its books.
        return trolley.cardSpot ?? (this.field.isDeckTouched || this.porter?.isCalled ? 'wait' : null)
      },
      view: () => ({ ...this.rig.view, floor: this.room.floor }),
    }
    drawers.canOpen = () => this.objects.trolley?.isAway !== false && !delivery.isOnWay
    delivery.onStay = () => { this.moveTrolley() }
  }

  /** The part of the front where the delivery card goes up to its place. */
  private get cardRegion() {
    const { bookcase, floor, drawers } = this.room
    const middle = bookcase.left + DELIVERY_CARD.x
    const across = drawers.map(({ x, width }) => x + width / 2)
    const half = DELIVERY_CARD.width / 2 + 10
    return { left: Math.min(middle, ...across) - half, right: Math.max(middle, ...across) + half, bottom: floor, top: bookcase.top + 2 * DELIVERY_CARD.height }
  }

  /**
   * No door turns, and nobody holds a label or the duster. A thing in the hand is at the depth where the delivery card and the trolley pass. Once one of
   * them is on its way, a new thing in the hand passes in front of it, see `moveTrolley`.
   */
  private get areHandsEmpty(): boolean {
    const { doors, labels, oldLabels, duster } = this.objects
    return !doors.isInWay && !labels.isInWay && !labels.isWithReader && !oldLabels.isInWay && duster.isHome
  }

  /** The reader does nothing in front of the shelves, and no paper is there. */
  private get isRoomQuiet(): boolean {
    return !this.isPreparing && !this.isChanging && !this.guest.isFriend && this.deskView === 'library' && this.absence.value === 0 && !this.wanted && this.pulled.awayId === null && !this.papers.hasCard && this.friends.isHome
  }

  /**
   * The delivery card and the trolley come into each room for new books, also into the ones that the reader goes to later.
   *
   * @param isCovered the shutter still hides the room, so a card that waits stands there at once
   */
  addTrolley(script: Pick<TrolleyScript, 'deliveryCard' | 'trolley' | 'Porter'>, isCovered: boolean): Porter {
    if (this.porter) return this.porter
    this.trolleyScript = script
    const porter = new script.Porter(this)
    porter.onChange = this.trolleyListener
    this.porter = porter
    this.connectTrolley()
    if (!isCovered) this.objects.delivery?.joinOpenRoom()
    if (this.density > 0) this.objects.trolley?.print(this.density)
    return porter
  }

  private connectTrolley() {
    const { trolleyScript, standing } = this
    if (!trolleyScript || !hasDeliveries(standing.description)) return
    standing.addLate('delivery', trolleyScript.deliveryCard)
    standing.addLate('trolley', trolleyScript.trolley)
    this.connectCard()
    const { delivery, trolley } = this.objects
    if (!delivery || !trolley) return
    trolley.connect(this.renderer, () => this.scene ?? this.root)
    if (delivery.text) trolley.writeCard(delivery.text)
    delivery.onWords = (words) => {
      trolley.writeCard(words)
    }
    trolley.onCard = (rect) => {
      delivery.dress(rect)
    }
    delivery.onPlace = (matrix, isOnDeck) => {
      trolley.setCard(matrix, isOnDeck)
    }
    trolley.onAppear = (isThere) => {
      delivery.letTrolleyDraw(isThere)
    }
    delivery.draw()
    trolley.views = () => {
      const { width, distance, x } = this.rig.view
      return [x, ...this.rig.stops].map((middle) => ({ x: middle, width, distance }))
    }
    trolley.onRoll = (shift) => {
      this.field.rollDeck(shift)
    }
    trolley.isDeckFree = () => this.field.waiting.length === 0
    trolley.onMove = this.changeShadows
    trolley.onChange = () => {
      this.moveTrolley()
      this.trolleyListener()
    }
    const { porter, field, objects: { doors } } = this
    if (!porter) return
    field.isTrolleyAside = (region) => porter.makeWay(region)
    this.objects.labels.isTrolleyAside = (region) => porter.makeWay(region)
    field.isTrolleyHere = () => trolley.isHere
    field.canLeaveDeck = (itemId) => porter.opens(itemId)
    field.isLoose = (itemId) => porter.isLoose(itemId)
    const { canTurn } = doors
    doors.canTurn = (isOpening) => canTurn(isOpening) && doors.waitingBays.every((bay) => porter.makeWay({ left: this.room.bays[bay]?.left ?? 0, right: this.room.bays[bay]?.right ?? 0, bottom: this.room.opening.bottom, top: this.room.opening.top }))
  }

  /** The things in front of the shelves pass the trolley as they pass the counter of the lift. While it rolls, its whole way to the left counts. */
  private moveTrolley() {
    const { trolley, delivery } = this.objects
    if (delivery?.front && trolley?.isAway !== false) {
      this.field.setTrolley({ ...this.cardRegion, front: delivery.front })
      return
    }
    if (!trolley) {
      this.field.setTrolley(null)
      return
    }
    const { left, right, top } = trolleyRegion(trolley.place, Math.max(0, this.field.deckTop - trolley.place.top))
    this.field.setTrolley(trolley.isAway ? null : { left: trolley.isHere ? left : -FAR_MM, right, top, front: TROLLEY.reach })
  }

  /** Shows the library again, because the porter gives other books to the room. */
  arrangeAgain() {
    if (this.whole) this.arrange(this.whole)
  }

  /** The objects whose scripts came after the room. */
  get lateObjects() {
    return this.standing.late
  }

  /** The reader sees the board of this book, or a travel brings it into the view. */
  isBoardWanted(itemId: string): boolean {
    const board = this.wantedBoardOf(itemId)
    if (board === undefined || !this.view) return false
    const area = this.view.cart.books.some(({ book }) => book.itemId === itemId) ? 'cart' : 'bookcase'
    const { shelf } = this.travels[area]
    const rows = area === 'cart' ? this.cart.rows : this.room.visibleRows
    return this.field.isBoardInView({ area, board }) || (board >= shelf && board < shelf + rows)
  }

  /** Nothing is on the way of the trolley or in front of it. */
  get isFrontFreeForTrolley(): boolean {
    const { trolley, drawers, labels } = this.objects
    if (!trolley || this.isPreparing || this.isChanging || this.guest.isFriend || this.deskView !== 'library' || this.absence.value > 0) return false
    if (this.wanted || this.pulled.awayId !== null || this.papers.hasCard || !this.areHandsEmpty || this.wantedLabel || labels.isWaiting || !drawers.isShut || !this.friends.isHome) return false
    return this.field.isFreeForTrolley({ ...trolleyRegion(trolley.place, 0), left: -FAR_MM })
  }

  readonly changeShadows = () => {
    this.motor.redraw()
  }

  /** Puts the room into the scene of the canvas when it is ready. Returns the function that takes it out. */
  attach(scene: Scene, requestFrame: () => void): () => void {
    this.scene = scene
    this.objects.lamp.attach(scene)
    this.motor.requestFrame = requestFrame
    this.preparation ??= this.prepare()
    void this.preparation.then(() => {
      if (this.scene !== scene || this.isDisposed) return
      scene.add(this.root)
      // three.js draws the shadows before it counts the lights of a new scene, and another number of lights means other shaders.
      this.renderer.compile(this.focusLine, this.rig.camera, scene)
      this.isPreparing = false
      this.changeShadows()
      const first = () => {
        // The scene has no motion yet, so it asks for its first frames itself.
        if (this.frames >= SHOWN_FRAMES) return
        requestFrame()
        requestAnimationFrame(first)
      }
      first()
    })
    return () => {
      this.scene = null
      scene.remove(this.root)
      this.motor.requestFrame = () => undefined
    }
  }

  /**
   * Compiles all shaders and draws the textures before the first frame. Firefox needs seconds for the shaders the first time. The page doesn't
   * wait for them: the library comes and the texts of the books are painted meanwhile.
   */
  private async prepare() {
    this.isPreparing = true
    // The shaders depend on the lights. The scene of the canvas gets the room only when it is ready.
    const scene = new Scene()
    scene.add(this.root)
    const target = this.compile(this.compiler, this.standing, scene)
    const shaders = this.compiler.finish((share) => { this.onPrepared(share) })
    const forms = this.loadForms(this.root, this.standing, scene, shaders)
    await shaders
    target.dispose()
    if (this.isDisposed) return
    performance.mark('room shaders')
    this.shared.finish()
    this.standing.finish()
    if (!(await forms)) return
    await graphicsDone(this.renderer)
    performance.mark('room textures')
  }

  /**
   * Names the shaders of a room, also the ones of the objects that come later. Otherwise a compile would stop the first motion of an object.
   *
   * @param scene has the room and all lights
   * @returns a small picture that the shaders of the shadows need until they are ready
   */
  private compile(compiler: PatientCompiler, { objects, materials, items }: StandingRoom, scene: Scene): WebGLRenderTarget {
    const { camera } = this.rig
    objects.lamp.attach(scene)
    // The picture of a shadow has other colors than the screen.
    const target = new WebGLRenderTarget(1, 1)
    const plain = new MeshDepthMaterial()
    const add = (object: Object3D) => {
      if (!(object instanceof Mesh)) return
      const mesh = object as Mesh<BufferGeometry, MeshStandardMaterial>
      const { material } = mesh
      compiler.add(mesh, camera, { scene })
      if (!mesh.castShadow) return
      // three.js makes the material of a shadow from the material of its thing, see `getDepthMaterial` there, and it draws the shadows before it
      // counts the lights. The same values give the same shader.
      const shadow = (mesh.customDepthMaterial as MeshDepthMaterial | undefined) ?? plain
      const prepared = () => Object.assign(shadow, { side: material.shadowSide ?? SHADOW_SIDES[material.side], map: material.map })
      compiler.add(mesh, camera, { material: prepared, scene, target })
    }
    scene.traverse(add)
    // The scene doesn't have them before the reader opens the first item.
    items.pulled.later.forEach(add)
    const { endpaper, pastedown, card, privateNote, plateShown, plateHidden, tag, note, refusal, sign, counter, focus, shade, veil, slip, nearSlip, indexCard, lowCard, lowSlip, crate, twine, padFelt, padInk, padSteel, padTin, padWet, roll, deskCard, deskPlate, deskLabel, deskFelt, deskBrass } = materials
    for (const material of [endpaper, pastedown, card, privateNote, plateShown, plateHidden, tag, note, refusal, sign, counter, focus, shade, veil, slip, nearSlip, indexCard, lowCard, lowSlip, crate, twine, padFelt, padInk, padSteel, padTin, padWet, roll, deskCard, deskPlate, deskLabel, deskFelt, deskBrass]) {
      compiler.add(this.focusLine, camera, { material, scene })
    }
    // The delivery card and the trolley come with their script, and then they give this paint its picture.
    const trolley = materials.paints[TROLLEY_PAINT]
    if (trolley instanceof MeshStandardMaterial) {
      trolley.map ??= new Texture()
      add(new Mesh(this.focusLine.geometry, trolley))
      const shadow = new MeshDepthMaterial({ side: trolley.shadowSide ?? SHADOW_SIDES[trolley.side], map: trolley.map })
      compiler.add(this.focusLine, camera, { material: () => shadow, scene, target })
    }
    return target
  }

  tick(seconds: number) {
    if (!this.isPreparing) this.frames++
    if (this.frames === SHOWN_FRAMES && !this.isCalm) this.showWhenCalm()
    // The time since the last frame is long after a rest.
    const time = this.wasMoving ? seconds : 1 / 60
    const frameMs = this.wasMoving ? seconds * 1000 : 0
    if (this.inspect) this.inspect(time, (part) => { this.move(part, frameMs) })
    else this.move(time, frameMs)
    this.wasMoving = this.motor.isMoving
    if (!this.wasMoving) this.friends.settle()
    if (this.wasMoving) this.linesAhead.stop()
    else this.linesAhead.start(this.field.ahead)
    this.covers.wait(this.wasMoving && !this.motor.isHurried && !this.isSending)
    this.picture.keepsShadows = this.wasMoving && this.frames % this.shadowEvery > 0
    this.isInFrame = true
    this.watcher?.onFrame(this.wasMoving)
    this.isInFrame = false
    const nearness = Math.max(this.pulled.progress, this.friends.nearness)
    this.objects.lamp.comeNear(nearness)
    const { night } = this.objects.lamp
    const { progress, brightness = 0 } = this.pulled
    const behindThing = Math.max(progress * (1 - brightness), this.friends.nearness) ** 2 * tokens['light.reading-dim'] * 0.8 * (1 - DIM_LESS_AT_NIGHT * night)
    // One veil for all, so a thing that opens at the desk doesn't make the room dark twice.
    const dim = Math.max(behindThing, this.deskDimAt(night), this.noRoom.value * tokens['light.no-room'])
    this.materials.veil.opacity = dim
    this.veil.visible = dim > 0.002
    this.pulled.showText(this.renderer.getPixelRatio())
  }

  /**
   * How much darker the room is behind the desk. At night, the room is dark enough for the desk. When the lamp of the room changes, the veil goes or comes
   * with its light.
   */
  deskDimAt(night: number): number {
    return this.rig.deskShare * tokens['light.desk-dim'] * (1 - night)
  }

  /** While the reader has no room, it is dark behind the desk (P-256). The light comes back at once behind the shutter. */
  setNoRoom(isNoRoom: boolean) {
    if (this.noRoom.target === Number(isNoRoom)) return
    this.noRoom.aim(Number(isNoRoom))
    if (this.cover?.isShut || this.isBeforeFirstPicture) this.noRoom.jump(this.noRoom.target)
    this.motor.start(this.stepNoRoom)
  }

  private readonly stepNoRoom = (seconds: number): boolean => this.noRoom.step(seconds)

  /** The first frames give the graphics card much work. The shutter waits for it, and the page stays alive. */
  private showWhenCalm() {
    void graphicsDone(this.renderer).then(() => {
      if (this.isDisposed || this.isCalm) return
      this.isCalm = true
      performance.mark('room drawn')
      this.onShown()
    })
  }

  private move(seconds: number, frameMs: number) {
    this.pace += ((this.next.length > 0 || this.isLeaving || this.isReturnWaiting || this.papers.isWaiting || AREAS.some((area) => this.travels[area].isWaiting) ? HURRY : 1) - this.pace) * Math.min(1, seconds / HURRY_SECONDS)
    this.field.pace = this.pace
    this.motor.tick(seconds * this.pace, frameMs)
    for (const [area, { back, at }] of this.detours) {
      const travel = this.travels[area]
      if (travel.shelf === at && (travel.isMoving || this.field.hasNewFor(area) || this.field.isAwaited(area))) continue
      this.detours.delete(area)
      if (travel.shelf === at) travel.goTo(back)
    }
    this.objects.doors.check()
    this.objects.labels.check()
    this.papers.check()
    this.objects.duster.check()
    this.objects.drawers.check()
    if (this.next.length > 0) this.takeNext()
    this.objects.delivery?.follow()
    this.porter?.step()
    if (this.wantedLabel) this.bringWantedLabel(this.wantedLabel)
    if (this.wanted && this.canPullOut(this.wanted)) this.pullOut(this.wanted)
  }

  /**
   * Changes the quality of the picture. In a frame, it comes before the drawing.
   *
   * @param ratio the pixels for one CSS pixel
   */
  setQuality(quality: Quality, ratio: number) {
    this.quality = quality
    this.ratio = ratio
    this.shadowEvery = quality.shadowEvery
    this.lightWell()
    // Outside of a frame, the canvas would be empty until the next one.
    if (this.applyRatio() && !this.isInFrame) this.renderNow()
  }

  /** Gives the quality to the lamp of the current room. */
  private lightWell() {
    if (!this.quality) return
    const { lamp } = this.objects
    lamp.setLightEvery(this.quality.lightEvery)
    lamp.setShadowSize(this.quality.shadowSize)
  }

  /** React Three Fiber sets the pixels of the screen after a change of the window. */
  private applyRatio(): boolean {
    if (this.renderer.getPixelRatio() === this.ratio) return false
    this.renderer.setPixelRatio(this.ratio)
    return true
  }

  /**
   * The scripts that load after the shutter is gone are there, with the library of the next room, or they failed. Until then, the room can still get a
   * new object, for example the keeper's side of the desk.
   */
  get isStartComplete(): boolean {
    return this.hasLateScripts
  }

  setStartComplete(isComplete: boolean) {
    this.hasLateScripts = isComplete
  }

  /** Nothing moves, and the picture has its last quality. */
  get isSettled(): boolean {
    return !this.isChanging && !this.motor.isMoving && !this.hasWaitingChange && !this.field.isWithoutTexts && !this.watcher?.isPending()
  }

  /** @param onPrepared gets the part of the shaders that are ready, from 0 to 1 */
  watchPreparation(onPrepared: (share: number) => void) {
    this.onPrepared = onPrepared
  }

  /** Sets the listeners for the ends of the motions. */
  listen(listeners: EngineListeners) {
    const { onRead, onReturned, onLanded, onShown, onSwitch } = listeners
    this.listeners = listeners
    this.onSwitch = onSwitch
    this.onShown = onShown
    // An engine that is on the screen already doesn't tell it again.
    if (this.isCalm) onShown()
    this.pulled.onRead = onRead
    this.pulled.onReturned = (itemId) => {
      this.markGap(false)
      onReturned(itemId)
    }
    this.field.onLanded = onLanded
  }

  /** Calls the listener for each new stop of the shelves. */
  listenToShelves(listener: () => void) {
    this.shelfListener = listener
    for (const travel of Object.values(this.travels)) travel.onGoal = listener
  }

  watchFrames(watcher: FrameWatcher | null) {
    this.watcher = watcher
  }

  /** The window has a new size. Only the camera changes. */
  frame(framing: Framing) {
    this.framing = framing
    this.deskPlan = planDesk(framing, tokens)
    this.objects.desk.setPlan(this.deskPlan)
    this.rig.frame(this.guest.isFriend ? besideEdge(framing) : framing, this.room.ends.left)
    this.field.look(this.rig.targetX)
    this.look(this.deskView, true)
    // Behind the shutter, nobody sees that the camera takes another place.
    if (this.cover?.isShut) this.rig.endPan()
  }

  /** The reader hasn't seen the room yet, so a thing can be at its place at once. */
  get isBeforeFirstPicture(): boolean {
    return this.frames < SHOWN_FRAMES
  }

  /**
   * Goes near to the ring of old labels, or back.
   *
   * @param at the place that the reader looks at, from the hook, or `null` for the way back
   */
  lookAtRing(at: { x: number; y: number } | null) {
    const { oldLabels } = this.objects
    if (at === null) {
      this.rig.goNear(null)
      return
    }
    if (!this.framing) return
    this.isAtFriends = false
    // The texts of the near things get their pixels before the camera starts. From far, they look the same as before.
    this.printNear(NEAR_TEXT)
    const { innerWidth: width, innerHeight: height } = window
    const view = planNearView(oldLabels.bottom, { width, height }, tokens['size.near-margin'])
    const { x, y, z } = oldLabels.middle
    const distance = height / 2 / LENS / view.scale
    const middle = y + viewOn(view, at.y)
    const rise = riseOver(distance, z, middle - this.room.floor, y + oldLabels.bottom - this.room.floor)
    this.rig.goNear({ x: x + besideHook(at.x, width / view.scale), y: middle, height: (distance + z) * 2 * LENS, rise, shift: -rise / distance / LENS })
  }

  /** Goes near to the object for friends, or back. @param view the middle of the view from the right end of the top of the bookcase, and the pixels for one millimeter at its depth */
  lookAtFriends(view: { x: number; y: number; z: number; scale: number } | null) {
    if (view === null) {
      this.rig.goNear(null)
      return
    }
    this.isAtFriends = true
    const { right, top } = this.room.bookcase
    const distance = window.innerHeight / 2 / LENS / view.scale
    this.rig.goNear({ x: right + view.x, y: top + view.y, height: (distance + view.z) * 2 * LENS, rise: 0, shift: 0 })
  }

  /** The reader is at the usual place again, so the names on the wall give their extra pixels back. */
  endNearLook() {
    this.printNear(1)
  }

  /** @param times how much sharper the names on the wall are than the other texts of the room */
  private printNear(times: number) {
    if (this.nearTimes === times || this.density === 0) return
    this.nearTimes = times
    this.objects.spareLabel.print(this.density * times)
    this.objects.lever.print(this.density * times)
    this.motor.redraw()
  }

  /** Looks at the library, at the desk, or into its drawer. */
  look(view: DeskView, isInstant = this.frames < SHOWN_FRAMES) {
    const isSame = view === this.deskView
    this.deskView = view
    if (!this.deskPlan || (isSame && !isInstant)) return
    const { above, shift, back, sitDown } = this.deskPlan
    const isDrawer = view === 'drawer'
    // Above the desk, the camera is where the plan wants it. A part of the way is a motion of the desk itself.
    const rise = view === 'library' ? 0 : view === 'desk' ? -sitDown : above.drawer - above.library
    const lift = above.library + rise - above[view]
    const { rig, objects: { desk } } = this
    const look = { isDesk: view !== 'library', rise, lift, shift: isDrawer ? shift : 0, back: isDrawer ? back : 0 }
    const mustGoDown = look.isDesk && !isInstant && desk.edge !== null && rig.isLeavingDesk && [...this.extras.values()].some((extra) => extra.isWaitingForDesk)
    if (mustGoDown) rig.lookAfterDesk(look, () => desk.edge === null)
    else rig.look(look, isInstant)
  }

  /**
   * The desk belongs to the place of the reader, so it is always at the same distance from the camera. When the camera isn't at a usual place, the
   * desk would stand in the furniture. It is below the window when the camera leaves its usual place and when it comes back, so nobody sees that it goes.
   */
  private placeDesk() {
    if (!this.deskPlan) return
    const { x, y, distance } = this.rig.view
    const { desk } = this.objects
    desk.place(x, y - this.deskPlan.above.library + this.rig.deskLift, distance - this.deskPlan.distance - this.rig.leanedBack, !this.rig.isAtUsualPlace)
    this.materials.floorEnd.value = desk.edge === null ? NO_END : desk.group.position.z
    this.papers.cutBelow(desk.edge)
    this.placeFocusLine()
  }

  /**
   * Nobody is signed in: the shelves travel up and out of the case with their books. For the next reader, they come back
   * with other books.
   */
  setAway(isAway: boolean) {
    if (isAway) {
      this.setReturnWaiting(false)
      this.newLibrary = null
    }
    if (this.absence.target > 0 === isAway) return
    if (!isAway && this.isGoing) {
      this.setReturnWaiting(true)
      return
    }
    if (this.newLibrary) this.arrange(this.newLibrary)
    if (isAway) {
      this.isStale = true
      this.field.sinkAll()
      // A book in the hand goes to its place first.
      if (this.whole?.heldItemId) this.arrange(Object.create(this.whole, { heldItemId: { value: null } }) as BookcaseView)
      // A case without shelves gets the empty boards from below.
      if (!this.view) this.absence.jump(this.isEmpty ? 1 : 2)
      this.showEmptyShelves(false)
    }
    this.absence.aim(Number(isAway))
    if (this.frames < SHOWN_FRAMES) this.absence.jump(this.absence.target)
    this.motor.start(this.stepAway)
  }

  /** The reader left, and the shelves didn't start on their way out. */
  private get isLeaving(): boolean {
    return this.absence.target > 0 && this.absence.value === 0 && this.isStale
  }

  /** The shelves of the last reader are on their way out, or they wait for it. */
  private get isGoing(): boolean {
    return this.isStale && this.absence.target > 0 && !(this.absence.isAtRest && this.absence.value === 1 && !this.field.hasGiven)
  }

  private setReturnWaiting(isWaiting: boolean) {
    if (this.isReturnWaiting === isWaiting) return
    this.isReturnWaiting = isWaiting
    this.onSwitch(isWaiting)
  }

  private readonly stepAway = (seconds: number): boolean => {
    // The shelves take their books with them, so each book is at its place first.
    if (this.isLeaving && (this.next.length > 0 || this.field.isInMotion)) return true
    const isMoving = this.absence.step(seconds)
    for (const { mesh } of this.standing.spares) mesh.visible = this.absence.value > 0
    for (const area of AREAS) this.applyScroll(area)
    const isGone = !isMoving && this.absence.value === 1
    if (!isGone) return isMoving
    // The next library can have the book that goes down in the crate now.
    if (this.isStale && this.field.hasGiven) return true
    this.forgetReader()
    if (!this.isReturnWaiting) return false
    this.setReturnWaiting(false)
    this.setAway(false)
    return true
  }

  private forgetReader() {
    if (!this.isStale) return
    this.isStale = false
    this.view = this.whole = this.shown = null
    this.next.length = 0
    this.detours.clear()
    this.standing.plan = { sections: [], ends: [], rows: 0 }
    this.field.forget()
    for (const travel of Object.values(this.travels)) travel.jumpTo(0)
  }

  /** The case has its back and empty boards until the library comes. They are at the places of the first boards. */
  showEmptyShelves(isEmpty: boolean) {
    if (this.isEmpty === isEmpty) return
    this.isEmpty = isEmpty
    for (const { mesh, rows } of this.standing.spares) {
      mesh.visible = isEmpty
      mesh.position.y = isEmpty ? 0 : rows * this.room.row - 0.3
    }
    this.changeShadows()
  }

  /** The shutter is in front of the room, so nobody sees its motions. */
  setHidden(isHidden: boolean) {
    this.motor.isHurried = isHidden
    if (!isHidden) this.field.reveal()
  }

  /** Behind the shutter, the room comes to rest, and the covers in the view get their pictures. */
  async settleHidden(): Promise<void> {
    this.setHidden(true)
    let end = Infinity
    // React gives the library in one of the next frames.
    for (let still = 0; still < STILL_FRAMES && !this.isDisposed;) {
      await nextFrame()
      still = this.isSettled ? still + 1 : 0
      if (still > 0 && end === Infinity) end = performance.now() + LONGEST_COVERS_MS
      if (this.field.isWaitingForCovers && performance.now() < end) still = 0
    }
    this.setHidden(false)
  }

  /** A reader is here, but the shelves of the last one are still in the case. Nobody can use the room then. */
  get isSwitching(): boolean {
    return this.isReturnWaiting
  }

  /** Nothing is in front of the own room or in the hand of the reader. */
  private get isRoomFree(): boolean {
    return this.next.length === 0 && !this.wanted && !this.view?.heldItemId && this.papers.all.length === 0 && this.pulled.awayId === null && this.friends.isHome && this.deskView === 'library' && this.objects.duster.isHome
  }

  /** For the tests. */
  get isAway(): boolean {
    return this.absence.value > 0
  }

  /** The scene of React Three Fiber, which has the lights and the root of the room. */
  get stage(): Scene | null {
    const { parent } = this.root
    return parent instanceof Scene ? (parent as Scene) : null
  }

  /** Draws a frame now. A canvas with a new size is empty until then. */
  renderNow() {
    const { stage } = this
    if (this.isPreparing || !stage) return
    if (this.ratio > 0) this.applyRatio()
    if (this.isSending && this.picture.isOnCanvas) return
    this.pulled.showText(this.renderer.getPixelRatio())
    this.picture.draw(stage, this.rig.camera, true)
  }

  /**
   * Draws the complete room now, and returns a picture that a test can read. The canvas shows it too.
   *
   * @param keepsShadows the shadows stay as they are, also for a thing that the test hid
   */
  takePicture(keepsShadows = false): Picture {
    const { picture, stage } = this
    if (!stage) throw new Error('The room is not on the screen.')
    const before = picture.keepsShadows
    picture.keepsShadows = keepsShadows
    picture.watch.forget()
    picture.draw(stage, this.rig.camera, true)
    picture.keepsShadows = before
    return picture
  }

  /** Compares the picture on the screen with a complete new one, for the tests. */
  comparePicture() {
    if (!this.stage) throw new Error('The room is not on the screen.')
    return this.picture.compareWithPlain(this.stage, this.rig.camera)
  }

  /** Draws what `tick` changed. */
  draw() {
    const { stage } = this
    if (!this.isPreparing && !this.isSending && stage) this.picture.draw(stage, this.rig.camera)
  }

  /** Draws the texts for the pixel density of the screen. */
  setPixelRatio(ratio: number) {
    const density = TEXT_DENSITY * ratio
    if (density === this.density) return
    this.density = density
    this.print()
    if (this.whole) this.arrange(this.whole)
  }

  /** A short cross-fade in place of a motion, for a reader who wants less motion. */
  fade() {
    this.renderer.domElement.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: tokens['motion.fade'] })
  }

  /** Draws the texts of the objects. */
  private print() {
    this.printBodies()
    for (const extra of this.extras.values()) extra.print?.(this.density)
    this.oldPrints.clear()
  }

  /** Draws the texts of the desk and of the objects that belong to the room. */
  private printBodies() {
    const extras = new Set<Printed>(this.extras.values())
    for (const thing of this.oldPrints) if (!extras.has(thing)) this.oldPrints.delete(thing)
    const times = this.nearTimes
    this.nearTimes = 1
    for (const body of [...this.standing.bodies, this.desk]) {
      body.print?.(this.density)
      this.prints++
    }
    // The files of a font can come while the reader is near the ring.
    this.printNear(times)
  }

  /** Draws the texts of the new room that `printAhead` didn't draw, or that are old already. The desk goes from room to room and keeps its own. */
  private printRest(old: StandingRoom) {
    const { standing, oldPrints, nearTimes: times } = this
    for (const body of old.bodies) oldPrints.delete(body)
    this.nearTimes = 1
    for (const body of standing.bodies) {
      const isOld = oldPrints.delete(body)
      if (!isOld && standing.isPrinted(body, this.density)) continue
      body.print?.(this.density)
      this.prints++
    }
    this.printNear(times)
  }

  /**
   * The next room has another trolley, and it gets the same listeners.
   *
   * @param listener the trolley has other buttons
   * @param onLeave the trolley must go while the slip can still be in front of the reader
   */
  listenToTrolley(listener: () => void, onLeave: () => void) {
    this.trolleyListener = listener
    if (this.porter) Object.assign(this.porter, { onChange: listener, onLeave })
    this.moveTrolley()
  }

  /** Puts a thing into the room. Returns the function that takes it out. */
  addExtra(name: string, extra: RoomExtra): () => void {
    this.extras.set(name, extra)
    this.root.add(extra.group)
    if (this.density > 0) extra.print?.(this.density)
    extra.place?.()
    // A thing that isn't in the view changes nothing in the picture.
    if (extra.group.visible) this.motor.redraw()
    return () => {
      this.extras.delete(name)
      this.oldPrints.delete(extra)
      extra.group.removeFromParent()
      extra.dispose()
      this.changeShadows()
    }
  }

  /** Gives a large thing to the graphics card before the reader sees it: its shaders, and then its forms in parts. */
  async loadThing(object: Object3D) {
    await this.prepareShaders(object)
    const { stage } = this
    if (!stage || this.isDisposed) return
    await new FormLoader(this.renderer, stage, this.sentForms).load(() => formsOf([object]), Promise.resolve(), async () => {
      await nextFrame()
      return !this.isDisposed && object.parent !== null
    })
  }

  /** Compiles the shaders of a thing that comes after the start of the room. Otherwise its first motion would wait for them. */
  async prepareShaders(object: Object3D) {
    while (this.isPreparing || !this.stage) {
      if (this.isDisposed) return
      await nextFrame()
    }
    const compiler = new PatientCompiler(this.renderer)
    compiler.add(object, this.rig.camera, { scene: this.stage })
    await compiler.finish()
  }

  /** Nothing is in front of the room, no change waits, and the floor below the crate is shut, so another room can come. */
  get canLeaveRoom(): boolean {
    return !this.isPreparing && !this.isChanging && this.porter?.isAway !== false && this.objects.delivery?.isAtRest !== false && this.next.length === 0 && this.pulled.awayId === null && this.papers.all.length === 0 && this.field.isCrateAtRest && !this.guest.isFriend && (this.areShelvesHome || this.areShelvesAway)
  }

  private get areShelvesHome(): boolean {
    return this.absence.value === 0 && this.absence.target === 0
  }

  /** The shelves of the last reader left the case with their books, and the next ones didn't come. */
  private get areShelvesAway(): boolean {
    return this.absence.value === 1 && this.absence.target === 1 && !this.isStale
  }

  /** @returns `false` when the engine stopped before the room was free, see `canLeaveRoom` */
  async whenFree(): Promise<boolean> {
    while (!this.canLeaveRoom) {
      if (this.isDisposed) return false
      await nextFrame()
    }
    return true
  }

  /** The rooms beside this one. */
  get ways(): Ways {
    return this.standing.ways
  }

  /** Why the reader can't leave the room, or `null`. It is about the things that the reader sees, and not about motions that end soon. */
  get stayReason(): StayReason | null {
    if (this.guest.isFriend) return 'guest'
    if (this.deskView !== 'library') return 'desk'
    if (this.view?.heldItemId || !this.objects.duster.isHome) return 'hand'
    // The strip with the words of the crate is a paper too.
    if (!this.field.isCrateAtRest) return 'crate'
    return this.papers.all.length > 0 || this.pulled.awayId !== null || this.wanted || !this.friends.isHome ? 'paper' : null
  }

  /** @param onAhead runs when the next room is ready, and when it isn't there anymore */
  listenToAhead(onAhead: () => void) {
    this.onAhead = onAhead
  }

  /** The height of the upper edge of the view at the wall. The lens can look down at the desk. */
  private readonly viewTop = (): number => {
    const { camera } = this.rig
    camera.updateMatrixWorld()
    const near = new Vector3(0, 1, -1).unproject(camera)
    const far = new Vector3(0, 1, 1).unproject(camera)
    return near.lerp(far, (WALL_Z - near.z) / (far.z - near.z)).y
  }

  /**
   * The signs of the new ways come down from above the view, and the other ones go up. Before the first picture, they hang at their places.
   *
   * The walls never change in the view of the reader (P-285, P-294): the shutter of the room comes down first. In the library, it waits until the room is at
   * rest and nothing is open or in the hand.
   *
   * @param row the IDs of the rooms of the reader, from the left to the right
   */
  setRow(row: readonly string[], watch: Partial<RowWatch> = {}) {
    this.row = row
    this.rowWatch = { ...NO_WATCH, ...watch }
    const { onChange } = this.rowWatch
    if (this.ahead && !row.includes(this.ahead.id)) this.forgetAhead()
    if (hasSameWays(this.standing.ways, waysOf(row, this.description.id))) {
      this.stopWalls()
      onChange()
      return
    }
    if (this.isRoomHidden) void this.changeWalls()
    else if (this.canCover) this.changeBehindShutter()
    else void this.waitForShutter()
  }

  /** Nobody sees the room, so its walls can change at once. */
  private get isRoomHidden(): boolean {
    return this.density === 0 || this.rowWatch.isHidden()
  }

  /** Nothing is on its way in front of the shelves, or in the hand there. The shutter would go through it. */
  private get isFrontClear(): boolean {
    const { labels, oldLabels, duster } = this.objects
    return this.field.isFrontEmpty && duster.isAtHook && !labels.isInWay && !oldLabels.isInWay
  }

  /** At the desk, the shutter comes down behind it as soon as nothing flies in front of the shelves. In the library, it waits for the reader too. */
  private get canCover(): boolean {
    if (!this.cover || !this.isFrontClear) return false
    return this.desk.edge !== null || (this.canGo && this.canLeaveRoom && !this.objects.waySign.isTurned && !this.motor.isMoving && !this.hasWaitingChange && this.rowWatch.isFree())
  }

  /** A thing that is open can stay open for a long time. The news of the last row counts. */
  private async waitForShutter() {
    if (this.isWaitingForShutter) return
    this.isWaitingForShutter = true
    while (!this.isDisposed && !this.canCover && !this.isRoomHidden) await nextFrame()
    this.isWaitingForShutter = false
    if (this.isDisposed) return
    if (hasSameWays(this.standing.ways, waysOf(this.row, this.description.id))) this.rowWatch.onChange()
    else if (this.isRoomHidden) void this.changeWalls()
    else this.changeBehindShutter()
  }

  private changeBehindShutter() {
    const { waySign, lamp } = this.objects
    const { onCover } = this.rowWatch
    waySign.setWaiting(true)
    onCover(true)
    this.cover?.hide(this.changeWalls, () => {
      waySign.setWaiting(false)
      onCover(false)
    }, { room: this.description.id, night: lamp.night })
  }

  /** Builds the walls for the newest row. The promise ends when the room has them. */
  private readonly changeWalls = async (): Promise<void> => {
    const { standing: room, motor } = this
    const ways = waysOf(this.row, this.description.id)
    if (this.wallChange?.isFor(room, ways)) return this.wallChange.whenDone
    this.stopWalls()
    if (this.isRoomHidden || hasSameWays(room.ways, ways)) {
      this.rowWatch.onChange()
      if (room.setWays(ways)) {
        // The texts of the room can be there already, and the signs are new.
        if (this.density > 0) this.objects.waySign.print(this.density)
        this.changeShadows()
      }
      return
    }
    this.wallChange = new WallChange({
      motor, room, ways,
      send: (parcel) => { if (this.stage) this.picture.send(this.stage, this.rig.camera, parcel) },
      onReady: () => {
        this.wallChange = null
        this.rowWatch.onChange()
        room.setWays(ways, this.viewTop)
        // The signs are new.
        this.objects.waySign.print(this.density)
        this.changeShadows()
      },
    })
    return this.wallChange.whenDone
  }

  private stopWalls() {
    this.wallChange?.cancel()
    this.wallChange = null
  }

  private forgetAhead() {
    const { ahead } = this
    if (!ahead) return
    this.ahead = null
    ahead.gate.close()
    for (const body of ahead.room?.bodies ?? []) this.oldPrints.delete(body)
    ahead.room?.dispose()
  }

  /** The next room is complete, so the reader can go there at once. */
  isRoomReady(id: string): boolean {
    return this.ahead?.isReady === true && this.ahead.id === id
  }

  /** The next room is on its way, and nothing moves yet. When it is complete, the lamp of its sign goes on without another input. */
  get isLampOfSignDue(): boolean {
    const { ahead } = this
    return ahead !== null && SIDES.some((side) => this.ways[side] === ahead.id && this.objects.waySign.isClosed(side))
  }

  /**
   * Builds another room, with all its shaders and pictures. Nobody sees it, and nothing in the current room moves. The room waits until the
   * reader goes there.
   *
   * The reader wants this room now. For a room that nobody asked for, see `prepareAhead`.
   */
  async prepareRoom(description: RoomDescription): Promise<StandingRoom | null> {
    if (this.preparation) await this.preparation
    if (this.isDisposed) return null
    const known = this.ahead
    known?.gate.hurry()
    if (known?.description === description) return known.whenReady
    // A room that isn't ready yet can't go away in the middle of the work.
    if (known) {
      await known.whenReady
      if (this.ahead === known) this.forgetAhead()
      return this.prepareRoom(description)
    }
    const gate = new RestGate(() => this.isIdle)
    gate.hurry()
    return this.startAhead(description, gate)
  }

  /**
   * Prepares the room beside this one before the reader asks for it (P-316). The work waits until the room in the view is at rest for some seconds, and it
   * stops between two parts while the reader does something. It draws no frame. Only the lamp of the sign moves at its end.
   *
   * @param load brings the description of the room
   * @returns stops the wait. A preparation that started goes on.
   */
  prepareAhead(load: () => Promise<RoomDescription | null>): () => void {
    const gate = new RestGate(() => this.isIdle)
    let hasStarted = false
    const start = async () => {
      if (!(await gate.settle())) return
      const description = await load()
      if (!description || !(await gate.pass()) || this.isDisposed || this.ahead || !this.row.includes(description.id)) return
      hasStarted = true
      await this.startAhead(description, gate)
    }
    void start()
    return () => { if (!hasStarted) gate.close() }
  }

  /** The room is at rest and complete, and the reader does nothing in it. */
  private get isIdle(): boolean {
    return this.canGo && this.canLeaveRoom && this.isSettled && this.isStartComplete && this.rowWatch.isFree() && !this.rowWatch.isHidden()
  }

  private async startAhead(description: RoomDescription, gate: RestGate): Promise<StandingRoom | null> {
    const ahead: Ahead = { id: description.id, description, room: null, isReady: false, whenReady: Promise.resolve(null), gate }
    this.ahead = ahead
    ahead.whenReady = this.raise(ahead)
    try {
      ahead.isReady = (await ahead.whenReady) !== null
    } catch (error) {
      // The next try starts again.
      if (this.ahead === ahead) this.forgetAhead()
      throw error
    }
    this.onAhead()
    return ahead.isReady ? ahead.room : null
  }

  /** Before each part of the work for a room beside the current one: the page answers the inputs first. @returns `false` when nobody needs the work */
  private async nextPart(gate: RestGate): Promise<boolean> {
    await (gate.isPatient || this.motor.isMoving ? nextFrame() : nextTask())
    return (await gate.pass()) && !this.isDisposed
  }

  /** Builds the next room, prints the texts of its objects, and gives it to the graphics card. Each object is a part for itself. */
  private async raise(ahead: Ahead): Promise<StandingRoom | null> {
    const { gate, description, id } = ahead
    const compiler = new PatientCompiler(this.renderer)
    // It gets its walls now. Later, they would go to the graphics card while the camera moves.
    const work = this.build(description, this.standing.shape, compiler, this.standing, waysOf(this.row, id))
    let room: StandingRoom | null = null
    while (!room) {
      if (!(await this.nextPart(gate))) {
        // It releases the parts that are there.
        work.return(undefined as never)
        return null
      }
      const { done, value } = work.next()
      if (done) ahead.room = room = value
    }
    if (this.trolleyScript && hasDeliveries(description)) {
      // They print at the change, because their picture needs the scene of the room.
      room.addLate('delivery', this.trolleyScript.deliveryCard)
      room.addLate('trolley', this.trolleyScript.trolley)
      if (!(await this.nextPart(gate))) return null
    }
    const library = this.libraryOf(description)
    if (library) {
      room.fitAhead(library)
      if (!(await this.nextPart(gate))) return null
    }
    if (this.density > 0) {
      for (const prints = room.printAhead(this.density); !prints.next().done; ) {
        this.prints++
        if (!(await this.nextPart(gate))) return null
      }
    }
    return this.finishRoom(room, compiler, gate)
  }

  private async finishRoom(room: StandingRoom, compiler: PatientCompiler, gate: RestGate): Promise<StandingRoom | null> {
    const scene = new Scene()
    scene.add(room.group)
    this.lightDesk(scene)
    const target = this.compile(compiler, room, scene)
    const shaders = compiler.finish(undefined, () => gate.pass())
    const forms = this.loadForms(room.group, room, scene, shaders, gate)
    await shaders
    target.dispose()
    if (!(await gate.pass()) || this.isDisposed) return null
    room.finish()
    if (!(await forms)) return null
    await graphicsDone(this.renderer)
    return room
  }

  /**
   * Gives the forms of a room to the graphics card, also the ones that the window doesn't show yet and the ones of an open item. It uses the time while the shaders
   * compile. At the start, the shutter covers the room, so the rest goes at once after that. For a room beside the current one, each part has a frame of a
   * motion for itself.
   *
   * @returns `false` when the room is gone
   */
  private async loadForms(things: Object3D, { items }: StandingRoom, scene: Scene, shaders: Promise<void>, gate?: RestGate): Promise<boolean> {
    let hasShaders = false
    void shaders.then(() => { hasShaders = true })
    await new FormLoader(this.renderer, scene, this.sentForms).load(() => formsOf([things, ...items.pulled.later]), shaders, async () => {
      if (gate) return this.nextPart(gate)
      if (!this.isPreparing) await (this.motor.isMoving ? nextFrame() : nextTask())
      else if (!hasShaders) await nextTask()
      return !this.isDisposed
    })
    return !this.isDisposed
  }

  /** A scene with a room has the light of the desk too. With another number of lights, all things need other shaders. */
  private lightDesk(scene: Scene) {
    this.desk.group.updateWorldMatrix(true, true)
    this.desk.group.traverse((object) => {
      if (!('isLight' in object)) return
      const light = object.clone(false)
      object.matrixWorld.decompose(light.position, light.quaternion, light.scale)
      scene.add(light)
    })
  }

  /**
   * Another room comes in place of the current one. Nobody sees it, because something covers the room. The new room is complete before the old
   * one leaves, so both use the same shaders and the first frame isn't late. Then the old room releases everything that it had on the graphics
   * card.
   */
  async enterRoom(description: RoomDescription): Promise<void> {
    if (!this.canLeaveRoom) throw new Error('The room is in use.')
    this.isChanging = true
    try {
      const { standing: old } = this
      const next = await this.prepareRoom(description)
      if (!next || this.isDisposed) return
      this.replaceRoom(old, next)
      old.dispose()
    } finally {
      this.isChanging = false
    }
  }

  /**
   * The reader goes to the room beside this one. The camera travels over the extension, the column, and the other extension. All work for the new
   * room comes before the motion: its shaders, its pictures, its texts, and its shadows. Until the camera stops, the picture has both rooms: the
   * new one at its usual place, and the old one beside it in a scene with lights of its own.
   *
   * @returns `false` when something came between the press and the motion
   */
  async goTo(description: RoomDescription, side: Side): Promise<boolean> {
    if (this.isChanging || this.stayReason) return false
    this.isChanging = true
    let old: StandingRoom | null = null
    try {
      const next = await this.prepareRoom(description)
      if (!next || !(await this.comeToRest())) return false
      const from = { ...this.rig.view }
      old = this.standing
      const step = stepTo(old.room, next.room, side)
      const isCalm = prefersReducedMotion()
      if (!isCalm) this.putBeside(old, -step)
      next.items.field.comeInParts()
      this.isSending = true
      this.replaceRoom(old, next)
      if (isCalm) {
        if (!(await this.sendRoom())) return false
        this.fade()
        this.renderNow()
        return true
      }
      // A narrow window comes to the bay beside the column first.
      this.rig.goTo(side === 'right' ? 0 : next.room.width)
      this.rig.startWay({ x: from.x - step, y: from.y, height: from.height })
      if (!(await this.sendRoom())) return false
      await this.warm()
      if (this.isDisposed) return false
      const now = performance.now()
      const isAgain = now - this.arrivedAt < AGAIN_MS
      await new Promise<void>((resolve) => { this.rig.go((tokens['motion.way'] / 1000) * (isAgain ? AGAIN_SHARE : 1), resolve) })
      this.arrivedAt = performance.now()
      return true
    } finally {
      this.isSending = false
      this.picture.setBeside(null)
      old?.dispose()
      this.isChanging = false
      this.onAhead()
      this.changeShadows()
    }
  }

  /** The motions of the current room end first, because nothing moves in a room that leaves. */
  private async comeToRest(): Promise<boolean> {
    const end = performance.now() + LONGEST_REST_MS
    while (this.motor.isMoving || this.hasWaitingChange || !this.canGo) {
      if (this.isDisposed || performance.now() > end) return false
      await nextFrame()
    }
    return true
  }

  private get canGo(): boolean {
    return this.areShelvesHome && this.stayReason === null
  }

  private putBeside(old: StandingRoom, x: number) {
    const scene = new Scene()
    old.group.position.x = x
    scene.add(old.group)
    this.lightDesk(scene)
    old.objects.lamp.attach(scene)
    scene.updateMatrixWorld()
    // The pictures of the shadows stay, and only their place is another one.
    scene.traverse((light) => { if (light instanceof SpotLight) light.shadow.updateMatrices(light) })
    this.picture.setBeside(scene)
  }

  /**
   * Gives the new room to the graphics card in parts. Until all of it is there, the canvas keeps the picture of the old one.
   *
   * @returns `false` when the room is gone
   */
  private async sendRoom(): Promise<boolean> {
    const end = performance.now() + LONGEST_SEND_MS
    const { standing, stage, field } = this
    // The camera stands still, so the images of the covers can load.
    this.covers.wait(false)
    const loadForms = async () => { if (stage) await this.loadForms(standing.group, standing, stage, Promise.resolve()) }
    const forms = loadForms()
    // The texts and the covers of the visible things. Only the network can be too slow.
    while (!this.isDisposed && (field.isWithoutTexts || (field.isWaitingForCovers && performance.now() < end))) await nextFrame()
    await forms
    field.endParts()
    // The texts changed some of the forms.
    await loadForms()
    while (!this.isDisposed && this.picturesAhead.send(standing.group, WORDS_IN_A_FRAME)) await nextFrame()
    this.isSending = false
    return !this.isDisposed
  }

  /** Draws the whole way before the motion, so no shader waits for its first picture during it. */
  private async warm() {
    this.renderNow()
    const { stage, picture, rig } = this
    if (stage) for (const time of [0.5, 1]) rig.lookAhead(time, () => { picture.warm(stage, rig.camera) })
    this.renderNow()
    await graphicsDone(this.renderer)
  }

  /**
   * Gives a thing that is out of the view to the graphics card, so the motion that shows it sends nothing. The canvas keeps its picture.
   *
   * @returns `false` before the first picture of the room
   */
  loadAhead(thing: Object3D): boolean {
    const { stage, picture, rig } = this
    if (!stage) return false
    const { visible } = thing
    const culled: Object3D[] = []
    thing.traverse((part) => { if (part.frustumCulled) culled.push(part) })
    thing.visible = true
    for (const part of culled) part.frustumCulled = false
    const isLoaded = picture.warm(stage, rig.camera)
    for (const part of culled) part.frustumCulled = true
    thing.visible = visible
    return isLoaded
  }

  /** The new room takes the place of the old one. The caller releases the old one. */
  private replaceRoom(old: StandingRoom, next: StandingRoom) {
    const { travels, rig, root, veil, items } = this
    this.linesAhead.stop()
    this.stopWalls()
    this.leftAt.set(old.description.id, { shelves: { bookcase: travels.bookcase.target, cart: travels.cart.target }, x: rig.targetX })
    this.hover(null)
    this.focusItem(null)
    this.ahead = null
    if (old.group.parent === root) root.remove(old.group)
    next.objects.lamp.follow(old.objects.lamp)
    this.standing = next
    next.setWays(waysOf(this.row, next.description.id))
    root.add(next.group)
    veil.geometry.dispose()
    veil.geometry = createVeil(next.room)
    this.detours.clear()
    this.wanted = null
    this.wantedLabel = null
    this.connect()
    if (this.scene) this.objects.lamp.attach(this.scene)
    if (this.listeners) this.listen(this.listeners)
    this.listenToShelves(this.shelfListener)
    this.lightWell()
    // The other things have their prints already. React replaces some of them in `onRoom`, and each new one prints when it comes.
    if (this.density > 0) this.printRest(old)
    this.field.changeLibrary(false)
    // The next room has another part of the library. React gives it in the same call.
    this.view = this.whole = this.shown = null
    this.next.length = 0
    this.showEmptyShelves(true)
    if (this.framing) this.frame(this.framing)
    this.setItems(items)
    this.onRoom()
    this.field.reveal()
    const place = this.leftAt.get(next.description.id)
    if (place) {
      for (const area of AREAS) this.travels[area].jumpTo(place.shelves[area])
      rig.goTo(place.x)
    }
    this.changeShadows()
  }

  /**
   * Another library comes into the room: the one of a friend, or the own one again. Nobody sees it, because something covers the room.
   * The next call is `arrange`, and then `returnHome` for the own library.
   *
   * @param number another number for each change
   * @param isGrowing more books of this library come later
   */
  changeLibrary(isFriend: boolean, number: number, isGrowing: boolean) {
    const { guest, travels } = this
    if (guest.number === number) return
    if (isFriend && !guest.isFriend) this.home = { shelves: { bookcase: travels.bookcase.target, cart: travels.cart.target }, x: this.rig.targetX }
    this.guest = { isFriend, number }
    this.view = this.whole = this.shown = null
    this.standing.plan = { sections: [], ends: [], rows: 0 }
    // A change of the last library that still waits belongs to nobody now.
    this.next.length = 0
    this.wanted = null
    this.wantedLabel = null
    this.detours.clear()
    this.waitingId = null
    this.focusedItem = null
    this.field.changeLibrary(isGrowing)
    this.objects.doors.forget()
    this.objects.labels.forget()
    for (const travel of Object.values(travels)) travel.jumpTo(0)
    this.standing.receiveGuest(isFriend)
    if (this.framing) this.frame(this.framing)
    if (isFriend) this.rig.goTo(0)
    this.changeShadows()
  }

  /** The shelves and the camera go to their places from before the visit. */
  returnHome() {
    const { home, travels } = this
    if (!home || this.guest.isFriend) return
    this.home = null
    for (const area of AREAS) travels[area].jumpTo(home.shelves[area])
    this.rig.goTo(home.x)
  }

  /** The friend doesn't show the wishlist, so no cart stands in the room. */
  private showCart(isThere: boolean) {
    if (this.standing.showCart(isThere)) this.changeShadows()
  }

  /** Shows a new state of the library. It waits when a motion that is on its way is in the way of a new one. */
  arrange(whole: BookcaseView, wholeCrate: readonly PlacedInCrate[] = this.crate) {
    this.crate = wholeCrate
    if (this.isGoing) {
      this.newLibrary = whole
      return
    }
    this.whole = whole
    const view = this.description.library(whole)
    const crate = this.description.crated(wholeCrate)
    this.newLibrary = null
    if (this.absence.target > 0) this.forgetReader()
    this.view = view
    if (this.density === 0) return
    const last = this.next.at(-1)
    // Only the last place of a book in the hand counts. Each other action has its own motion.
    const isSameHand = last !== undefined && last.view.heldItemId === view.heldItemId
    if (isSameHand && hasSameBooks(last.crate, crate) && view.heldItemId && idsOf(last.view).size === idsOf(view).size) this.next.pop()
    this.next.push({ view, expected: this.expected, crate })
    this.takeNext()
  }

  private takeNext() {
    while (this.next[0] && this.show(this.next[0])) this.next.shift()
  }

  /** The board of a book in the library now. Its motion there can still wait. */
  wantedBoardOf(itemId: string): number | undefined {
    if (!this.view) return undefined
    const section = planShelving(this.view, this.room).sections.find(({ row }) => row.books.some(({ book }) => book.itemId === itemId))
    const placed = (section?.row ?? this.view.cart).books.find(({ book }) => book.itemId === itemId)
    return placed && (section?.start ?? 0) + placed.board
  }

  /** A change of the library waits for the motions before it. */
  get hasWaitingChange(): boolean {
    return this.next.length > 0
  }

  /**
   * The wheel gets an empty tray between two others (P-242). It turns back until the later trays are behind the front ones. Nobody sees there that they get
   * other places on the wheel, so the reader sees only an empty tray that comes up.
   *
   * @returns `false` while the wheel turns, or while another motion is in the way
   */
  private addTray(shown: Change, after: BookcaseView): boolean {
    const tray = newTrayIn(shown.view, after)
    if (tray === null) return true
    // A book from the drawer needs its own tray in front, so it lands before the wheel turns for this change.
    if (this.field.hasNewFor('cart')) return false
    return this.travels.cart.hide(tray, this.cart.rows) && this.show({ ...shown, view: withNewTray(shown.view, tray) }, true)
  }

  /**
   * The reader sees a thing that goes from a full tray to the next one, so both trays are in front. A change from outside can have such a thing while the reader
   * takes or puts something on a far tray. Then the wheel shows the place of the reader, and the thing gets its tray behind it.
   *
   * @param stops the places that the reader sees in this change
   */
  private canCross(before: BookcaseView, after: BookcaseView, stops: readonly Place[]): boolean {
    const board = crossedTrayIn(before, after)
    if (board === null) return true
    if (this.field.hasNewFor('cart')) return false
    if (stops.some((stop) => stop.area === 'cart' && Math.max(board - stop.board, stop.board - board + 1) >= this.cart.rows)) return true
    for (const each of [board - 1, board]) this.revealBoard({ area: 'cart', board: each })
    return !this.travels.cart.isMoving
  }

  /**
   * @param isNewTray the change is only an empty tray that nobody sees yet
   * @returns `false` when the state must wait
   */
  private show({ view, crate, expected }: Change, isNewTray = false): boolean {
    if (this.shown && !isNewTray && !this.addTray(this.shown, view)) return false
    const { room } = this
    const plan = planShelving(view, room)
    const porting = this.porter?.arrange(view, new Set(crate.map(({ book }) => book.itemId)))
    const boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
    const put = (place: Place) => {
      if (porting?.waiting.has(place.book.itemId)) return
      ;(boards[place.area][place.board] ??= []).push(place)
    }
    for (const { row, bay, start } of plan.sections) {
      const left = room.bays[bay]?.left ?? 0
      for (const placed of row.books) put({ ...unitOf(placed), placed, row: row.id, area: 'bookcase', board: start + placed.board, x: left + placed.offsetMm })
    }
    for (const placed of view.cart.books) put({ ...unitOf(placed), placed, row: view.cart.id, area: 'cart', board: placed.board, x: room.cart.boardLeft + placed.offsetMm })
    for (const area of AREAS) boards[area] = Array.from(boards[area], (places: Place[] | undefined) => places ?? [])
    const heldId = view.heldItemId ?? null
    this.standing.limitTravels(plan, planCart(view.cart.boards, room))
    this.field.expectBook(expected)
    // The user sees where the hand takes a book, and where one from the hand or from the crate lands.
    let kept = this.objects.crate.planFor(crate, (itemId) => this.field.lastPlaceOf(itemId))
    // The open book from the crate goes back between the books that it left.
    const { awayId } = this.pulled
    if (awayId !== null && this.field.crated(awayId) && this.field.hasOtherCrate(kept)) return false
    // The strip of the crate is in front of the reader or behind the books before one of them leaves.
    if (this.papers.hasPaperBehind) return false
    const placed = view.lastPlaced ?? null
    const turnedId = placed && placed.number !== this.placedNumber ? placed.itemId : null
    if (this.objects.oldLabels.isGiven) this.field.clearLift()
    const later = this.field.laterOf({ boards, heldId, turnedId, kept })
    if (later.size > 0) {
      const isLeaving = (itemId: string) => !later.has(itemId) && AREAS.some((area) => boards[area].some((places) => places.some(({ book }) => book.itemId === itemId)))
      const staying = this.field.keptWithout(isLeaving)
      kept = [...staying, ...kept.filter(({ place }) => !staying.some((each) => each.place.book.itemId === place.book.itemId))]
      for (const area of AREAS) boards[area] = boards[area].map((places) => places.filter(({ book }) => !later.has(book.itemId)))
    }
    const stops = this.field.stopsOf({ boards, heldId, turnedId, kept })
    for (const place of stops) this.revealBoard(place)
    if (this.shown && !isNewTray && !this.canCross(this.shown.view, view, stops)) return false
    this.field.easeHand()
    if (!this.field.canArrange({ boards, heldId, turnedId, kept, opensDoors: this.objects.doors.mustOpen(plan.ends, plan.rows) })) return false
    this.placedNumber = placed?.number ?? 0
    this.showEmptyShelves(false)
    this.showCart(view.hasCart)
    this.standing.plan = plan
    this.standing.cart = planCart(view.cart.boards, room)
    this.standing.buildBoards()
    this.objects.labels.arrange(this.plan.sections, view.shelves, this.density)
    this.objects.doors.arrange(this.plan.ends, this.plan.rows)
    this.objects.lever.print(this.density * this.nearTimes)
    this.driveOf('cart').print(this.density)
    this.field.arrange(
      {
        boards,
        racks: { bookcase: new ShelfRack(room.row, room.opening), cart: this.cartRack() },
        heldId,
        kept,
        dustedAt: this.objects.duster.passesAt,
        unseen: porting?.unseen ?? NONE,
      },
      this.density,
    )
    this.pulled.place()
    if (this.waitingId !== null) this.holdInFront(this.waitingId)
    // The pointer went on while its book was still in the row.
    this.onShift()
    this.shown = { view, crate, expected: null }
    this.travels.cart.showFirst()
    return later.size === 0
  }

  private cartRack(): Rack {
    const { room, standing: { way } } = this
    return new WheelRack(room.row, room.wheel, way, room.cart)
  }

  /** A long travel case can't show its front. The label of its shelf says why. */
  refuseTurn({ itemId, shelfId }: RefusedTurnView) {
    playSound('refusal')
    this.field.refuseTurn(itemId)
    this.objects.labels.say(shelfId, t('shelf.turn.too-deep'))
  }

  /** Holds the book of the keyboard in front of its place, or `null` when the pointer has it. */
  holdInFront(itemId: string | null) {
    this.waitingId = itemId
    if (itemId === null) return
    this.reveal(itemId)
    this.keepInFront()
  }

  private keepInFront() {
    const { waitingId } = this
    if (waitingId === null) return
    const place = this.field.placeOf(waitingId)
    if (place) {
      this.field.carry(place.x, this.field.floorOf(place) + tokens['size.headroom'])
      return
    }
    // A book from the crate waits there until the reader chooses a shelf.
    const crated = this.crate.find(({ book }) => book.itemId === waitingId)
    if (!crated) return
    const { x, y } = this.objects.crate.above(crated.book)
    this.field.carry(x, y)
  }

  private applyScroll(area: Area) {
    const { position: own, stop } = this.travels[area]
    const away = this.absence.value
    if (area === 'cart') this.turnAway(own)
    const position = area === 'cart' ? own - this.turned * this.room.row : own * (1 - Math.min(1, away)) - away * this.room.row * this.room.visibleRows
    this.standing.scroll(area, position)
    // The texts of the books are ready before the shelves come back.
    this.field.scroll(area, position, this.absence.target === 0 ? stop : null, this.travels[area].isUnderFinger)
    this.keepInFront()
    this.papers.place()
    this.placeFocusLine()
    this.changeShadows()
  }

  /**
   * When the things leave the room, the wheel turns back by the trays in front, and only empty trays come up behind the last ones that the reader saw.
   * The next things come with the same turns in the other direction.
   */
  private turnAway(own: number) {
    const turns = this.absence.value * this.cart.rows
    const before = this.turned
    this.turned = this.absence.isAtRest ? turns : nextTurn(before, turns)
    if (this.turned !== before && isWhole(this.turned)) this.motor.endFrame()
    this.standing.way.emptyBelow = turns > 0 ? Math.ceil(own / this.room.row) : -Infinity
  }

  /** Moves the boards and the camera until a book is in the view. */
  reveal(itemId: string) {
    const place = this.field.placeOf(itemId)
    if (!place) return
    const { left, right } = this.field.spaceOf(place)
    this.revealBoard(place)
    this.rig.reveal(left, right)
  }

  private revealBoard({ area, board }: Pick<Place, 'area' | 'board'>) {
    this.travels[area].reveal(board, area === 'cart' ? this.cart.rows : this.room.visibleRows)
  }

  /** This new book comes up with the lift, or `null` when it doesn't come. */
  expectBook(book: BookView | null) {
    this.expected = book
  }

  /** Moves the camera to an open drawer. */
  revealDrawer(drawer: number) {
    this.rig.goTo(this.objects.drawers.spaceOf(drawer).x)
  }

  /** In a narrow window, the reader sees the thing come up first, and then its place. */
  private showNew({ area, board }: Place) {
    this.travels[area].reveal(board, area === 'cart' ? this.cart.rows : this.room.visibleRows)
    const { left, right } = this.objects.lift.region
    this.rig.reveal(left, right)
  }

  /** The book nearest to another one on the visible boards at the end of the travel, or `null` when that one is visible. */
  nearestInView(itemId: string): string | null {
    const from = this.field.placeOf(itemId)
    if (!from) return null
    const first = this.travels[from.area].shelf
    const last = first + (from.area === 'cart' ? this.cart.rows : this.room.visibleRows) - 1
    if (from.board >= first && from.board <= last) return null
    const board = from.board < first ? first : last
    return this.field.nearestOn(from.area, first, last, board, from.x)
  }

  /** The visible part of a shelf, after its first board is in the view. */
  revealShelf(rowId: string) {
    const section = this.plan.sections.find(({ row }) => row.id === rowId)
    const bay = section && this.room.bays[section.bay]
    if (!bay) return null
    this.travels.bookcase.reveal(section.start, this.room.visibleRows)
    this.rig.reveal(bay.left, bay.right)
    const top = this.room.opening.top - section.start * this.room.row + this.travels.bookcase.target
    return { left: bay.left, right: bay.right, top, bottom: top - this.room.space }
  }

  /** The hand holds a book over the crate, and not over the furniture beside it. */
  isOverCrate(x: number, y: number): boolean {
    if (this.guest.isFriend) return false
    const front = this.pointAt(x, y, 0)
    if (front.x < this.room.bookcase.right || front.x > this.room.cart.left) return false
    return this.aim(x, y).intersectBox(this.objects.crate.reach, this.touchPoint) !== null
  }

  /** A point of the wall or of the floor without the bookcase, the cart, or the crate. `pick` finds the things with an action. */
  isFreeAt(x: number, y: number): boolean {
    const { bookcase, cart, floor } = this.room
    const front = this.pointAt(x, y, 0)
    const isIn = (point: { x: number; y: number }, { left, right }: { left: number; right: number }, top: number) => point.x >= left && point.x <= right && point.y >= floor && point.y <= top
    if (isIn(front, bookcase, bookcase.top) || isIn(this.pointAt(x, y, this.depthOf('cart')), cart, this.cart.top)) return false
    return this.guest.isFriend || this.aim(x, y).intersectBox(this.objects.crate.reach, this.touchPoint) === null
  }

  open(book: BookView) {
    if (this.pulled.awayId === book.itemId || this.canPullOut(book)) this.pullOut(book)
    else this.wanted = book
  }

  /** The book stands at its place, and its board is in the view and doesn't move. */
  private canPullOut({ itemId }: BookView): boolean {
    const place = this.field.placeOf(itemId)
    // A book in its row keeps its head out while it waits, so it doesn't start before the others are past it.
    if (this.next.length > 0 || this.isReturnWaiting || !this.objects.lift.run.isShut || !this.field.isPulledFree(itemId, false) || this.papers.hasCard || this.papers.hasPaperBehind || !this.objects.duster.isHome || this.objects.doors.isInWay || this.field.hasNewBook || (!this.field.isOnBoard(itemId) && !this.field.crated(itemId))) return false
    if (this.field.crated(itemId)) return this.revealCrate()
    if (!place) return true
    this.revealBoard(place)
    return !this.travels[place.area].isMoving
  }

  /** Brings the crate into the view. @returns `false` while the view is on its way */
  revealCrate(): boolean {
    const { min, max } = this.objects.crate.hotspot.box
    this.rig.reveal(min.x, max.x)
    return this.rig.isStill
  }

  private pullOut(book: BookView) {
    this.wanted = null
    this.wantedLabel = null
    // The spine has its text only under the object that is on the board.
    this.pulled.open(this.field.bookOf(book.itemId) ?? book, !this.guest.isFriend)
  }

  /** The reader puts the open book back. */
  close() {
    const { wanted } = this
    this.wanted = null
    this.wantedLabel = null
    if (wanted) this.pulled.onReturned(wanted.itemId)
    else this.pulled.close()
  }

  private aim(x: number, y: number) {
    this.pointer.set(x * 2 - 1, 1 - y * 2)
    this.raycaster.setFromCamera(this.pointer, this.rig.camera)
    return this.raycaster.ray
  }

  /** What the user can use now. React gives the items with each render. */
  setItems(items: readonly RoomItem[]) {
    this.items = items.flatMap((item) => (item.role === 'menu' || item.role === 'group' ? item.items : [item]))
  }

  itemOf(name: string): Item | undefined {
    return this.items.find((item) => item.name === name)
  }

  /** The item or the book at a point of the canvas, from 0 to 1. */
  pick(x: number, y: number): Target | null {
    if (this.isReturnWaiting) return null
    const ray = this.aim(x, y)
    let found: Item | null = null
    let order = -1
    const covers = (this.objects.trolley?.covers ?? []).filter((box) => ray.intersectsBox(box))
    for (const item of this.items) {
      // The ray finds a book itself.
      const hotspot = item.role === 'button' && item.bookId !== undefined ? null : item.hotspot()
      if (!hotspot || hotspot.order < order || covers.some((box) => hotspot.box.max.z < box.max.z) || !ray.intersectBox(hotspot.box, this.touchPoint)) continue
      found = item
      ;({ order } = hotspot)
    }
    if (found) return { kind: 'item', item: found }
    const hit = this.field.pick(ray)
    if (covers.length > 0 && !(hit && this.field.isOnDeck(hit.book.itemId))) return null
    // Each case of a long series is the same item.
    const place = hit && (this.field.placeOf(hit.book.ownerId) ?? hit)
    return place && { kind: 'book', place }
  }

  /** The point at the depth `z` under a point of the canvas. */
  pointAt(x: number, y: number, z: number): { x: number; y: number } {
    const { origin, direction } = this.aim(x, y)
    const distance = (z - origin.z) / direction.z
    return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance }
  }

  /** The depth of the front edge of the boards that the reader sees. */
  depthOf(area: Area): number {
    return this.field.racks[area].depth
  }

  /** The board at a point of the plane where the boards there stand, see `depthOf`. */
  locate(x: number, y: number): Hit | null {
    const { racks } = this.field
    const { row, plank } = this.room
    const boardAt = (at: number) => racks.cart.boardAt({ y: at - row / 2 + plank, z: racks.cart.depth }, this.travels.cart.position)
    return locate(this.room, this.plan, { ...this.cart, boardAt }, x, y, this.travels.bookcase.position)
  }

  hover(target: Target | null) {
    const item = target?.kind === 'item' ? target.item : null
    if (item?.name !== this.hovered?.name) {
      this.hovered?.hotspot()?.onHover?.(false)
      item?.hotspot()?.onHover?.(true)
      this.hovered = item
    }
    this.field.hover(target?.kind === 'book' ? target.place.book.itemId : null)
  }

  /** Brings the object with the focus into the view. Only a reader who moves with the keyboard sees the line of light around it. */
  focusItem(name: string | null) {
    this.focusedItem = name
    const item = name === null ? undefined : this.itemOf(name)
    this.field.focus((item?.role === 'button' && isMovingWithKeyboard() ? item.bookId : null) ?? null)
    if (name !== null) this.itemOf(name)?.onFocus?.()
    const box = item?.hotspot()?.box
    this.placeFocusLine()
    if (box) this.rig.reveal(box.min.x, box.max.x)
    this.motor.redraw()
  }

  /** The line stays around its object while the boards move. */
  private placeFocusLine() {
    const name = this.focusedItem
    const hotspot = this.isGapMarked ? this.gapSpot() : this.landing !== null ? this.labelSpot(this.landing) : name === null || !isMovingWithKeyboard() ? null : this.itemOf(name)?.hotspot()
    this.focusLine.visible = !!hotspot
    if (hotspot) {
      const { min, max } = hotspot.box
      const width = max.x - min.x + 2 * FOCUS_MARGIN
      const height = max.y - min.y + 2 * FOCUS_MARGIN
      this.focusLine.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, max.z + 2)
      this.focusLine.scale.set(width, height, 1)
      const size = this.materials.focus.uniforms['uSize']
      if (size) size.value = [width, height]
    }
  }

  /** For the tests: the place of the line around the object with the focus. */
  get focusMark() {
    const { visible, position, scale } = this.focusLine
    return visible ? { left: position.x - scale.x / 2, bottom: position.y - scale.y / 2, z: position.z, width: scale.x, height: scale.y } : null
  }

  /** A point of the room on the window, in CSS pixels, and the pixels for one millimeter there. */
  project(x: number, y: number, z: number): { x: number; y: number; scale: number } {
    const { innerWidth: width, innerHeight: height } = window
    const point = this.touchPoint.set(x, y, z).project(this.rig.camera)
    const left = ((point.x + 1) / 2) * width
    const top = ((1 - point.y) / 2) * height
    const next = this.touchPoint.set(x + 100, y, z).project(this.rig.camera)
    return { x: left, y: top, scale: (((next.x + 1) / 2) * width - left) / 100 }
  }

  /** The middle of the label of a shelf in the room. */
  labelPlace(shelfId: string): { x: number; y: number } | null {
    const top = this.room.opening.top + this.travels.bookcase.position
    const { opening } = this.room
    const place = this.objects.labels.placeOf(shelfId, opening.top - top, opening.bottom - top)
    return place && { x: place.x, y: place.y + top }
  }

  /** The label of a shelf goes to the reader. When the trolley is in front of it, the trolley rolls out first. */
  bringLabelNear(shelfId: string, bring: () => void) {
    this.wantedLabel = null
    this.bringWantedLabel({ shelfId, bring })
  }

  private bringWantedLabel(wanted: { shelfId: string; bring: () => void }) {
    const place = this.labelPlace(wanted.shelfId)
    const { width, height } = labelSize()
    const isFree = !place || !this.porter || this.porter.makeWay({ left: place.x - width / 2, right: place.x + width / 2, bottom: place.y - height / 2, top: place.y + height / 2 })
    this.wantedLabel = isFree ? null : wanted
    if (isFree) wanted.bring()
  }

  /** The place where the pointer finds a label, or `null` when the boards hide it. */
  labelSpot(shelfId: string): Hotspot | null {
    const place = this.labelPlace(shelfId)
    const { opening } = this.room
    if (!place || place.y > opening.top || place.y < opening.bottom) return null
    const { width, height } = labelSize()
    const { x, y } = place
    return {
      order: 3,
      box: new Box3(new Vector3(x - width / 2, y - height / 2 - 2, -2), new Vector3(x + width / 2, y + height / 2 + 2, 4)),
      onHover: (isHovered) => {
        this.objects.labels.hover(isHovered ? shelfId : null)
      },
    }
  }

  /** The line of light around the label of the shelf whose place a label from the hand would take. */
  markLanding(index: number | null) {
    const id = index === null ? null : (this.plan.sections[index]?.row.id ?? null)
    if (this.landing === id) return
    this.landing = id
    this.placeFocusLine()
    this.motor.redraw()
  }

  /** The empty place of the open book on its board, or `null` when the boards hide it. */
  private gapSpot(): Hotspot | null {
    const { awayId } = this.pulled
    const place = awayId === null ? undefined : this.field.placeOf(awayId)
    if (!place) return null
    const { area } = place
    const { left, right, bottom: floor, top: head } = this.field.spaceOf(place)
    const { top, bottom } = area === 'cart' ? this.cart : this.room.opening
    if (floor < bottom - 1 || head > top) return null
    const { z } = this.field.ledgeOf(place)
    return { order: 0, box: new Box3(new Vector3(left, floor, z - 2), new Vector3(right, head, z + 4)) }
  }

  /** The pointer is over the empty place of the open book. */
  isOverGap(x: number, y: number): boolean {
    const spot = this.gapSpot()
    return spot !== null && this.aim(x, y).intersectBox(spot.box.expandByScalar(FOCUS_MARGIN), this.touchPoint) !== null
  }

  get hasGapMark(): boolean {
    return this.isGapMarked && this.focusLine.visible
  }

  /** The line of light around the empty place of the open book. */
  markGap(isMarked: boolean) {
    if (this.isGapMarked === isMarked) return
    this.isGapMarked = isMarked
    this.placeFocusLine()
    this.motor.redraw()
  }

  dragLabel(shelfId: string, x: number, y: number) {
    this.objects.labels.drag(shelfId, x, Math.max(y, lowestInHand(this.room.floor)) - this.shelves.position.y)
  }

  /** The label of a shelf comes from the ring on the wall when the shelf is there. @param from its place in the room */
  bringLabel(shelfId: string, from: Vector3) {
    this.objects.oldLabels.leave(shelfId, from)
    this.objects.labels.comeFrom(shelfId, from)
  }

  /** The position of the shelf at a point of the bookcase front. The free space after the last shelf counts as the end. */
  shelfIndexAt(x: number, y: number): number | null {
    const { opening } = this.room
    if (x < opening.left || x > opening.right || y > opening.top || y < opening.bottom - this.room.plank) return null
    const hit = this.locate(x, Math.max(y + this.room.plank, opening.bottom + 1))
    const index = this.plan.sections.findIndex(({ row }) => row.id === hit?.rowId)
    return index < 0 ? this.plan.sections.length - 1 : index
  }

  /** The files for some letters came, maybe after the texts were drawn. So each picture with one of these letters is drawn again. */
  lettersChanged(hasNew: HasNewLetter) {
    this.field.lettersChanged(hasNew)
    this.covers.lettersChanged(hasNew)
    this.pulled.lettersChanged(hasNew)
    this.stamp.lettersChanged(hasNew)
    const { standing, ahead, density } = this
    const next = (ahead?.room?.bodies ?? []).filter((body) => ahead?.room?.isPrinted(body, density))
    const things: readonly Printed[] = [...standing.bodies, ...next, this.desk, ...this.extras.values()]
    // Without a density, the things have no print yet.
    if (this.density > 0) for (const thing of things) if (thing.print && hasNew(...(thing.texts ?? []))) this.oldPrints.add(thing)
    this.motor.start(this.renew)
  }

  /** One frame draws some titles, or the words of one thing. All of them together are more than a frame can send to the graphics card. */
  private readonly renew = (): boolean => {
    const { motor, covers, oldPrints } = this
    // A slow frame has several steps. Behind the shutter, the time of a frame doesn't matter.
    if (!motor.isHurried && this.renewedAt === motor.frame) return true
    this.renewedAt = motor.frame
    // The spines come first, see `ItemField.paint`.
    if (!motor.isHurried && this.atlas.hasUrgentWork) return true
    if (covers.hasOldTitles) covers.renewTitles()
    else {
      const [thing] = oldPrints
      if (!thing) return false
      oldPrints.delete(thing)
      const { spareLabel, lever } = this.objects
      thing.print?.(this.density * (thing === spareLabel || thing === lever ? this.nearTimes : 1))
      this.prints++
    }
    return covers.hasOldTitles || oldPrints.size > 0
  }

  dispose() {
    this.isDisposed = true
    this.ahead?.gate.close()
    this.linesAhead.stop()
    for (const each of [...this.extras.values(), this.rig, this.papers, this.stamp, this.rubber, this.standing, ...(this.ahead?.room ? [this.ahead.room] : []), this.desk, this.shared]) each.dispose()
    for (const { geometry } of [this.focusLine, this.veil]) geometry.dispose()
    this.picture.dispose()
    this.motor.dispose()
  }
}

/** The way home covers the right side of the window during a visit, in CSS pixels. So the last place of the camera is further to the right. */
const EDGE_PX = 21
const besideEdge = (framing: Framing): Framing => ({
  ...framing,
  stops: framing.stops.map((stop, index, { length }) => (index === length - 1 ? stop + EDGE_PX / framing.scale : stop)),
})

/** A reader who goes on in this time knows the way, so the camera is faster. */
const AGAIN_MS = 8000
const AGAIN_SHARE = 0.7
/** The motions of a room end in this time, or the reader stays. */
/** The bytes of the pictures with words that go to the graphics card in one frame before the way to another room. */
const WORDS_IN_A_FRAME = 3_500_000
const LONGEST_REST_MS = 4000
/** The way doesn't wait longer for the covers of the next room. */
const LONGEST_SEND_MS = 800

const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve) })

/** While the next state of the library waits, the motions before it play this much faster. */
const HURRY = 2
/** The speed of the motions changes softly, in this part of a second. */
const HURRY_SECONDS = 0.08
/** From this part of its way, an open thing is so near to its place in front of the reader that a turning wheel would touch it. */
const READ_FROM = 0.99
/** The duster on its hook takes this much space to each side. */
const HOOK_MM = 40
/** A book swings a little over its lane when it stops there. The duster is this much further in front. */
const SWING_MM = 8
/** A card so near to a book, in CSS pixels, leaves no space for its head. */
const NEAR_CARD = 12

/** A wall of shade in front of the furniture, and a part that lies on the floor in front of it. */
function createVeil(room: Room): BufferGeometry {
  const wide = 6000
  const wall = new PlaneGeometry(wide, 4000).translate(room.width / 2, room.floor + 0.8 + 2000, VEIL_Z)
  const ground = new PlaneGeometry(wide, 1400).rotateX(-Math.PI / 2).translate(room.width / 2, room.floor + 0.8, VEIL_Z + 700)
  const merged = joinGeometries([wall, ground])
  wall.dispose()
  ground.dispose()
  return merged
}
