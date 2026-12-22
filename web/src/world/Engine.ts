import type { BookcaseView, BookView } from 'art-library-client'
import { Box3, Raycaster, type Scene, type Texture, Vector2, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three'
import { forgetWidths } from '../book/spineLayout.ts'
import { tokens } from '../design/design.ts'
import { prefersReducedMotion } from '../design/reducedMotion.ts'
import { BookField, type Area, type Opening, type Place } from './books/BookField.ts'
import { loadCover } from './books/coverPicture.ts'
import { PulledBook } from './books/PulledBook.ts'
import { SpineAtlas } from './books/SpineAtlas.ts'
import { bayLeft, type Layout } from './layout.ts'
import { createMaterials } from './materials/materials.ts'
import type { CartPlan, Shelving } from './objects/furniture.ts'
import { Scroller } from './Scroller.ts'
import { Motor, Spring } from './springs.ts'

/** The lamp hangs free: it needs about three swings to come to rest, and a swing loses little of its motion. */
const SWING_SECONDS = tokens['motion.lamp'] / 3300
const SWING_DAMPING = 0.2

/** An object of the room that the pointer can use. */
export interface Hotspot {
  box: Box3
  onPress: () => void
  onHover?: (isHovered: boolean) => void
}

export type Hit = { kind: 'book'; place: Place } | { kind: 'object'; hotspot: Hotspot }

/**
 * The state of the 3D scene that changes in each frame. React creates it and gives it the layout and the books. The
 * motions don't go through React.
 */
export class Engine {
  readonly motor = new Motor()
  readonly renderer: WebGLRenderer
  readonly materials
  readonly atlas: SpineAtlas
  readonly field: BookField
  readonly pulled: PulledBook
  readonly scrollers: Record<Area, Scroller>
  /** The brightness of the lamp from 0 to 1. */
  readonly light = new Spring(0, 0.002, { duration: tokens['motion.light'] / 1000, bounce: FLICKER_BOUNCE })
  /** The angle of the lamp in radians. */
  readonly swing = new Spring(0, 0.0004, { duration: SWING_SECONDS, bounce: 1 - SWING_DAMPING })
  readonly hotspots = new Set<Hotspot>()
  private readonly listeners = new Set<() => void>()
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()
  private readonly touchPoint = new Vector3()
  scene: Scene | null = null
  private camera: PerspectiveCamera | null = null
  private layout: Layout | null = null
  private hovered: Hotspot | null = null
  private expectedCover: string | null = null
  private coverTimer: ReturnType<typeof setTimeout> | undefined
  /** The number of the frames since the start. */
  frames = 0
  /** Gets the time between two frames of a motion in milliseconds. */
  private onFrameTime: ((milliseconds: number) => void) | null = null
  private wasMoving = false

  constructor(renderer: WebGLRenderer, textureQuality: number) {
    this.renderer = renderer
    this.materials = createMaterials(renderer, tokens, textureQuality)
    this.atlas = new SpineAtlas(renderer)
    this.field = new BookField(this.materials, this.atlas, this.motor)
    this.pulled = new PulledBook(this.materials, this.atlas, this.field, this.motor)
    this.field.onChange = this.changeShadows
    this.pulled.onChange = this.changeShadows
    const scroller = (area: Area) =>
      new Scroller(this.motor, () => {
        this.field.scroll(area, this.scrollers[area].position)
        this.notify()
      })
    this.scrollers = { bookcase: scroller('bookcase'), cart: scroller('cart') }
  }

  readonly changeShadows = () => {
    this.renderer.shadowMap.needsUpdate = true
    this.motor.requestFrame()
  }

  /** Calls the function after each scroll and after each motion of the lamp. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    for (const listener of this.listeners) listener()
  }

  tick(seconds: number) {
    this.frames++
    if (this.wasMoving) this.onFrameTime?.(seconds * 1000)
    // The time since the last frame is long after a rest.
    this.motor.tick(this.wasMoving ? seconds : 1 / 60)
    this.wasMoving = this.motor.isMoving
  }

  arrange(view: BookcaseView, layout: Layout, plan: Shelving, cart: CartPlan, density: number) {
    this.layout = layout
    const plank = tokens['size.plank']
    const boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
    const put = (area: Area, board: number, place: Place) => {
      const list = (boards[area][board] ??= [])
      list.push(place)
    }
    for (const { row, bay, start } of plan.sections) {
      const left = bayLeft(layout, bay, tokens)
      for (const placed of row.books) {
        put('bookcase', start + placed.board, { book: placed.book, placed, area: 'bookcase', board: start + placed.board, x: left + placed.offsetMm })
      }
    }
    for (const placed of view.cart.books) {
      put('cart', placed.board, { book: placed.book, placed, area: 'cart', board: placed.board, x: layout.cart.boardLeft + placed.offsetMm })
    }
    for (const area of ['bookcase', 'cart'] as const) {
      boards[area] = Array.from(boards[area], (places: Place[] | undefined) => places ?? [])
    }
    const openings: Record<Area, Opening> = {
      bookcase: { top: layout.opening.top, bottom: layout.opening.bottom, row: layout.row },
      cart: { top: cart.top, bottom: cart.bottom, row: layout.row },
    }
    const { shelves } = this.materials
    shelves.bookcase.uRange.value = [layout.opening.bottom, layout.opening.top]
    shelves.bookcase.uRow.value = [layout.row, plank]
    // The posts of the cart are open at the top, so a book that scrolls out ends at the rail.
    shelves.cart.uRange.value = [cart.bottom - 1, cart.top]
    shelves.cart.uRow.value = [layout.row, plank]
    this.scrollers.bookcase.resize(layout.row, plan.rows - layout.visibleRows)
    this.scrollers.cart.resize(layout.row, cart.boards - cart.rows)
    this.field.arrange(boards, openings, density, layout.row - plank)
    this.field.scroll('bookcase', this.scrollers.bookcase.position)
    this.field.scroll('cart', this.scrollers.cart.position)
    this.pulled.resize(layout)
    this.notify()
    this.changeShadows()
  }

  /** Pulls a book out. The spine has its text only under the object that is on the board. */
  open(book: BookView) {
    if (this.layout) this.pulled.open(this.field.bookOf(book.itemId) ?? book, this.layout)
  }

  setLit(isLit: boolean) {
    this.light.target = isLit ? 1 : 0
    this.motor.start(this.moveLight)
  }

  pullCord() {
    if (!prefersReducedMotion()) this.swing.push(((tokens['motion.lamp-angle'] * Math.PI) / 180) * ((2 * Math.PI) / SWING_SECONDS))
    // The light flickers when the switch opens and closes.
    this.light.push(-FLICKER)
    this.motor.start(this.moveLight)
  }

  private readonly moveLight = (seconds: number): boolean => {
    const isSwinging = this.swing.step(seconds)
    const isChanging = this.light.step(seconds)
    this.notify()
    if (isSwinging) this.changeShadows()
    return isSwinging || isChanging
  }

  /** The light of the room without the lamp and with it, for the reflections. */
  setEnvironment(scene: Scene | null, intensity: number) {
    if (!scene) return
    scene.environment = this.materials.environment
    scene.environmentIntensity = intensity
  }

  setGlow(brightness: number) {
    this.materials.enamelInside.emissiveIntensity = brightness * 1.5
    this.materials.bulb.emissiveIntensity = brightness * 6
  }

  setLabels(texture: Texture) {
    for (const material of Object.values(this.materials.label)) {
      material.map = texture
      material.needsUpdate = true
    }
  }

  watchFrameTime(listener: ((milliseconds: number) => void) | null) {
    this.onFrameTime = listener
  }

  /** Connects the engine to the canvas. Returns the function that ends it. */
  connect(scene: Scene, camera: PerspectiveCamera, requestFrame: () => void): () => void {
    this.scene = scene
    this.camera = camera
    this.motor.requestFrame = requestFrame
    return () => {
      this.motor.requestFrame = () => undefined
    }
  }

  setReader(onRead: (isReading: boolean) => void, onReturned: () => void) {
    this.pulled.onRead = onRead
    this.pulled.onReturned = onReturned
  }

  /** The object at a point of the canvas, from 0 to 1. */
  pick(x: number, y: number): Hit | null {
    if (!this.camera) return null
    this.pointer.set(x * 2 - 1, 1 - y * 2)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const { ray } = this.raycaster
    for (const hotspot of this.hotspots) {
      if (ray.intersectBox(hotspot.box, this.touchPoint)) return { kind: 'object', hotspot }
    }
    const place = this.field.pick(ray)
    return place && { kind: 'book', place }
  }

  hover(hit: Hit | null) {
    const hotspot = hit?.kind === 'object' ? hit.hotspot : null
    if (hotspot !== this.hovered) {
      this.hovered?.onHover?.(false)
      hotspot?.onHover?.(true)
      this.hovered = hotspot
    }
    const book = hit?.kind === 'book' ? hit.place.book : null
    this.field.hover(book?.itemId ?? null)
    const url = book?.coverUrl ?? null
    if (url === this.expectedCover) return
    this.expectedCover = url
    clearTimeout(this.coverTimer)
    if (url) this.coverTimer = setTimeout(() => void loadCover(url), COVER_REST_MS)
  }

  fontsChanged() {
    forgetWidths()
    this.field.repaint()
  }

  dispose() {
    clearTimeout(this.coverTimer)
    for (const scroller of Object.values(this.scrollers)) scroller.dispose()
    this.pulled.dispose()
    this.field.dispose()
    this.atlas.dispose()
    this.materials.dispose()
  }
}

const FLICKER = 9
/** A pointer that only passes over the books loads no covers. */
const COVER_REST_MS = 120
const FLICKER_BOUNCE = 0.3
