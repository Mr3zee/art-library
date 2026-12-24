import type { BookcaseView, BookView } from 'art-library-client'
import { BackSide, Box3, DoubleSide, FrontSide, Group, Mesh, MeshDepthMaterial, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderTarget, type BufferGeometry, type Material, type MeshStandardMaterial, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { areFontsLoaded, tokens } from '../design/design.ts'
import { playSound } from '../sound/player.ts'
import { t } from '../texts/texts.ts'
import type { Area, DrawerSpace, Place } from './books/Actor.ts'
import type { PlacedInCrate } from './objects/crateLayout.ts'
import { BookField } from './books/BookField.ts'
import { AREAS } from './books/Boards.ts'
import { CoverShelf } from './books/CoverShelf.ts'
import { LinesAhead } from './books/LinesAhead.ts'
import { PulledBook } from './books/PulledBook.ts'
import { forgetLines } from './books/paintSpine.ts'
import { SpineAtlas } from './books/SpineAtlas.ts'
import { forgetWidths } from './books/spineLayout.ts'
import { CameraRig } from './CameraRig.ts'
import { planDesk, type DeskPlan, type DeskView } from './deskPlan.ts'
import type { Framing } from './framing.ts'
import { DRAW_ORDER } from './drawOrder.ts'
import { createMaterials } from './materials/materials.ts'
import { graphicsDone, PatientCompiler } from './materials/patience.ts'
import { NO_END } from './materials/solidMaterial.ts'
import { buildBoards, buildCart, buildCartBoards, buildCase, buildFootShades, buildRoom, planCart, type CartPlan } from './objects/furniture.ts'
import { AddressBook } from './objects/AddressBook.ts'
import { createBodies, type Bodies } from './objects/index.ts'
import type { Body, Hotspot, Item, RoomItem } from './objects/RoomObject.ts'
import { labelSize } from './objects/ShelfFittings.ts'
import { outlineOf } from './papers/cutOut.ts'
import { Papers } from './papers/Papers.ts'
import { RubberTool } from './papers/RubberTool.ts'
import { StampTool } from './papers/StampTool.ts'
import { GRAPHICS_MS, type Quality } from './quality.ts'
import type { Room } from './room.ts'
import { locate, planShelving, type Hit, type Shelving } from './sections.ts'
import { Motor, Spring } from './springs.ts'
import { Travel } from './Travel.ts'

export type Target = { kind: 'book'; place: Place } | { kind: 'item'; item: Item }

/** The room is dark already at night, so the air behind an open book needs less of the veil. */
const DIM_LESS_AT_NIGHT = 0.35

/** A 3D thing of a feature that isn't in the room from the start. */
export interface RoomExtra {
  readonly group: Group
  /** For the collision check: a `mover` moves, and a `thing` stays at its place. */
  readonly kind: 'mover' | 'thing'
  /** The camera moved. */
  place?: () => void
  /** Draws the texts again. @param density pixels for one millimeter */
  print?: (density: number) => void
  dispose: () => void
}

export interface FrameWatcher {
  /** The time of a frame of a motion. */
  onTime: (milliseconds: number) => void
  /** Called after the motions of each frame. */
  onFrame: (isMoving: boolean) => void
  /** A sharper picture follows when nothing moves. */
  isPending: () => boolean
  /** The room is ready, and the shutter still hides it. */
  onReady: () => void
  /** For a measurement: the quality stays at this level. */
  keepLevel: (level: number) => void
}

/** The fonts that the pictures of the texts can have. Only the page of an open book has italic letters. */
const countFonts = () => [...document.fonts].filter(({ status, style }) => status === 'loaded' && style === 'normal').length

export interface EngineListeners {
  onRead: (isReading: boolean) => void
  onReturned: (itemId: string) => void
  onLanded: (itemId: string) => void
  onShown: () => void
  /** The last new book left its drawer, or a book is back in it. */
  onDrawerFree: () => void
  /** The room waits for the shelves of the last reader, or not anymore. See `Engine.isSwitching`. */
  onSwitch: (isSwitching: boolean) => void
}

/** Where new books come from, and which books go back into a drawer. */
interface Source {
  list: DrawerSpace | null
  book: { book: BookView; drawer: DrawerSpace } | null
  back: { itemIds: readonly string[]; drawer: DrawerSpace } | null
}

/** A change of the library that waits for the motions before it. */
interface Change {
  view: BookcaseView
  source: Source
  /** The books in the crate, from the oldest to the newest one. */
  crate: readonly PlacedInCrate[]
}

const hasSameBooks = (before: readonly PlacedInCrate[], after: readonly PlacedInCrate[]) => before.length === after.length && before.every(({ book }, index) => book.itemId === after[index]?.book.itemId)

const idsOf = ({ cart, shelves }: BookcaseView) => new Set([cart, ...shelves].flatMap(({ books }) => books.map(({ book }) => book.itemId)))

/**
 * Pixels for one millimeter in the pictures of the texts, for one device pixel in a CSS pixel. The number doesn't depend
 * on the window: a larger window shows a little softer texts, and a smaller one uses the small versions of the pictures.
 */
const TEXT_DENSITY = 1.6
/** The boards of the bookcase are built in groups, so a new board doesn't build them all again each time. */
const BOARDS_STEP = 8
const FOCUS_MARGIN = 5
/** The side of a closed thing that casts its shadow is the one that the light doesn't reach. */
const SHADOW_SIDES = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide } as const
/** The first frames of a canvas can be incomplete, so the page shows it after these. */
const SHOWN_FRAMES = 3
/** The frames of one measurement. One frame alone would mostly measure the wait for the answer. */
const MEASURED_FRAMES = 3
/** A time up to this many times the limit is near it. */
const NEAR = 1.3

/**
 * The 3D scene. React creates it one time for the fixed room and gives it the library and the size of the window. The
 * motions don't go through React.
 */
export class Engine {
  readonly motor = new Motor()
  readonly renderer: WebGLRenderer
  readonly room: Room
  readonly materials
  readonly rig = new CameraRig(this.motor)
  readonly atlas: SpineAtlas
  readonly covers: CoverShelf
  readonly field: BookField
  readonly pulled: PulledBook
  /** The papers in front of the reader, and the stamp. */
  readonly papers: Papers
  readonly stamp: StampTool
  readonly rubber: RubberTool
  /** The 3D parts of the objects. See `objects/index.ts`. */
  readonly objects: Bodies
  readonly travels: Record<Area, Travel>
  readonly extras = new Map<string, RoomExtra>()
  /** The room is the one of a friend. The number is another one for each change of the library behind the door. */
  private guest = { isFriend: false, number: 0 }
  private ownParts: { floor: Mesh; plainFloor: Mesh; shades: Mesh } | null = null
  /** Where the reader was in the own room before the visit. */
  private home: { shelves: Record<Area, number>; x: number } | null = null
  private readonly root = new Group()
  readonly contents: Record<Area, Group> = { bookcase: new Group(), cart: new Group() }
  /** Empty boards above the first shelf. They are in the view while nobody is signed in. */
  private readonly spares: { mesh: Mesh; rows: number }[] = []
  private readonly cartParts: Mesh[] = []
  private isEmpty = false
  /** 0: the shelves of the reader are in the case. 1: they are above it, and the case has empty boards. */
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
  private readonly focusLine: Mesh
  private readonly veil: Mesh
  private readonly geometries = new Set<BufferGeometry>()
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()
  private readonly touchPoint = new Vector3()
  private boards: Mesh | null = null
  private boardRows = 0
  private cartBoards: Mesh | null = null
  private cartRows = 0
  cart: CartPlan
  plan: Shelving = { sections: [], ends: [], rows: 0 }
  private view: BookcaseView | null = null
  /** The next states of the library. They wait until the motions before them end. */
  private readonly next: Change[] = []
  /** The drawer of the new books and of the books that go back. A change of the library keeps it while it waits. */
  private readonly source: Source = { list: null, book: null, back: null }
  /** The motions play faster while a state of the library waits for them. */
  private pace = 1
  /** The reader wants this book. It waits until its board has its last state. */
  private wanted: BookView | null = null
  private items: readonly Item[] = []
  private hovered: Item | null = null
  private focusedItem: string | null = null
  private landing: string | null = null
  private isGapMarked = false
  private density = 0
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
  /** Where the shelves and the camera went for the last book of a list. Another place means that the user moved them. */
  private followed: { target: number; x: number } | null = null
  private watcher: FrameWatcher | null = null
  /** The number of fonts that were there for the last texts. */
  private fontCount = 0
  /** A slow font was not there when the objects got their texts. */
  private isPrintedEarly = false
  /** The collision check of a test. It runs the motions in small steps and looks at the room after each one. */
  inspect: ((seconds: number, step: (seconds: number) => void) => void) | null = null
  private wasMoving = false
  private readonly linesAhead = new LinesAhead([() => { this.stamp.prepare() }])
  private shadowEvery = 1
  /** The pixels for one CSS pixel. 0: the quality isn't known yet. */
  private ratio = 0
  private isInFrame = false
  private isCardAwake = false
  private hasOldShadows = false
  private readonly compiler: PatientCompiler
  /** The scene of the canvas, also while the room isn't in it yet. */
  private scene: Scene | null = null
  private preparation: Promise<void> | null = null
  /** The canvas shows nothing until all shaders and textures are there. */
  private isPreparing = false
  private isDisposed = false
  /** The graphics card did all the work of the first frames, and the next one isn't late. */
  private isCalm = false
  /** The number of the frames since the start. */
  frames = 0
  /** The number of the geometries and pictures that the engine made, for the tests. */
  builds = 0

  /** @param isSlow the computer has no graphics card, so the objects can be simpler */
  constructor(renderer: WebGLRenderer, room: Room, isSlow: boolean) {
    this.renderer = renderer
    this.room = room
    this.compiler = new PatientCompiler(renderer)
    const materials = createMaterials(renderer, tokens, isSlow, this.compiler)
    this.materials = materials
    this.atlas = new SpineAtlas(renderer)
    this.covers = new CoverShelf(renderer)
    this.field = new BookField(materials, this.atlas, this.covers, this.motor, room.row, { bookcase: room.bays, cart: [{ left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth }] })
    this.pulled = new PulledBook(materials, this.atlas, this.covers, this.field, this.rig, this.motor)
    this.papers = new Papers({ motor: this.motor, materials, pointAt: (x, y, z) => this.pointAt(x, y, z), onChange: () => {
      this.changeShadows()
      this.field.tipOutAgain()
    } })
    this.stamp = new StampTool(this.papers.stage)
    this.rubber = new RubberTool(this.papers.stage)
    this.papers.group.add(this.stamp.group, this.rubber.group)
    this.cart = planCart(1, room, tokens)
    const loadPictures = this.covers.onReady
    this.covers.onReady = () => {
      loadPictures()
      this.pulled.coversChanged()
    }
    const changed = this.changeShadows
    this.field.onChange = () => {
      changed()
      this.papers.uncover(this.field.carried.map((corners) => ({
        outline: outlineOf(corners.map(({ x, y, z }) => this.project(x, y, z))),
        z: Math.min(...corners.map(({ z }) => z)),
      })))
    }
    this.pulled.onChange = changed
    this.rig.onMove = () => {
      this.placeDesk()
      this.pulled.place()
      this.objects.addressBook.place()
      this.papers.place()
      this.stamp.place()
      this.rubber.place()
      for (const extra of this.extras.values()) extra.place?.()
      this.motor.redraw()
      this.onShift()
    }
    this.rig.onStill = () => {
      this.onStill()
    }
    const travel = (area: Area) =>
      new Travel(this.motor, tokens['motion.shelf'].duration, () => {
        this.applyScroll(area)
        this.objects[area === 'cart' ? 'cartLever' : 'lever'].follow()
        this.onShift()
      })
    this.travels = { bookcase: travel('bookcase'), cart: travel('cart') }
    for (const each of Object.values(this.travels)) {
      each.onPass = () => {
        playSound('ratchet')
      }
      each.onStop = () => {
        playSound('stop')
        this.onStill()
      }
      // Without the motion, the new shelves appear in a short cross-fade.
      each.onJump = () => {
        this.renderer.domElement.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: tokens['motion.fade'] })
      }
    }
    this.objects = createBodies({ materials, room, cart: this.cart, motor: this.motor, travels: this.travels })
    const { duster, doors, labels } = this.objects
    duster.onTags = () => {
      this.placeFocusLine()
    }
    duster.frontOf = () => this.field.front
    this.field.trap = this.objects.crate.trap
    this.field.crateTop = this.objects.crate.rim
    this.field.onTrap = () => {
      this.objects.crate.showTrap()
    }
    this.objects.crate.isGapAtRest = () => this.field.isGapOpen
    this.objects.crate.canTurn = () => !this.field.isInUse(this.objects.crate.tagRegion, false)
    const hook = room.duster
    duster.isHookFree = () => !this.field.isInUse({ left: hook.x - HOOK_MM, right: hook.x + HOOK_MM, bottom: hook.y - tokens['size.duster'] - HOOK_MM, top: hook.y + HOOK_MM })
    duster.isBusy = () => this.field.isBehindDuster
    this.field.isDusterAway = (depth) => duster.isAway(depth)
    doors.canTurn = (isOpening) => !labels.isInWay && this.field.isFrontFree(isOpening) && this.papers.makeWay()
    labels.canMove = () => !doors.isInWay && !this.field.isRowCrossed && this.pulled.awayId === null && this.papers.makeWay()
    this.field.isWayFree = (depth, isGroup) => !doors.isInWay && (depth === 0 || duster.makeWay(depth + SWING_MM, isGroup))
    this.field.areDoorsStill = () => !doors.isTurning
    labels.onLeave = (shelfId, place) => {
      this.objects.oldLabels.moveLeaving(shelfId, place)
    }
    this.field.areLabelsStill = () => !labels.isCrossing
    this.field.isLabelBefore = () => labels.isBeforeBooks
    this.field.isStill = (area) => !this.travels[area].isMoving && (this.absence.isAtRest || this.isLeaving)
    for (const area of AREAS) this.travels[area].isHeld = () => this.field.isAwaited(area)
    this.objects.desk.project = (x, y, z) => this.project(x, y, z)
    const { addressBook, deskBell } = this.objects
    addressBook.view = () => this.rig.view
    addressBook.project = (x, y, z) => this.project(x, y, z)
    // The way of the book goes through the lanes of the other books and through the place of the cards.
    addressBook.canLeave = () => this.next.length === 0 && this.field.isFrontEmpty && !this.papers.hasCard && duster.isAtHook && !doors.isInWay && !labels.isInWay && this.pulled.awayId === null
    deskBell.neighbor = {
      text: () => ({ ...AddressBook.label, text: t('friends.book.cover'), size: 17, font: 'font.print', lines: 2 }),
      onPrint: (rect) => {
        addressBook.setLabel(rect)
      },
    }
    for (const [name, body] of Object.entries(this.objects) as [string, Body][]) {
      body.group.name = name
      body.onMove = changed
      ;(body.area ? this.contents[body.area] : this.root).add(body.group)
    }

    for (const area of AREAS) {
      const { uRow } = materials.shelves[area]
      uRow.value = [room.row, room.plank]
    }
    const { opening } = room
    materials.shelves.bookcase.uRange.value = [opening.bottom, opening.top]
    // The board above the first visible one would show its cut.
    materials.shelves.cart.uRange.value = [this.cart.bottom - 1, this.cart.top - 0.6]
    this.field.onGiven = (weight) => {
      this.objects.crate.land(weight)
    }
    this.field.onEmerge = (place, isMany) => this.showNew(place, isMany)
    this.field.isBehindCard = ({ pose, place: { book } }) => {
      const low = this.project(pose.x, pose.y, 0)
      const high = this.project(pose.x + book.thicknessMm, pose.y + book.heightMm, 0)
      return this.papers.all.some((paper) => paper.isStanding && paper.covered.some(({ left, top, width, height }) => left < high.x + NEAR_CARD && left + width > low.x - NEAR_CARD && top < low.y + NEAR_CARD && top + height > high.y - NEAR_CARD))
    }
    this.field.isCardAway = () => this.papers.makeWay()
    this.field.isCardWaiting = () => this.papers.isWaiting
    this.papers.isFrontFree = () => this.field.isFrontEmpty && duster.isAtHook && !doors.isTurning && !labels.isInWay && this.pulled.awayId === null
    this.papers.isFrontWanted = () => this.next.length > 0 || this.field.hasQueue || doors.isInWay || labels.isWaiting
    duster.hasCard = () => this.papers.hasCard
    this.field.isOut = ({ x }) => this.objects.drawers.isOut(x)
    this.field.onHidden = (place) => {
      const { area } = place
      const travel = this.travels[area]
      const back = this.detours.get(area)?.back ?? travel.shelf
      this.revealBoard(place)
      this.detours.set(area, { back, at: travel.shelf })
      return false
    }
    this.field.isHeld = (area) => this.travels[area].isWaiting
    this.field.isPaused = () => this.next.length > 0 || this.wanted !== null || !(this.absence.isAtRest || this.isLeaving)
    this.buildFurniture()
    this.focusLine = this.add(new PlaneGeometry(1, 1), materials.focus, false)
    this.focusLine.visible = false
    this.focusLine.renderOrder = 5
    this.veil = this.add(createVeil(room), materials.veil, false)
    this.veil.visible = false
    this.root.add(this.contents.bookcase, this.contents.cart, this.field.group, this.pulled.group, this.papers.group)
    for (const area of AREAS) this.applyScroll(area)
  }

  private get bodies(): Body[] {
    return Object.values(this.objects)
  }

  private add(geometry: BufferGeometry, material: Material, isCaster = true, parent: Group = this.root): Mesh {
    this.geometries.add(geometry)
    this.builds++
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = isCaster
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  private buildFurniture() {
    const { materials, room } = this
    const place = buildRoom(room)
    const [wall, wainscot, floor, rail] = [this.add(place.wall, materials.wall, false), this.add(place.wainscot, materials.wainscot, false), this.add(place.floor, materials.floor, false), this.add(place.rail, materials.wood, false)]
    wall.name = 'wall'
    floor.name = 'floor'
    // A friend's room has no crate, so its floor has no trapdoor.
    const plainFloor = this.add(place.plainFloor, materials.floor, false)
    plainFloor.name = 'floor'
    plainFloor.visible = false
    // Most of the wall is behind the furniture. After it, the graphics card computes only the visible part.
    for (const each of [wall, wainscot, floor, plainFloor, rail]) each.renderOrder = DRAW_ORDER.wall
    this.add(buildCase(room, tokens).wood, materials.wood).name = 'bookcase'
    const cart = buildCart(room, this.cart, tokens)
    this.cartParts.push(this.add(cart.wood, materials.wood), this.add(cart.brass, materials.brass), this.add(cart.rubber, materials.rubber))
    for (const part of this.cartParts) part.name = 'cart'
    this.addSpares('bookcase', buildBoards(room, room.visibleRows, tokens).wood, room.visibleRows)
    this.addSpares('cart', buildCartBoards(room, this.cart.rows, tokens).wood, this.cart.rows)
    const shades = buildFootShades(room, tokens)
    for (const [geometry, material] of [[shades.flat, materials.shade], [shades.round, materials.footShade]] as const) {
      this.add(geometry, material, false).receiveShadow = false
    }
    const ownShades = this.add(shades.own, materials.footShade, false)
    ownShades.receiveShadow = false
    this.ownParts = { floor, plainFloor, shades: ownShades }
  }

  /** @param boards the geometry of the boards from the top of the first shelf down */
  private addSpares(area: Area, boards: BufferGeometry, rows: number) {
    const spare = this.add(boards, this.materials.shelfWood[area], true, this.contents[area])
    spare.customDepthMaterial = this.materials.shelfShadow[area]
    // The board between the spare ones and the first shelf is there two times. The one of the shelf is in front.
    spare.position.set(0, rows * this.room.row - 0.3, -0.4)
    spare.visible = false
    this.spares.push({ mesh: spare, rows })
  }

  /** The boards depend only on their number. */
  private buildBoards() {
    const rows = Math.ceil(this.plan.rows / BOARDS_STEP) * BOARDS_STEP
    if (rows > this.boardRows) {
      this.replace(this.boards)
      this.boardRows = rows
      this.boards = this.add(buildBoards(this.room, rows, tokens).wood, this.materials.shelfWood.bookcase, true, this.contents.bookcase)
      this.boards.name = 'bookcase boards'
      this.boards.customDepthMaterial = this.materials.shelfShadow.bookcase
    }
    if (this.cart.boards > this.cartRows) {
      this.replace(this.cartBoards)
      this.cartRows = this.cart.boards
      this.cartBoards = this.add(buildCartBoards(this.room, this.cartRows, tokens).wood, this.materials.shelfWood.cart, true, this.contents.cart)
      this.cartBoards.name = 'cart boards'
      this.cartBoards.customDepthMaterial = this.materials.shelfShadow.cart
    }
  }

  private replace(mesh: Mesh | null) {
    if (!mesh) return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    this.geometries.delete(mesh.geometry)
  }

  readonly changeShadows = () => {
    this.objects.lamp.changeShadows()
    this.renderer.shadowMap.needsUpdate = true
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
    const target = this.compile()
    await this.compiler.finish((share) => { this.onPrepared(share) })
    target.dispose()
    if (this.isDisposed) return
    performance.mark('room shaders')
    this.materials.finish()
    await graphicsDone(this.renderer)
    performance.mark('room textures')
  }

  /**
   * Names the shaders of the room, also the ones of the objects that come later. Otherwise a compile would stop the first motion of an object.
   *
   * @returns a small picture that the shaders of the shadows need until they are ready
   */
  private compile(): WebGLRenderTarget {
    const { compiler, materials, root } = this
    const { camera } = this.rig
    // The shaders depend on the lights. The scene of the canvas gets the room only when it is ready.
    const scene = new Scene()
    scene.add(root)
    this.objects.lamp.attach(scene)
    // The picture of a shadow has other colors than the screen.
    const target = new WebGLRenderTarget(1, 1)
    const plain = new MeshDepthMaterial()
    root.traverse((object) => {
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
    })
    const { endpaper, pastedown, card, privateNote, tag, note, refusal, sign, counter, focus, shade, veil, slip, nearSlip, indexCard, lowCard, lowSlip, crate, twine, padFelt, padTin, roll, deskCard, deskPlate, deskLabel, deskFelt, deskBrass } = materials
    for (const material of [endpaper, pastedown, card, privateNote, tag, note, refusal, sign, counter, focus, shade, veil, slip, nearSlip, indexCard, lowCard, lowSlip, crate, twine, padFelt, padTin, roll, deskCard, deskPlate, deskLabel, deskFelt, deskBrass]) {
      compiler.add(this.focusLine, camera, { material, scene })
    }
    return target
  }

  tick(seconds: number) {
    if (!this.isPreparing) this.frames++
    if (this.frames === SHOWN_FRAMES && !this.isCalm) this.showWhenCalm()
    if (this.wasMoving && !this.motor.isHurried) this.reportFrameTime(seconds * 1000)
    // The time since the last frame is long after a rest.
    const time = this.wasMoving ? seconds : 1 / 60
    const frameMs = this.wasMoving ? seconds * 1000 : 0
    if (this.inspect) this.inspect(time, (part) => { this.move(part, frameMs) })
    else this.move(time, frameMs)
    this.wasMoving = this.motor.isMoving
    if (this.wasMoving) this.linesAhead.stop()
    else this.linesAhead.start(this.field.ahead)
    this.thinShadows()
    this.isInFrame = true
    this.watcher?.onFrame(this.wasMoving)
    this.isInFrame = false
    const dim = Math.max(this.pulled.progress, this.objects.addressBook.progress) ** 2 * tokens['light.reading-dim'] * 0.8 * (1 - DIM_LESS_AT_NIGHT * this.objects.lamp.night)
    this.materials.veil.opacity = dim
    this.veil.visible = dim > 0.002
    this.pulled.showText(this.renderer.getPixelRatio())
  }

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
    if (this.next.length > 0) this.takeNext()
    if (this.wanted && this.canPullOut(this.wanted)) this.pullOut(this.wanted)
  }

  /**
   * Changes the quality of the picture. In a frame, it comes before the drawing.
   *
   * @param ratio the pixels for one CSS pixel
   */
  setQuality({ shadowSize, shadowEvery, lightEvery = 1 }: Quality, ratio: number) {
    const { lamp } = this.objects
    this.ratio = ratio
    this.shadowEvery = shadowEvery
    lamp.setLightEvery(lightEvery)
    lamp.setShadowSize(shadowSize)
    // Outside of a frame, the canvas would be empty until the next one.
    if (this.applyRatio() && !this.isInFrame) this.renderNow()
  }

  /** React Three Fiber sets the pixels of the screen after a change of the window. */
  private applyRatio(): boolean {
    if (this.renderer.getPixelRatio() === this.ratio) return false
    this.renderer.setPixelRatio(this.ratio)
    return true
  }

  /** The room is ready, but nobody sees it. The quality for this computer is chosen now. */
  prepareToShow() {
    performance.mark('room still')
    this.watcher?.onReady()
    performance.mark('room measured')
  }

  /** Leaves out what a slow graphics card can't draw in time. The user must not see the change. */
  simplify() {
    this.objects.duster.simplify()
  }

  /**
   * Measures how long the computer needs for one frame of a motion with all shadows. The user must not see the canvas.
   *
   * @param ratio the pixels for one CSS pixel
   * @returns milliseconds
   */
  measureFrame(ratio: number): number {
    const { renderer, ratio: before } = this
    this.ratio = ratio
    const context = renderer.getContext()
    const pixel = new Uint8Array(4)
    const draw = (count: number) => {
      const start = performance.now()
      for (let frame = 0; frame < count; frame++) {
        this.objects.lamp.changeShadows()
        renderer.shadowMap.needsUpdate = true
        this.renderNow()
      }
      // The answer comes only after the graphics card has drawn all of it.
      context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel)
      return (performance.now() - start) / count
    }
    // A graphics card that rests is slow at first. Another program can also make one measurement slow, and only near the limit does it matter.
    if (!this.isCardAwake) draw(MEASURED_FRAMES)
    this.isCardAwake = true
    let time = draw(MEASURED_FRAMES)
    if (time > GRAPHICS_MS && time < GRAPHICS_MS * NEAR) time = Math.min(time, draw(MEASURED_FRAMES))
    this.ratio = before
    if (ratio !== before) this.renderNow()
    return time
  }

  /** A slow computer draws the shadows of a motion in some of the frames only. The last frame has them. */
  private thinShadows() {
    const { shadowMap } = this.renderer
    if (this.wasMoving && this.frames % this.shadowEvery > 0) {
      this.hasOldShadows ||= shadowMap.needsUpdate
      shadowMap.needsUpdate = false
    } else if (this.hasOldShadows) {
      this.hasOldShadows = false
      shadowMap.needsUpdate = true
    }
  }

  /** Nothing moves, and the picture has its last quality. */
  get isSettled(): boolean {
    return !this.motor.isMoving && !this.hasWaitingChange && !this.field.isWithoutTexts && !this.watcher?.isPending()
  }

  /** @param onPrepared gets the part of the shaders that are ready, from 0 to 1 */
  watchPreparation(onPrepared: (share: number) => void) {
    this.onPrepared = onPrepared
  }

  /** Sets the listeners for the ends of the motions. */
  listen({ onRead, onReturned, onLanded, onShown, onDrawerFree, onSwitch }: EngineListeners) {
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
    this.field.onDrawerFree = () => {
      // A change that waits can still need the drawer.
      if (!this.hasBooksInDrawer && !this.source.book && !this.source.back) onDrawerFree()
    }
  }

  /** Calls the listener for each new stop of the shelves. */
  listenToShelves(listener: () => void) {
    for (const travel of Object.values(this.travels)) travel.onGoal = listener
  }

  watchFrames(watcher: FrameWatcher | null) {
    this.watcher = watcher
  }

  keepLevel(level: number) {
    this.watcher?.keepLevel(level)
  }

  reportFrameTime(milliseconds: number) {
    this.watcher?.onTime(milliseconds)
  }

  /** The window has a new size. Only the camera changes. */
  frame(framing: Framing) {
    this.framing = framing
    this.deskPlan = planDesk(framing, tokens)
    this.objects.desk.setPlan(this.deskPlan)
    this.rig.frame(this.guest.isFriend ? besideEdge(framing) : framing)
    this.look(this.deskView, true)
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
    this.rig.look({ isDesk: view !== 'library', rise, lift, shift: isDrawer ? shift : 0, back: isDrawer ? back : 0 }, isInstant)
  }

  /** The desk belongs to the place of the reader, so it is always at the same distance from the camera. */
  private placeDesk() {
    if (!this.deskPlan) return
    const { x, y, distance } = this.rig.view
    const { desk } = this.objects
    desk.place(x, y - this.deskPlan.above.library + this.rig.deskLift, distance - this.deskPlan.distance - this.rig.leanedBack)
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
      if (this.view?.heldItemId) this.arrange(Object.create(this.view, { heldItemId: { value: null } }) as BookcaseView)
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
    for (const { mesh } of this.spares) mesh.visible = this.absence.value > 0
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
    this.view = null
    this.next.length = 0
    this.detours.clear()
    this.plan = { sections: [], ends: [], rows: 0 }
    this.field.forget()
    for (const travel of Object.values(this.travels)) travel.jumpTo(0)
  }

  /** The case has its back and empty boards until the library comes. They are at the places of the first boards. */
  showEmptyShelves(isEmpty: boolean) {
    if (this.isEmpty === isEmpty) return
    this.isEmpty = isEmpty
    for (const { mesh, rows } of this.spares) {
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

  /** A reader is here, but the shelves of the last one are still in the case. Nobody can use the room then. */
  get isSwitching(): boolean {
    return this.isReturnWaiting
  }

  /** For the tests. */
  get isAway(): boolean {
    return this.absence.value > 0
  }

  /** Draws a frame now. A canvas with a new size is empty until then. */
  renderNow() {
    if (this.isPreparing || !(this.root.parent instanceof Scene)) return
    if (this.ratio > 0) this.applyRatio()
    this.pulled.showText(this.renderer.getPixelRatio())
    this.renderer.render(this.root.parent, this.rig.camera)
  }

  /** Draws the texts for the pixel density of the screen. */
  setPixelRatio(ratio: number) {
    const density = TEXT_DENSITY * ratio
    if (density === this.density) return
    this.density = density
    this.fontCount ||= countFonts()
    this.print()
    if (this.view) this.arrange(this.view)
  }

  /** Draws the texts of the objects. */
  private print() {
    this.isPrintedEarly = !areFontsLoaded()
    for (const body of this.bodies) {
      body.print?.(this.density)
      this.builds++
    }
    for (const extra of this.extras.values()) extra.print?.(this.density)
  }

  /** Puts a thing into the room. Returns the function that takes it out. */
  addExtra(name: string, extra: RoomExtra): () => void {
    this.extras.set(name, extra)
    this.root.add(extra.group)
    if (this.density > 0) extra.print?.(this.density)
    extra.place?.()
    this.motor.redraw()
    return () => {
      this.extras.delete(name)
      extra.group.removeFromParent()
      extra.dispose()
      this.changeShadows()
    }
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
    this.view = null
    this.plan = { sections: [], ends: [], rows: 0 }
    // A change of the last library that still waits belongs to nobody now.
    this.next.length = 0
    this.wanted = null
    this.detours.clear()
    this.followed = null
    this.waitingId = null
    this.focusedItem = null
    this.field.changeLibrary(isGrowing)
    this.objects.doors.forget()
    this.objects.labels.forget()
    for (const travel of Object.values(travels)) travel.jumpTo(0)
    this.materials.paintWalls(isFriend)
    this.setPrivateThings(!isFriend)
    if (this.framing) this.frame(this.framing)
    if (isFriend) this.rig.goTo(0)
    this.changeShadows()
  }

  /** The things that only the own room has. */
  private setPrivateThings(isThere: boolean) {
    this.objects.drawers.setBlank(!isThere)
    if (this.ownParts) {
      const { floor, plainFloor, shades } = this.ownParts
      floor.visible = shades.visible = isThere
      plainFloor.visible = !isThere
    }
    for (const { group } of PRIVATE_THINGS.map((name) => this.objects[name])) {
      if (isThere) this.root.add(group)
      else group.removeFromParent()
    }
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
    if (this.contents.cart.visible === isThere) return
    for (const part of [this.contents.cart, this.objects.cartLever.group, this.objects.sign.group, ...this.cartParts]) part.visible = isThere
    this.changeShadows()
  }

  /** Shows a new state of the library. It waits when a motion that is on its way is in the way of a new one. */
  arrange(view: BookcaseView, crate: readonly PlacedInCrate[] = this.crate) {
    this.crate = crate
    if (this.isGoing) {
      this.newLibrary = view
      return
    }
    this.newLibrary = null
    if (this.absence.target > 0) this.forgetReader()
    this.view = view
    if (this.density === 0) return
    const last = this.next.at(-1)
    // Only the last place of a book in the hand counts. Each other action has its own motion.
    const isSameHand = last !== undefined && last.view.heldItemId === view.heldItemId
    const source = { ...this.source }
    const { back } = source
    // The books of a list that can't start yet come together.
    if (isSameHand && hasSameBooks(last.crate, crate) && ((view.heldItemId && idsOf(last.view).size === idsOf(view).size) || (last.source.list && source.list && !last.source.back))) this.next.pop()
    this.next.push({ view, source, crate })
    const ids = idsOf(view)
    if (back?.itemIds.every((itemId) => !ids.has(itemId))) this.source.back = null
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

  /** New books are in the drawer, or a change that waits brings some. */
  get hasBooksInDrawer(): boolean {
    return this.field.hasBooksInDrawer || this.next.some(({ view, source }) => source.back !== null || ((source.list ?? source.book) !== null && [...idsOf(view)].some((itemId) => !this.field.placeOf(itemId))))
  }

  /** @returns `false` when the state must wait */
  private show({ view, crate, source: { list, book, back } }: Change): boolean {
    const { room } = this
    const plan = planShelving(view, room)
    const boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
    const put = (place: Place) => {
      ;(boards[place.area][place.board] ??= []).push(place)
    }
    for (const { row, bay, start } of plan.sections) {
      const left = room.bays[bay]?.left ?? 0
      for (const placed of row.books) put({ book: placed.book, placed, row: row.id, area: 'bookcase', board: start + placed.board, x: left + placed.offsetMm })
    }
    for (const placed of view.cart.books) put({ book: placed.book, placed, row: view.cart.id, area: 'cart', board: placed.board, x: room.cart.boardLeft + placed.offsetMm })
    for (const area of AREAS) boards[area] = Array.from(boards[area], (places: Place[] | undefined) => places ?? [])
    const heldId = view.heldItemId ?? null
    const ids = idsOf(view)
    const isBack = back?.itemIds.every((itemId) => !ids.has(itemId)) === true
    // The boards stay until the books that go back into the drawer are out of their rows.
    if (!isBack && !this.field.isReturning) this.limitTravels(plan, planCart(view.cart.boards, room, tokens))
    this.field.expectBook(book)
    this.field.expectList(list)
    // The user sees where the hand takes a book, and where one from the hand or from the crate lands.
    const kept = this.objects.crate.planFor(crate, (itemId) => this.field.lastPlaceOf(itemId))
    // The open book from the crate goes back between the books that it left.
    const { awayId } = this.pulled
    if (awayId !== null && this.field.crated(awayId) && this.field.hasOtherCrate(kept)) return false
    for (const place of this.field.stopsOf({ boards, heldId, kept })) this.revealBoard(place)
    this.field.easeHand()
    if (!this.field.canArrange({ boards, heldId, kept, opensDoors: this.objects.doors.mustOpen(plan.ends, plan.rows) })) return false
    if (isBack) this.field.sendBack(back.itemIds, back.drawer)
    this.showEmptyShelves(false)
    this.showCart(view.hasCart)
    this.plan = plan
    this.cart = planCart(view.cart.boards, room, tokens)
    this.buildBoards()
    this.objects.labels.arrange(this.plan.sections, view.shelves, this.density)
    this.objects.doors.arrange(this.plan.ends, this.plan.rows)
    for (const lever of [this.objects.lever, this.objects.cartLever]) lever.print(this.density)
    this.field.arrange(
      {
        boards,
        openings: { bookcase: { top: room.opening.top, bottom: room.opening.bottom }, cart: { top: this.cart.top, bottom: this.cart.bottom } },
        heldId,
        kept,
        dustedAt: this.objects.duster.passesAt,
      },
      this.density,
    )
    this.pulled.place()
    if (this.waitingId !== null) this.holdInFront(this.waitingId)
    // The pointer went on while its book was still in the row.
    this.onShift()
    return true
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
    const position = own * (1 - Math.min(1, away)) - away * this.room.row * (area === 'cart' ? this.cart.rows : this.room.visibleRows)
    this.contents[area].position.y = (area === 'cart' ? this.cart.top : this.room.opening.top) + position
    // The texts of the books are ready before the shelves come back.
    this.field.scroll(area, position, this.absence.target === 0 ? stop : null)
    this.keepInFront()
    this.papers.place()
    this.placeFocusLine()
    this.changeShadows()
  }

  /** Moves the boards and the camera until a book is in the view. */
  reveal(itemId: string) {
    const place = this.field.placeOf(itemId)
    if (!place) return
    const { x, book } = place
    this.revealBoard(place)
    this.rig.reveal(x, x + book.thicknessMm)
  }

  private revealBoard({ area, board }: Pick<Place, 'area' | 'board'>) {
    this.travels[area].reveal(board, area === 'cart' ? this.cart.rows : this.room.visibleRows)
  }

  /** The books of a list come out of this drawer, or `null` when none come. The view follows them until the user moves it. */
  expectList(drawer: number | null) {
    // The last books leave the drawer after the end of the list. The user can still be at other shelves then.
    if (drawer !== null) this.followed = null
    this.source.list = drawer === null ? null : this.objects.drawers.spaceOf(drawer)
  }

  /** This new book comes out of a drawer, or `null` when it doesn't come. */
  expectBook(book: BookView | null, drawer: number) {
    this.source.book = book && { book, drawer: this.objects.drawers.spaceOf(drawer) }
  }

  /** The next change of the library takes the books away. Returns `true` when the reader sees how they go into the drawer. */
  sendBack(itemIds: readonly string[], drawer: number): boolean {
    this.field.onOut = () => {
      this.limitTravels()
      this.revealDrawer(drawer)
    }
    this.source.back = { itemIds, drawer: this.objects.drawers.spaceOf(drawer) }
    return this.field.isNear(itemIds)
  }

  /** Moves the camera to an open drawer. */
  revealDrawer(drawer: number) {
    this.rig.goTo(this.objects.drawers.spaceOf(drawer).x)
  }

  private showNew({ area, board, x, book }: Place, isMany: boolean): boolean {
    const travel = this.travels[area]
    const rows = area === 'cart' ? this.cart.rows : this.room.visibleRows
    const { followed } = this
    const detour = this.detours.get(area)
    const shelf = detour?.back ?? travel.shelf
    // The user moved the shelves or the camera away from the last book of the list.
    if (isMany && followed && (followed.target !== shelf * this.room.row || followed.x !== this.rig.targetX)) {
      return board >= shelf && board < shelf + rows
    }
    if (isMany && detour) {
      // The shelves show the place of an earlier book of the list first, and then this one.
      detour.back = Math.max(board - rows + 1, Math.min(board, shelf))
      this.rig.reveal(x, x + book.thicknessMm)
      this.followed = { target: detour.back * this.room.row, x: this.rig.targetX }
      return true
    }
    travel.reveal(board, rows)
    this.rig.reveal(x, x + book.thicknessMm)
    this.followed = { target: travel.target, x: this.rig.targetX }
    return true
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

  private limitTravels(plan = this.plan, cart = this.cart) {
    const { room } = this
    this.travels.bookcase.setLimit(room.row, plan.rows - room.visibleRows)
    this.travels.cart.setLimit(room.row, cart.boards - this.cart.rows)
  }

  open(book: BookView) {
    if (this.pulled.awayId === book.itemId || this.canPullOut(book)) this.pullOut(book)
    else this.wanted = book
  }

  /** The book stands at its place, and its board is in the view and doesn't move. */
  private canPullOut({ itemId }: BookView): boolean {
    const place = this.field.placeOf(itemId)
    // A book in its row keeps its head out while it waits, so it doesn't start before the others are past it.
    if (this.next.length > 0 || this.isReturnWaiting || !this.field.isPulledFree(itemId, false) || this.papers.hasCard || !this.objects.duster.isHome || this.objects.doors.isInWay || this.field.hasNewBook || (!this.field.isOnBoard(itemId) && !this.field.crated(itemId))) return false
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
    // The spine has its text only under the object that is on the board.
    this.pulled.open(this.field.bookOf(book.itemId) ?? book, !this.guest.isFriend)
  }

  /** The reader puts the open book back. */
  close() {
    const { wanted } = this
    this.wanted = null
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
    for (const item of this.items) {
      // The ray finds a book itself.
      const hotspot = item.role === 'button' && item.bookId !== undefined ? null : item.hotspot()
      if (!hotspot || hotspot.order < order || !ray.intersectBox(hotspot.box, this.touchPoint)) continue
      found = item
      ;({ order } = hotspot)
    }
    if (found) return { kind: 'item', item: found }
    const place = this.field.pick(ray)
    return place && { kind: 'book', place }
  }

  /** The point at the depth `z` under a point of the canvas. */
  pointAt(x: number, y: number, z: number): { x: number; y: number } {
    const { origin, direction } = this.aim(x, y)
    const distance = (z - origin.z) / direction.z
    return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance }
  }

  /** The board at a point of the front of the bookcase. */
  locate(x: number, y: number): Hit | null {
    return locate(this.room, this.plan, this.cart, x, y, { bookcase: this.travels.bookcase.position, cart: this.travels.cart.position })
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

  /** Draws a line of light around an object, for the keyboard. */
  focusItem(name: string | null) {
    this.focusedItem = name
    const item = name === null ? undefined : this.itemOf(name)
    this.field.focus((item?.role === 'button' ? item.bookId : null) ?? null)
    if (name !== null) this.itemOf(name)?.onFocus?.()
    const box = this.placeFocusLine()
    if (box) this.rig.reveal(box.min.x, box.max.x)
    this.motor.redraw()
  }

  /** The line stays around its object while the boards move. */
  private placeFocusLine() {
    const name = this.focusedItem
    const hotspot = this.isGapMarked ? this.gapSpot() : this.landing !== null ? this.labelSpot(this.landing) : name === null ? null : this.itemOf(name)?.hotspot()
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
    return hotspot?.box ?? null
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

  /** The place where the pointer finds a label, or `null` when the boards hide it. */
  labelSpot(shelfId: string): Hotspot | null {
    const place = this.labelPlace(shelfId)
    const { opening } = this.room
    if (!place || place.y > opening.top || place.y < opening.bottom) return null
    const { width, height } = labelSize()
    const { x, y } = place
    return { order: 3, box: new Box3(new Vector3(x - width / 2, y - height / 2 - 2, -2), new Vector3(x + width / 2, y + height / 2 + 2, 4)) }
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
    const { x, area, book } = place
    const floor = this.field.floorOf(place)
    const { top, bottom } = area === 'cart' ? this.cart : this.room.opening
    if (floor < bottom - 1 || floor + book.heightMm > top) return null
    return { order: 0, box: new Box3(new Vector3(x, floor, -2), new Vector3(x + book.thicknessMm, floor + book.heightMm, 4)) }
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
    this.objects.labels.drag(shelfId, x, y - this.contents.bookcase.position.y)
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

  fontsChanged() {
    // The browser also tells about the fonts that the first texts already have, and about the italic ones.
    if (this.fontCount === countFonts()) return
    this.fontCount = countFonts()
    forgetWidths()
    forgetLines()
    this.field.repaint()
    if (this.isPrintedEarly) this.print()
  }

  dispose() {
    this.isDisposed = true
    this.linesAhead.stop()
    for (const each of [...Object.values(this.travels), ...this.bodies, ...this.extras.values(), this.rig, this.papers, this.stamp, this.rubber, this.pulled, this.field, this.atlas, this.covers]) each.dispose()
    for (const geometry of this.geometries) geometry.dispose()
    this.materials.dispose()
    this.motor.dispose()
  }
}

const VEIL_Z = 96
/** The tools and the signs of the own room. A friend's room has none of them. */
const PRIVATE_THINGS = ['deskBell', 'friendsRack', 'addressBook', 'duster', 'spareLabel', 'oldLabels', 'crate', 'note'] as const
/** The way home covers the right side of the window during a visit, in CSS pixels. So the last place of the camera is further to the right. */
const EDGE_PX = 21
const besideEdge = (framing: Framing): Framing => ({
  ...framing,
  stops: framing.stops.map((stop, index, { length }) => (index === length - 1 ? stop + EDGE_PX / framing.scale : stop)),
})

/** While the next state of the library waits, the motions before it play this much faster. */
const HURRY = 2
/** The speed of the motions changes softly, in this part of a second. */
const HURRY_SECONDS = 0.08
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
  const merged = mergeGeometries([wall, ground])
  wall.dispose()
  ground.dispose()
  return merged
}
