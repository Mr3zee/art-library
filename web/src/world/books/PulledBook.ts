import type { BookView } from 'art-library-client'
import { Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import type { Layout } from '../layout.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { Spring, type Motor } from '../springs.ts'
import type { BookField } from './BookField.ts'
import { bindingOf, clothColor, wearOf, weightOf } from './bookStyle.ts'
import { BOARD_MM, createCase, createPages, CURVE, OVERHANG_MM } from './caseGeometry.ts'
import { CoverPicture, loadCover } from './coverPicture.ts'
import { isGilded } from './paintSpine.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

/** The depth of the pages in front of the reader. */
const READING_Z = 250
/** The angle of the open cover. A real one doesn't become fully flat. */
const OPEN_ANGLE = Math.PI * 0.99
/** The way has two parts: out of the shelf, and to the reader. A book in a hand doesn't bounce. */
const WAY = { duration: (tokens['motion.turn'] / 1000) * 1.5, bounce: 0 }
const COVER = { duration: tokens['motion.open'] / 1000, bounce: 0 }
const MAX_COVER_PX = 1500

/** The place of the open book on the screen in CSS pixels. */
export interface Spread {
  left: number
  top: number
  /** The width of one page. */
  width: number
  height: number
  /** CSS pixels for one millimeter of the book. */
  scale: number
}

/** The size of the book in front of the reader, as large as the window allows it. */
export function readingScale(book: BookView, layout: Layout): number {
  const nearer = layout.cameraDistance / (layout.cameraDistance - READING_Z)
  return Math.min(
    (layout.view.height * tokens['scene.reading-height']) / (book.heightMm * nearer),
    (layout.view.width * 0.93) / (2 * book.widthMm * nearer),
  )
}

export function spreadOf(book: BookView, layout: Layout): Spread {
  const nearer = layout.cameraDistance / (layout.cameraDistance - READING_Z)
  const scale = readingScale(book, layout) * nearer * layout.scale
  const width = book.widthMm * scale
  const height = book.heightMm * scale
  return { left: layout.width / 2 - width, top: (layout.height - height) / 2, width, height, scale }
}

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}
const mix = (from: number, to: number, share: number) => from + (to - from) * share

/**
 * The book that the reader pulled out. Two springs give its place: the way from the board to the reader, and the angle
 * of the cover. The reader can turn back at any point of the way.
 */
export class PulledBook {
  readonly group = new Group()
  private readonly motor: Motor
  private readonly field: BookField
  private readonly atlas: SpineAtlas
  private readonly materials: Materials
  private readonly front = new Group()
  private readonly way: Spring
  private readonly cover: Spring
  private readonly owned: { dispose: () => void }[] = []
  private book: BookView | null = null
  private layout: Layout | null = null
  private isOpen = false
  private isCoverMoving = false
  private isLanding = false
  /** The pages are in front of the reader, or not anymore. */
  onRead: (isReading: boolean) => void = () => undefined
  onReturned: (itemId: string) => void = () => undefined
  onChange: () => void = () => undefined

  constructor(materials: Materials, atlas: SpineAtlas, field: BookField, motor: Motor) {
    this.materials = materials
    this.atlas = atlas
    this.field = field
    this.motor = motor
    this.way = new Spring(0, 0.0004, WAY)
    this.cover = new Spring(0, 0.0004, COVER)
    this.group.rotation.order = 'YZX'
    this.group.visible = false
  }

  /** From 0 on the board to 1 in front of the reader. */
  get progress(): number {
    return this.way.value
  }

  resize(layout: Layout) {
    this.layout = layout
    if (this.book) this.place()
  }

  open(book: BookView, layout: Layout) {
    this.layout = layout
    if (this.book?.itemId !== book.itemId) {
      this.clear()
      this.build(book, layout)
      this.field.setAway(book.itemId)
      const weight = weightOf(book)
      this.way.jump(0)
      this.cover.jump(0)
      this.way.configure(WAY, weight, tokens['motion.weight'])
      this.cover.configure(COVER, weight, tokens['motion.weight'])
      playSound('slide-out', { weight })
    }
    this.isOpen = true
    this.isLanding = false
    this.way.target = 1
    this.motor.start(this.step)
  }

  close() {
    if (!this.book || !this.isOpen) return
    this.isOpen = false
    this.isCoverMoving = false
    this.cover.target = 0
    this.onRead(false)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const { book } = this
    if (!book) return false
    this.way.step(seconds)
    this.cover.step(seconds)
    const weight = weightOf(book)
    if (this.isOpen) {
      if (this.way.value > 0.93 && !this.isCoverMoving) {
        this.isCoverMoving = true
        this.cover.target = 1
        playSound('open', { weight })
      }
      if (this.isCoverMoving && this.cover.value > 0.985) this.onRead(true)
    } else {
      if (this.cover.value < 0.1) this.way.target = 0
      if (this.way.target === 0 && this.way.value < 0.3 && !this.isLanding) {
        this.isLanding = true
        playSound('put-back', { weight })
      }
      if (this.way.target === 0 && this.way.value < 0.004 && this.cover.value < 0.004) {
        this.clear()
        this.field.setAway(null)
        this.onChange()
        this.onReturned(book.itemId)
        return false
      }
    }
    this.place()
    this.onChange()
    const isAtRest = this.way.isAtRest && this.cover.isAtRest
    // With reduced motion, each spring is at its target at once, but the next one starts only now.
    return !isAtRest || (this.isOpen ? this.cover.value < 1 : prefersReducedMotion())
  }

  private place() {
    const { book, layout } = this
    const pose = book && this.field.poseOf(book.itemId)
    if (!pose || !layout) return
    const out = smooth(0, 0.36, this.way.value)
    const turn = smooth(0.22, 1, this.way.value)
    const opened = smooth(0, 1, this.cover.value)
    const scale = readingScale(book, layout)
    const { view } = layout
    const shown = book.widthMm * scale
    const board = BOARD_MM[bindingOf(book)]
    const { position, rotation } = this.group
    position.set(
      mix(pose.x, view.width / 2 - (shown / 2) * (1 - opened), turn),
      mix(pose.y + out * 4, view.height / 2 - (book.heightMm * scale) / 2, turn),
      mix(pose.z + out * book.widthMm * 0.8, READING_Z - (book.thicknessMm - board) * scale, turn),
    )
    rotation.set(pose.tip * (1 - out), (-Math.PI / 2) * turn, pose.lean * (1 - out))
    this.group.scale.setScalar(mix(1, scale, turn))
    this.front.rotation.y = -OPEN_ANGLE * this.cover.value
    this.group.updateMatrixWorld()
  }

  private build(book: BookView, layout: Layout) {
    this.book = book
    const { materials } = this
    const binding = bindingOf(book)
    const board = BOARD_MM[binding]
    const overhang = OVERHANG_MM[binding]
    const { thicknessMm: thickness, heightMm: height, widthMm: width } = book
    const pixels = Math.min(spreadOf(book, layout).scale * Math.min(2, window.devicePixelRatio), MAX_COVER_PX / height)
    const picture = new CoverPicture(book, pixels)
    const share = { uCover: { value: picture.texture }, uCoverShare: { value: 1 } }
    const material = materials.createOwnCover(binding, share)
    this.owned.push(picture, material)
    if (book.coverUrl) {
      void loadCover(book.coverUrl).then((image) => {
        if (!image || this.book !== book) return
        picture.paintImage(image)
        this.motor.start(this.refresh)
      })
    }

    const color = clothColor(book, new Color())
    const cell = this.atlas.request(book)
    const traits = [book.variation / 10_000, wearOf(book), isGilded(book) ? 1 : 0, 2] as const
    const single = (geometry: BufferGeometry, own: Material, size: readonly [number, number, number]) => {
      const mesh = new InstancedMesh(geometry, own, 1)
      mesh.setMatrixAt(0, new Matrix4())
      mesh.setColorAt(0, color)
      geometry.setAttribute('bookSize', new InstancedBufferAttribute(new Float32Array(size), 3))
      geometry.setAttribute('traits', new InstancedBufferAttribute(new Float32Array(traits), 4))
      geometry.setAttribute('atlasRect', new InstancedBufferAttribute(new Float32Array(cell?.isPainted ? cell.rect : [0, 0, 0, 0]), 4))
      mesh.customDepthMaterial = materials.bookShadow
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      this.owned.push(mesh, geometry)
      return mesh
    }
    const size = [thickness, height, width] as const
    this.group.add(single(createCase(binding, 'without-front'), material, size))

    const hinge = CURVE[binding] * thickness + 1
    const pages = single(createPages(), materials.pages, [thickness - 2 * board - 0.3, height - 2 * overhang, width - overhang - hinge])
    pages.position.set(board, overhang, -hinge)
    this.group.add(pages)

    // The first page. It lies on the block and has no edges of other sheets in its picture.
    this.group.add(this.sheet(width - overhang - hinge - 3.6, height - 2 * overhang - 1.4, thickness - board - 0.12, hinge, height / 2, 1))

    const front = single(createCase(binding, 'front'), material, size)
    front.position.x = -(thickness - board)
    front.position.z = hinge
    this.front.clear()
    this.front.position.set(thickness - board, 0, -hinge)
    this.front.add(front)
    const endpaper = this.sheet(width - hinge - 3.4, height - 6, -0.12, 0.4, height / 2, -1)
    this.front.add(endpaper)
    this.group.add(this.front)
    this.group.visible = true
    this.place()
  }

  /** A sheet of paper in the plane of the pages. */
  private sheet(width: number, height: number, x: number, fromSpine: number, y: number, side: 1 | -1): Mesh {
    const builder = new SolidBuilder()
    builder.page(width, height, side)
    const geometry = builder.build()
    const mesh = new Mesh(geometry, this.materials.endpaper)
    mesh.rotation.y = (side * Math.PI) / 2
    mesh.position.set(x, y - height / 2, side === 1 ? -fromSpine : -fromSpine - width)
    mesh.receiveShadow = true
    this.owned.push(geometry)
    return mesh
  }

  private readonly refresh = () => false

  private clear() {
    this.book = null
    this.isCoverMoving = false
    this.group.clear()
    this.front.clear()
    this.group.visible = false
    for (const each of this.owned.splice(0)) each.dispose()
  }

  dispose() {
    this.motor.stop(this.step)
    this.clear()
  }
}
