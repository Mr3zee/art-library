import { Box3, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Vector3, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Materials } from '../materials/materials.ts'
import { Spring, type Motor } from '../springs.ts'
import { buildDrawer, drawersOf, type DrawerPlace } from './furniture.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem, type Hotspot } from './RoomObject.ts'
import { TextSheet } from './TextSheet.ts'

const OPEN_MM = 86
const PEEK_MM = 5
const SLIDE = { ...tokens['motion.travel'], duration: tokens['motion.turn'] / 1000 }
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** The drawers of the card catalog. A drawer slides out with its index cards. */
export class CatalogDrawers implements Body {
  readonly group = new Group()
  readonly hotspots: Hotspot[]
  private readonly places: DrawerPlace[]
  private readonly slides: Spring[]
  private readonly meshes: InstancedMesh[]
  private readonly motor: Motor
  private readonly rects: InstancedBufferAttribute
  private readonly labels: { width: number; height: number }
  private readonly materials: Materials
  private sheet: TextSheet | null = null
  private openIndex: number | null = null
  private hovered: number | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.materials = materials
    this.places = drawersOf(room, tokens)
    this.slides = this.places.map(() => new Spring(0, 0.2, SLIDE))
    const [first] = this.places
    const parts = first ? buildDrawer(first, tokens) : null
    const mesh = (geometry: BufferGeometry, material: Material) => {
      const created = new InstancedMesh(geometry, material, this.places.length)
      created.castShadow = true
      created.receiveShadow = true
      created.frustumCulled = false
      return created
    }
    this.rects = new InstancedBufferAttribute(new Float32Array(this.places.length * 4), 4)
    this.labels = parts?.label ?? { width: 1, height: 1 }
    this.meshes = parts ? [mesh(parts.wood, materials.wood), mesh(parts.brass, materials.brass), mesh(parts.paper, materials.indexCard)] : []
    if (parts) {
      const { x, y, width, height } = parts.label
      const label = new PlaneGeometry(width, height).translate(x + width / 2, y + height / 2, 0.35)
      label.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(this.places.length).fill(1), 1))
      label.setAttribute('pictureRect', this.rects)
      this.meshes.push(mesh(label, materials.drawerLabel))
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
    this.sheet?.texture.dispose()
    const { count } = this
    const letter = (share: number) => LETTERS[Math.min(LETTERS.length - 1, Math.floor(share * LETTERS.length))] ?? ''
    const texts = this.places.map((_, index) => {
      const [first, last] = [letter(index / count), letter((index + 1) / count - 1 / LETTERS.length)]
      return { ...this.labels, text: first === last ? first : `${first} – ${last}`, size: tokens['size.label-text'] * 0.9, font: 'font.typewriter' as const, lines: 1 }
    })
    this.sheet = new TextSheet(texts, density)
    texts.forEach((_, index) => this.rects.setXYZW(index, ...(this.sheet?.rectOf(index) ?? [0, 0, 1, 1])))
    this.rects.needsUpdate = true
    this.materials.drawerLabel.map = this.sheet.texture
    this.materials.drawerLabel.needsUpdate = true
  }

  get count(): number {
    return this.places.length
  }

  /** Opens a drawer and closes the other one. The open drawer closes. */
  toggle(index: number) {
    this.openIndex = this.openIndex === index ? null : index
    this.settle()
  }

  isOpen(index: number): boolean {
    return this.openIndex === index
  }

  private settle() {
    this.slides.forEach((slide, index) => {
      slide.aim(index === this.openIndex ? OPEN_MM : index === this.hovered ? PEEK_MM : 0)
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
    })
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true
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

export const drawers = defineObject({
  create: (parts) => new CatalogDrawers(parts),
  describe: (body, { refresh }): ButtonItem[] =>
    (body?.hotspots ?? []).map((hotspot, index) => ({
      role: 'button',
      name: `drawer-${String(index)}`,
      label: `Card catalog, drawer ${String(index + 1)}`,
      isExpanded: body?.isOpen(index) === true,
      hotspot: () => hotspot,
      use: () => {
        body?.toggle(index)
        playSound('slide-out', { weight: 0.6 })
        refresh()
      },
    })),
})
