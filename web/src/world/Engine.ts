import type { BookcaseView, BookView } from 'art-library-client'
import { Group, Mesh, PlaneGeometry, Raycaster, Vector2, Vector3, type BufferGeometry, type Material, type Scene, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../design/design.ts'
import { playSound } from '../sound/player.ts'
import { AREAS, BookField, type Area, type Place } from './books/BookField.ts'
import { CoverShelf } from './books/CoverShelf.ts'
import { PulledBook } from './books/PulledBook.ts'
import { SpineAtlas } from './books/SpineAtlas.ts'
import { forgetWidths } from './books/spineLayout.ts'
import { CameraRig } from './CameraRig.ts'
import type { Framing } from './framing.ts'
import { createMaterials } from './materials/materials.ts'
import { BellObject } from './objects/BellObject.ts'
import { CatalogDrawers } from './objects/CatalogDrawers.ts'
import { DusterObject } from './objects/DusterObject.ts'
import { buildBoards, buildCart, buildCartBoards, buildCase, buildFootShades, buildRoom, planCart, type CartPlan } from './objects/furniture.ts'
import type { Hotspot, ObjectName } from './objects/Hotspot.ts'
import { LampObject } from './objects/LampObject.ts'
import { LeverObject } from './objects/LeverObject.ts'
import { CartSign, PinnedNote } from './objects/PaperSigns.ts'
import { CabinetDoors, ShelfLabels } from './objects/ShelfFittings.ts'
import type { Room } from './room.ts'
import { locate, planShelving, type Hit, type Shelving } from './sections.ts'
import { Motor } from './springs.ts'
import { Travel } from './Travel.ts'

export type Target = { kind: 'book'; place: Place } | { kind: 'object'; hotspot: Hotspot }

export interface EngineListeners {
  onRead: (isReading: boolean) => void
  onReturned: (itemId: string) => void
  onLanded: (itemId: string) => void
  onShown: () => void
}

/**
 * Pixels for one millimeter in the pictures of the texts, for one device pixel in a CSS pixel. The number doesn't depend
 * on the window: a larger window shows a little softer texts, and a smaller one uses the small versions of the pictures.
 */
const TEXT_DENSITY = 1.6
/** The boards of the bookcase are built in groups, so a new board doesn't build them all again each time. */
const BOARDS_STEP = 8
const FOCUS_MARGIN = 5
/** The first frames of a canvas can be incomplete, so the page shows it after these. */
const SHOWN_FRAMES = 3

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
  readonly lamp: LampObject
  readonly bell: BellObject
  readonly duster: DusterObject
  readonly drawers: CatalogDrawers
  readonly sign: CartSign
  readonly note: PinnedNote
  readonly labels: ShelfLabels
  private readonly doors: CabinetDoors
  readonly travels: Record<Area, Travel>
  readonly levers: Record<Area, LeverObject>
  private readonly root = new Group()
  private readonly contents: Record<Area, Group> = { bookcase: new Group(), cart: new Group() }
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
  private hovered: Hotspot | null = null
  private tidyUps = 0
  private density = 0
  /** The keyboard has a book in the hand. It waits in front of its place. */
  private waitingId: string | null = null
  /** Called when the room is complete on the screen. */
  onShown: () => void = () => undefined
  private onFrameTime: ((milliseconds: number) => void) | null = null
  private wasMoving = false
  /** The number of the frames since the start. */
  frames = 0
  /** The number of the geometries and pictures that the engine made, for the tests. */
  builds = 0

  constructor(renderer: WebGLRenderer, room: Room, quality: { shadowSize: number; textures: number }) {
    this.renderer = renderer
    this.room = room
    const materials = createMaterials(renderer, tokens, quality.textures)
    this.materials = materials
    this.atlas = new SpineAtlas(renderer)
    this.covers = new CoverShelf(renderer)
    this.field = new BookField(materials, this.atlas, this.covers, this.motor, room.row)
    this.pulled = new PulledBook(materials, this.atlas, this.covers, this.field, this.rig, this.motor)
    this.cart = planCart(1, room, tokens)
    this.lamp = new LampObject(materials, room, this.motor, quality.shadowSize)
    this.bell = new BellObject(materials, room, this.motor)
    this.duster = new DusterObject(materials, room, this.motor)
    this.drawers = new CatalogDrawers(materials, room, this.motor)
    this.sign = new CartSign(materials, room, this.cart, this.motor)
    this.note = new PinnedNote(materials, room, this.motor)
    this.labels = new ShelfLabels(materials, room, this.motor)
    this.doors = new CabinetDoors(materials, room, this.motor)

    const loadPictures = this.covers.onReady
    this.covers.onReady = () => {
      loadPictures()
      this.pulled.coversChanged()
    }
    const changed = this.changeShadows
    for (const each of [this.field, this.pulled, this.bell, this.duster, this.drawers, this.sign, this.note, this.labels, this.doors]) {
      if ('onChange' in each) each.onChange = changed
      else each.onMove = changed
    }
    this.lamp.onLight = changed
    this.rig.onMove = () => {
      this.pulled.place()
      this.changeView()
    }
    const travel = (area: Area) =>
      new Travel(this.motor, tokens['motion.shelf'].duration, () => {
        this.applyScroll(area)
        this.levers[area].follow()
      })
    this.travels = { bookcase: travel('bookcase'), cart: travel('cart') }
    for (const each of Object.values(this.travels)) {
      each.onPass = () => {
        playSound('ratchet')
      }
      each.onStop = () => {
        playSound('stop')
      }
      // Without the motion, the new shelves appear in a short cross-fade.
      each.onJump = () => {
        this.renderer.domElement.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: tokens['motion.fade'] })
      }
    }
    this.levers = {
      bookcase: new LeverObject(materials, { name: 'lever', ...room.lever }, this.travels.bookcase, this.motor),
      cart: new LeverObject(materials, { name: 'cart-lever', ...room.cartLever }, this.travels.cart, this.motor),
    }
    for (const lever of Object.values(this.levers)) lever.onMove = changed

    for (const area of AREAS) {
      const { uRow } = materials.shelves[area]
      uRow.value = [room.row, room.plank]
    }
    const { opening } = room
    materials.shelves.bookcase.uRange.value = [opening.bottom, opening.top]
    // The board above the first visible one would show its cut.
    materials.shelves.cart.uRange.value = [this.cart.bottom - 1, this.cart.top - 0.6]
    this.buildFurniture()
    this.focusLine = this.add(new PlaneGeometry(1, 1), materials.focus, false)
    this.focusLine.visible = false
    this.focusLine.renderOrder = 5
    this.veil = this.add(createVeil(room), materials.veil, false)
    this.veil.visible = false
    this.contents.bookcase.add(this.labels.group, this.doors.group)
    this.root.add(
      this.contents.bookcase, this.contents.cart, this.field.group, this.pulled.group, this.lamp.group, this.bell.group,
      this.duster.group, this.drawers.group, this.sign.group, this.note.group,
      this.levers.bookcase.group, this.levers.cart.group,
    )
    for (const area of AREAS) this.applyScroll(area)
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
    this.add(place.wall, materials.wall, false)
    this.add(place.wainscot, materials.wainscot, false)
    this.add(place.floor, materials.floor, false)
    this.add(place.rail, materials.wood, false)
    this.add(buildCase(room, tokens).wood, materials.wood)
    const cart = buildCart(room, this.cart, tokens)
    this.add(cart.wood, materials.wood)
    this.add(cart.brass, materials.brass)
    this.add(cart.rubber, materials.rubber)
    const shades = buildFootShades(room, tokens)
    for (const [geometry, material] of [[shades.flat, materials.shade], [shades.round, materials.footShade]] as const) {
      this.add(geometry, material, false).receiveShadow = false
    }
  }

  /** The boards depend only on their number. */
  private buildBoards() {
    const rows = Math.ceil(this.plan.rows / BOARDS_STEP) * BOARDS_STEP
    if (rows > this.boardRows) {
      this.replace(this.boards)
      this.boardRows = rows
      this.boards = this.add(buildBoards(this.room, rows, tokens).wood, this.materials.shelfWood.bookcase, true, this.contents.bookcase)
      this.boards.customDepthMaterial = this.materials.shelfShadow.bookcase
    }
    if (this.cart.boards > this.cartRows) {
      this.replace(this.cartBoards)
      this.cartRows = this.cart.boards
      this.cartBoards = this.add(buildCartBoards(this.room, this.cartRows, tokens).wood, this.materials.shelfWood.cart, true, this.contents.cart)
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
    this.renderer.shadowMap.needsUpdate = true
    this.motor.requestFrame()
  }

  private changeView() {
    this.motor.requestFrame()
  }

  /** Puts the room into the scene of the canvas. Returns the function that takes it out. */
  attach(scene: Scene, requestFrame: () => void): () => void {
    scene.add(this.root)
    this.lamp.attach(scene)
    this.motor.requestFrame = requestFrame
    this.compile(scene)
    this.changeShadows()
    const first = () => {
      // The scene has no motion yet, so it asks for its first frames itself.
      if (this.frames >= SHOWN_FRAMES) return
      requestFrame()
      requestAnimationFrame(first)
    }
    first()
    return () => {
      scene.remove(this.root)
      this.motor.requestFrame = () => undefined
    }
  }

  /**
   * Compiles all shaders before the first frame, also the ones of the objects that come later. Safari needs up to a
   * second for them the first time, and later a compile would stop the first motion of an object.
   */
  private compile(scene: Scene) {
    const group = new Group()
    const { endpaper, pastedown, card, tag, note, sign, counter, focus, shade, veil } = this.materials
    for (const material of [endpaper, pastedown, card, tag, note, sign, counter, focus, shade, veil]) {
      const mesh = new Mesh(this.focusLine.geometry, material)
      mesh.receiveShadow = true
      group.add(mesh)
    }
    scene.add(group)
    this.renderer.compile(scene, this.rig.camera)
    // A browser compiles lazily. The first question about a program waits until it is ready.
    for (const program of this.renderer.info.programs ?? []) program.getUniforms()
    scene.remove(group)
  }

  tick(seconds: number) {
    this.frames++
    if (this.frames === SHOWN_FRAMES) this.onShown()
    if (this.wasMoving) this.onFrameTime?.(seconds * 1000)
    // The time since the last frame is long after a rest.
    this.motor.tick(this.wasMoving ? seconds : 1 / 60)
    this.wasMoving = this.motor.isMoving
    const dim = this.pulled.progress ** 2 * tokens['light.reading-dim'] * 0.8
    this.materials.veil.opacity = dim
    this.veil.visible = dim > 0.002
  }

  /** Sets the listeners for the ends of the motions. */
  listen({ onRead, onReturned, onLanded, onShown }: EngineListeners) {
    this.onShown = onShown
    // An engine that is on the screen already doesn't tell it again.
    if (this.frames >= SHOWN_FRAMES) onShown()
    this.pulled.onRead = onRead
    this.pulled.onReturned = onReturned
    this.field.onLanded = onLanded
  }

  /** Calls the listener for each new stop of the shelves. */
  listenToShelf(area: Area, listener: (shelf: number) => void) {
    const travel = this.travels[area]
    travel.onGoal = listener
    listener(travel.shelf)
  }

  showNote(text: string | null) {
    if (this.density > 0) this.note.show(text, this.density)
  }

  watchFrameTime(listener: ((milliseconds: number) => void) | null) {
    this.onFrameTime = listener
  }

  /** The window has a new size. Only the camera changes. */
  frame(framing: Framing) {
    this.rig.frame(framing)
  }

  /** Draws a frame now. A canvas with a new size is empty until then. */
  renderNow(scene: Scene) {
    this.renderer.render(scene, this.rig.camera)
  }

  /** Draws the texts for the pixel density of the screen. */
  setPixelRatio(ratio: number) {
    const density = TEXT_DENSITY * ratio
    if (density === this.density) return
    this.density = density
    this.sign.print('Wishlist', REFUSAL, density)
    this.duster.print(density)
    this.drawers.print(density)
    this.builds += 3
    if (this.view) this.arrange(this.view)
  }

  arrange(view: BookcaseView) {
    this.view = view
    if (this.density === 0) return
    const { room } = this
    this.plan = planShelving(view, room)
    this.cart = planCart(view.cart.boards, room, tokens)
    this.buildBoards()
    this.labels.arrange(this.plan.sections, view.shelves, this.density)
    this.doors.arrange(this.plan.ends, this.plan.rows)
    const boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
    const put = (place: Place) => {
      ;(boards[place.area][place.board] ??= []).push(place)
    }
    for (const { row, bay, start } of this.plan.sections) {
      const left = room.bays[bay]?.left ?? 0
      for (const placed of row.books) put({ book: placed.book, placed, row: row.id, area: 'bookcase', board: start + placed.board, x: left + placed.offsetMm })
    }
    for (const placed of view.cart.books) put({ book: placed.book, placed, row: view.cart.id, area: 'cart', board: placed.board, x: room.cart.boardLeft + placed.offsetMm })
    for (const area of AREAS) boards[area] = Array.from(boards[area], (places: Place[] | undefined) => places ?? [])
    this.travels.bookcase.setLimit(room.row, this.plan.rows - room.visibleRows)
    this.travels.cart.setLimit(room.row, this.cart.boards - this.cart.rows)
    for (const area of AREAS) this.levers[area].print(this.density)
    const tidyUp = view.lastTidyUp
    const isTidy = tidyUp !== null && tidyUp !== undefined && tidyUp.number !== this.tidyUps
    this.tidyUps = tidyUp?.number ?? 0
    this.field.arrange(
      {
        boards,
        openings: { bookcase: { top: room.opening.top, bottom: room.opening.bottom }, cart: { top: this.cart.top, bottom: this.cart.bottom } },
        heldId: view.heldItemId ?? null,
        tidyRow: isTidy ? tidyUp.shelfId : null,
      },
      this.density,
    )
    this.pulled.place()
  }

  /** Holds the book of the keyboard in front of its place, or `null` when the pointer has it. */
  holdInFront(itemId: string | null) {
    this.waitingId = itemId
    if (itemId === null) return
    this.reveal(itemId)
    this.keepInFront()
  }

  private keepInFront() {
    const place = this.waitingId === null ? undefined : this.field.placeOf(this.waitingId)
    if (place) this.field.carry(place.x, this.field.floorOf(place) + tokens['size.headroom'])
  }

  private applyScroll(area: Area) {
    const { position } = this.travels[area]
    this.contents[area].position.y = (area === 'cart' ? this.cart.top : this.room.opening.top) + position
    this.field.scroll(area, position)
    this.keepInFront()
    this.changeShadows()
  }

  /** Moves the boards and the camera until a book is in the view. */
  reveal(itemId: string) {
    const place = this.field.placeOf(itemId)
    if (!place) return
    const { board, area, x, book } = place
    this.travels[area].reveal(board, area === 'cart' ? this.cart.rows : this.room.visibleRows)
    this.rig.reveal(x, x + book.thicknessMm)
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

  open(book: BookView) {
    // The spine has its text only under the object that is on the board.
    this.pulled.open(this.field.bookOf(book.itemId) ?? book)
  }

  private aim(x: number, y: number) {
    this.pointer.set(x * 2 - 1, 1 - y * 2)
    this.raycaster.setFromCamera(this.pointer, this.rig.camera)
    return this.raycaster.ray
  }

  get hotspots(): Hotspot[] {
    return [this.levers.bookcase.hotspot, this.levers.cart.hotspot, this.lamp.hotspot, this.bell.hotspot, this.duster.hotspot, ...this.duster.tagHotspots, ...(this.note.isVisible ? [this.note.hotspot] : []), ...this.drawers.hotspots]
  }

  /** The object at a point of the canvas, from 0 to 1. */
  pick(x: number, y: number): Target | null {
    const ray = this.aim(x, y)
    let found: Hotspot | null = null
    for (const hotspot of this.hotspots) {
      if (ray.intersectBox(hotspot.box, this.touchPoint) && hotspot.order >= (found?.order ?? 0)) found = hotspot
    }
    if (found) return { kind: 'object', hotspot: found }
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
    const hotspot = target?.kind === 'object' ? target.hotspot : null
    if (hotspot?.name !== this.hovered?.name) {
      this.hovered?.onHover?.(false)
      hotspot?.onHover?.(true)
      this.hovered = hotspot
    }
    this.field.hover(target?.kind === 'book' ? target.place.book.itemId : null)
  }

  /** Draws a line of light around an object, for the keyboard. */
  focusObject(name: ObjectName | null) {
    const hotspot = this.hotspots.find((each) => each.name === name)
    this.focusLine.visible = !!hotspot
    if (hotspot) {
      const { min, max } = hotspot.box
      const width = max.x - min.x + 2 * FOCUS_MARGIN
      const height = max.y - min.y + 2 * FOCUS_MARGIN
      this.focusLine.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, max.z + 2)
      this.focusLine.scale.set(width, height, 1)
      const size = this.materials.focus.uniforms['uSize']
      if (size) size.value = [width, height]
      this.rig.reveal(min.x, max.x)
    }
    this.motor.requestFrame()
  }

  fontsChanged() {
    forgetWidths()
    this.field.repaint()
  }

  dispose() {
    for (const each of [...Object.values(this.travels), ...Object.values(this.levers)]) each.dispose()
    for (const each of [this.rig, this.pulled, this.field, this.atlas, this.covers, this.lamp, this.bell, this.duster, this.drawers, this.sign, this.note, this.labels, this.doors]) each.dispose()
    for (const geometry of this.geometries) geometry.dispose()
    this.materials.dispose()
  }
}

export const REFUSAL = 'You have read this book. It stays in the library.'

const VEIL_Z = 96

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
