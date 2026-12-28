import { Box3, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Vector3, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import type { DrawerSpace } from '../books/Actor.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { lettersOf } from './drawerLetters.ts'
import { buildDrawer } from './furniture.ts'
import { coarseForm, setPlainShadow } from './plainShadow.ts'
import { DRAWER_FREE_MM, type DrawerPlace } from './plans.ts'
import { SOLID } from '../solidMarks.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem, type Hotspot } from './RoomObject.ts'
import { TextSheet } from './TextSheet.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'

const OPEN_MM = 86
const PEEK_MM = 5
const SLIDE = { ...tokens['motion.travel'], duration: tokens['motion.turn'] / 1000 }
/** The index card of a drawer stands behind the books that come out of it. */
const CARD_MM = 8
/** The letters are small, so their picture has more pixels than the screen. */
const SHARPNESS = 2
/** A shadow doesn't show details that are smaller than this. */
const SHADOW_CELL = 2

/** How the drawers of a room look, and what they say. */
export interface DrawerForm {
  /** The thickness of the front of a drawer, with its frame. */
  frontMm: number
  /** The parts of one drawer. The origin is the lower left corner of its front. */
  build: (place: DrawerPlace) => { wood: BufferGeometry; brass: BufferGeometry; /** The plain forms for the shadow of the brass. */ brassShadow: BufferGeometry[]; paper: BufferGeometry | null; label: { x: number; y: number; width: number; height: number; z?: number } }
  front: (materials: Materials) => Material
  /** The color of each front, when they differ. The material is white then. */
  colorOf?: (index: number, count: number) => string
  textOf: (index: number, count: number) => string
  /** The text for a screen reader. */
  describe: (index: number, count: number) => string
  /** The number of drawers on the page without the 3D scene. When all drawers do the same, one is enough. */
  plain: number
}

const OAK: DrawerForm = {
  frontMm: 13,
  build: (place) => buildDrawer(place, tokens),
  front: ({ wood }) => wood,
  textOf: lettersOf,
  describe: (index) => t('catalog.drawer.spoken', { number: index + 1 }),
  plain: 1,
}

/** The drawers of the card catalog. A drawer slides out with its index cards, and new books come out of it. */
export class CatalogDrawers implements Body {
  readonly group = new Group()
  readonly hotspots: Hotspot[]
  private readonly places: readonly DrawerPlace[]
  private readonly slides: Spring[]
  private readonly meshes: InstancedMesh[]
  /** The index cards in the drawers. Nobody sees them while all drawers are closed, so they cost nothing then. */
  private readonly cards: InstancedMesh | null
  private readonly motor: Motor
  private readonly rects: InstancedBufferAttribute
  private readonly labels: { width: number; height: number }
  private readonly materials: Materials
  private readonly form: DrawerForm
  /** The front of the knobs and of the labels while the drawers are closed. */
  readonly knobFront: number
  private readonly tape: LabelLook['tape']
  private sheet: TextSheet | null = null
  private readonly opened = new Set<number>()
  private hovered: number | null = null
  private density = 0
  private isBlank = false
  onMove: () => void = () => undefined

  constructor({ materials, room, look, motor }: BodyParts, form: DrawerForm) {
    this.motor = motor
    this.materials = materials
    this.form = form
    this.tape = look.label.tape
    this.places = room.drawers
    this.slides = this.places.map(() => new Spring(0, 0.2, SLIDE))
    const [first] = this.places
    const parts = first ? form.build(first) : null
    const mesh = (geometry: BufferGeometry, material: Material) => {
      const created = new InstancedMesh(geometry, material, this.places.length)
      created.castShadow = true
      created.receiveShadow = true
      created.frustumCulled = false
      return created
    }
    this.rects = new InstancedBufferAttribute(new Float32Array(this.places.length * 4), 4)
    this.labels = parts?.label ?? { width: 1, height: 1 }
    this.cards = parts?.paper ? mesh(parts.paper, materials.indexCard) : null
    this.meshes = parts ? [mesh(parts.wood, form.front(materials)), mesh(parts.brass, materials.brass), ...(this.cards ? [this.cards] : [])] : []
    this.knobFront = Math.max(0, ...this.meshes.map(({ geometry }) => {
      geometry.computeBoundingBox()
      return geometry.boundingBox?.max.z ?? 0
    }))
    const [wood, brass] = this.meshes
    if (parts && wood && brass) {
      // The brass goes in and out with its drawer, so one drawing is enough for both shadows.
      setPlainShadow(brass, [...parts.brassShadow, coarseForm(parts.wood, SHADOW_CELL)])
      wood.castShadow = false
      wood.userData[SOLID] = true
    }
    const { colorOf } = form
    if (colorOf) this.places.forEach((_, index) => { this.meshes[0]?.setColorAt(index, new Color(colorOf(index, this.places.length))) })
    if (parts) {
      const { x, y, width, height, z = 0.35 } = parts.label
      const label = new PlaneGeometry(width, height).translate(x + width / 2, y + height / 2, z)
      label.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(this.places.length).fill(1), 1))
      label.setAttribute('pictureRect', this.rects)
      const labels = mesh(label, materials.drawerLabel)
      // A label lies flat on its drawer, so nobody sees its shadow.
      labels.castShadow = false
      labels.userData[SOLID] = true
      this.meshes.push(labels)
    }
    this.group.add(...this.meshes)
    this.hotspots = this.places.map(({ x, y, width, height }, index) => ({
      order: 0,
      box: new Box3(new Vector3(x, y, -8), new Vector3(x + width, y + height, 6)),
      onHover: (isHovered) => {
        this.hovered = isHovered ? index : null
        this.settle()
      },
    }))
    this.step(0)
  }

  /** Draws the labels: each drawer has a part of the alphabet. @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.sheet?.texture.dispose()
    const { count } = this
    const texts = this.places.map((_, index) => ({ ...this.labels, text: this.isBlank ? '' : this.form.textOf(index, count), tape: this.tape, size: tokens['size.label-text'] * (this.tape ? 1 : 0.9), font: this.tape ? ('font.label' as const) : ('font.typewriter' as const), lines: 1, isInkCentered: true }))
    this.sheet = new TextSheet(texts, density * SHARPNESS)
    texts.forEach((_, index) => this.rects.setXYZW(index, ...(this.sheet?.rectOf(index) ?? [0, 0, 1, 1])))
    this.rects.needsUpdate = true
    this.materials.drawerLabel.map = this.sheet.texture
    this.materials.drawerLabel.needsUpdate = true
  }

  /** The drawers of a friend have no letters, because they don't open. */
  setBlank(isBlank: boolean) {
    if (this.isBlank === isBlank) return
    this.isBlank = isBlank
    if (this.density > 0) this.print(this.density)
  }

  get count(): number {
    return this.places.length
  }

  /** Opens some drawers and closes the other ones. */
  open(indexes: readonly number[]) {
    const isNew = indexes.some((index) => !this.opened.has(index))
    if (!isNew && indexes.length === this.opened.size) return
    this.opened.clear()
    for (const index of indexes) this.opened.add(index)
    if (isNew) playSound('slide-out', { weight: 0.6 })
    else playSound('put-back', { weight: 0.5 })
    this.settle()
  }

  /** The drawer still slides back, also when it turns around next. */
  isClosing(index: number): boolean {
    return (this.slides[index]?.velocity ?? 0) < 0
  }

  /** How far a drawer still can slide out, in millimeters. */
  restOf(index: number): number {
    return OPEN_MM - (this.slides[index]?.value ?? 0)
  }

  /** The drawer with this space is open completely. */
  isOut({ x, top }: Pick<DrawerSpace, 'x' | 'top'>): boolean {
    const index = this.places.findIndex((place) => Math.abs(place.x + place.width / 2 - x) < 1 && Math.abs(place.y + place.height - top) < 1)
    return this.restOf(index) < 1
  }

  /** The free space of a drawer when it is open. */
  spaceOf(index: number): DrawerSpace {
    const { x, y, width, height } = this.places[index] ?? { x: 0, y: 0, width: 1, height: 1 }
    return { x: x + width / 2, back: OPEN_MM - this.form.frontMm - DRAWER_FREE_MM + CARD_MM, front: OPEN_MM - this.form.frontMm - 1, width: width - 14, bottom: y + 4, top: y + height }
  }

  private settle() {
    this.slides.forEach((slide, index) => {
      slide.aim(this.opened.has(index) ? OPEN_MM : index === this.hovered ? PEEK_MM : 0)
    })
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    const matrix = new Matrix4()
    this.places.forEach(({ x, y }, index) => {
      const slide = this.slides[index]
      if (!slide) return
      isMoving = slide.step(seconds) || isMoving
      matrix.makeTranslation(x, y, slide.value)
      for (const mesh of this.meshes) mesh.setMatrixAt(index, matrix)
      // The front of an open drawer is nearer to the reader.
      this.hotspots[index]?.box.max.setZ(slide.value + 6)
    })
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true
    if (this.cards) this.cards.visible = this.slides.some(({ value }) => value !== 0)
    this.onMove()
    return isMoving
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

export const createDrawers = (form: DrawerForm) => defineObject({
  create: (parts) => new CatalogDrawers(parts, form),
  update: (body, { catalog }) => {
    body.open(catalog.openDrawers)
  },
  describe: (body, { catalog }): ButtonItem[] =>
    (body?.hotspots ?? Array.from({ length: form.plain }, () => null)).map((hotspot, index, all) => ({
      role: 'button',
      name: `drawer-${String(index)}`,
      label: form.describe(index, all.length),
      isExpanded: catalog.cardDrawer === index,
      hotspot: () => hotspot,
      use: () => {
        catalog.toggle(index)
      },
    })),
})

export const drawers = createDrawers(OAK)
