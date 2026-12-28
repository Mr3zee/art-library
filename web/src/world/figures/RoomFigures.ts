import { BufferAttribute, Color, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Vector2, type BufferGeometry, type MeshStandardMaterial } from 'three'
import figures from '../../design/figures.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { t } from '../../texts/texts.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { createSolidMaterial } from '../materials/solidMaterial.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { SLIP_REST, slipPose } from './slipFall.ts'
import { createPaper } from '../objects/paperSheet.ts'
import { TextSheet } from '../objects/TextSheet.ts'
import { roomName } from '../objects/WaySigns.ts'
import { buildFigure } from '../rooms/figures.ts'
import { SOLID } from '../solidMarks.ts'
import { paintFigures, printPart } from './figurePicture.ts'
import { BASE, FIGURE_PLACE, FIGURES, figureX, SHORT_STRIP, STRIP, TAG, type FigureName } from './figurePlan.ts'

/** A soft shadow on the desk: its middle, and its size. The lamp is at the upper left, so it goes a little to the right. */
const SHADES = [{ x: 5, z: -18, width: 176, depth: 104 }, { x: 2, z: -17, width: 160, depth: 88 }] as const
const WHITE = new Color(1, 1, 1)

interface FigureParts {
  wood: BufferGeometry[]
  brass: BufferGeometry[]
  painted: BufferGeometry[]
  slip: BufferGeometry
}

/**
 * The large figures of the rooms on the front desk: a bookcase for the books, and a cabinet with a projector for the films. They stand free on high dark
 * bases, so they stand out from the room behind them. The strip of paper with the question of the first choice leans at their bases.
 *
 * All figures together are four draw calls: the wood, the brass, the paint with the printed words, and the soft shadows. The strip is one more.
 *
 * It only shows them. It doesn't know which rooms the reader has.
 */
export class RoomFigures {
  readonly group = new Group()
  readonly strip = new Mesh()
  /** All painted and printed parts of the figures and of the sign on the desk. */
  readonly paint: MeshStandardMaterial
  private readonly wood: MeshStandardMaterial
  private readonly paper: MeshStandardMaterial
  readonly painted: Mesh
  private readonly brass: Mesh
  private readonly timber: InstancedMesh
  /** The parts of each figure around its own middle, and its slip "Not open yet". */
  private readonly forms: ReadonlyMap<FigureName, FigureParts>
  /** From the left to the right. */
  order: readonly FigureName[] = FIGURES
  private isOpen: (name: FigureName) => boolean = () => true
  /** The figures without a slip, as the mesh has them now. */
  private folded: string | null = null
  /** The slips that fall off. */
  private readonly falling: { mesh: Mesh; x: number; time: number }[] = []
  private sheet: TextSheet | null = null
  private isNarrow = false

  constructor({ deskWood, deskBrass, footShade, recipes }: Pick<SharedMaterials, 'deskWood' | 'deskBrass' | 'footShade' | 'recipes'>) {
    this.paint = createSolidMaterial({ roughness: tokens['material.wood.roughness'] }, { hasPictures: true, isOnDesk: true })
    // The wood of the desk. It is a material of its own, because three.js prepares a material again each time that it changes between a mesh and an instanced mesh.
    this.wood = createSolidMaterial(
      { map: deskWood.map, normalMap: deskWood.normalMap, normalScale: new Vector2().copy(deskWood.normalScale), roughness: deskWood.roughness },
      { hasRoots: true, wear: tokens['texture.wear.strength'], isOnDesk: true },
    )
    this.paper = recipes.paper(undefined, true)
    const places = FIGURES.map((_, index) => figureX(index, FIGURES.length, 0))
    const walnut = new Color(figures.walnut)
    this.forms = new Map(FIGURES.map((name, index) => {
      const { oak, walnut: dark, brass, painted } = buildFigure(name)
      const wood = [inColor(oak, WHITE), ...(dark ? [inColor(dark, walnut)] : [])]
      const slip = createPaper(TAG.width, TAG.height, printPart('closed'), { thickness: 0.3, seed: 7 + index }).rotateX(-TAG.lean).translate(TAG.x, BASE.height + TAG.height, TAG.z)
      return [name, { wood, brass: [brass], painted: [painted], slip }]
    }))
    this.painted = new Mesh(this.join('painted'), this.paint)
    this.foldSlips()
    this.brass = new Mesh(this.join('brass'), deskBrass)
    this.timber = createWood(this.join('wood'), this.wood)
    for (const mesh of [this.timber, this.brass, this.painted]) mesh.userData[SOLID] = true
    const planes = places.flatMap((x) => SHADES.map((shade, index) => new PlaneGeometry(shade.width, shade.depth).rotateX(-Math.PI / 2).translate(x + shade.x, 0.3 + index * 0.05, shade.z)))
    this.strip.material = this.paper
    this.strip.position.set(0, STRIP.height, STRIP.z)
    this.strip.rotation.x = -STRIP.lean
    this.strip.visible = false
    this.group.position.z = FIGURE_PLACE.z
    this.group.add(this.timber, this.brass, this.painted, new Mesh(joinGeometries(planes), footShade), this.strip)
    this.setMiddle(FIGURE_PLACE.x)
  }

  /** @param middle the place of the middle of all figures on the desk, from the card slot */
  setMiddle(middle: number) {
    this.group.position.x = middle
  }

  /** @param isOpen the reader has this room. The figure of another room has a slip that says it. */
  setOpen(isOpen: (name: FigureName) => boolean) {
    this.isOpen = isOpen
    this.foldSlips()
  }

  /** The slip falls off the figure of a room that opens. Call it before `setOpen`. */
  dropSlip(name: FigureName) {
    const form = this.forms.get(name)
    if (!form || this.isOpen(name)) return
    const { x, y, z } = SLIP_REST
    // It turns around its own middle, and the geometry already leans.
    const mesh = new Mesh(form.slip.clone().translate(-x, -y, -z).rotateX(TAG.lean), this.paint)
    this.falling.push({ mesh, x: figureX(this.order.indexOf(name), this.order.length, 0), time: 0 })
    this.group.add(mesh)
    this.stepSlips(0)
  }

  get isSlipFalling(): boolean {
    return this.falling.length > 0
  }

  /** @returns `false` when no slip falls */
  stepSlips(seconds: number): boolean {
    const whole = tokens[prefersReducedMotion() ? 'motion.shutter-fast' : 'motion.arrival'] / 1000
    for (const slip of [...this.falling]) {
      slip.time += seconds
      if (slip.time >= whole) {
        this.falling.splice(this.falling.indexOf(slip), 1)
        slip.mesh.removeFromParent()
        slip.mesh.geometry.dispose()
        continue
      }
      const { x, y, z, turn, swing } = slipPose(slip.time / whole)
      slip.mesh.position.set(slip.x + x, y, z)
      slip.mesh.rotation.set(turn, 0, swing)
    }
    return this.isSlipFalling
  }

  /** @param order from the left to the right, with each figure exactly once */
  arrange(order: readonly FigureName[]) {
    if (order.length !== FIGURES.length || order.every((name, index) => name === this.order[index])) return
    this.order = order
    this.renew(this.painted, 'painted')
    this.folded = null
    this.foldSlips()
    this.renew(this.brass, 'brass')
    this.renew(this.timber, 'wood')
  }

  /**
   * The slip of an open room is a point inside of its base. So a slip that comes or goes changes only its own points, and the graphics card
   * doesn't get all figures again in the middle of a motion.
   */
  private foldSlips() {
    const folded = this.order.filter(this.isOpen).join()
    if (this.folded === folded) return
    this.folded = folded
    const points = this.painted.geometry.getAttribute('position') as BufferAttribute
    let first = 0
    for (const [index, name] of this.order.entries()) {
      const form = this.forms.get(name)
      if (!form) continue
      const slip = form.slip.getAttribute('position')
      for (const { attributes } of form.painted) first += attributes.position?.count ?? 0
      const x = figureX(index, this.order.length, 0)
      const isOpen = this.isOpen(name)
      for (let point = 0; point < slip.count; point++) {
        if (isOpen) points.setXYZ(first + point, x, BASE.height / 2, TAG.z - BASE.height)
        else points.setXYZ(first + point, x + slip.getX(point), slip.getY(point), slip.getZ(point))
      }
      points.addUpdateRange(first * 3, slip.count * 3)
      first += slip.count
    }
    points.needsUpdate = true
  }

  private renew(mesh: Mesh, part: 'wood' | 'brass' | 'painted') {
    mesh.geometry.dispose()
    mesh.geometry = this.join(part)
  }

  /** The parts of one material of all figures at their places. */
  private join(part: 'wood' | 'brass' | 'painted'): BufferGeometry {
    const pieces = this.order.flatMap((name, index) => {
      const form = this.forms.get(name)
      if (!form) return []
      const x = figureX(index, this.order.length, 0)
      return [...form[part], ...(part === 'painted' ? [form.slip] : [])].map((geometry) => geometry.clone().translate(x, 0, 0))
    })
    const joined = joinGeometries(pieces)
    for (const piece of pieces) piece.dispose()
    return joined
  }

  get isPrinted(): boolean {
    return this.sheet !== null
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.paint.map?.dispose()
    this.paint.map = paintFigures({ books: roomName('books'), films: roomName('films'), closed: t('rooms.closed'), sign: t('rooms.sign') })
    this.paint.needsUpdate = true
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet([
      { width: STRIP.width, height: STRIP.height, foot: STRIP.foot, text: t('rooms.first.question'), size: 10.6, font: 'font.label', lines: 1, below: { text: t('rooms.first.later'), size: 7.4, lines: 1 } },
      { width: SHORT_STRIP.width, height: SHORT_STRIP.height, foot: SHORT_STRIP.foot, text: t('rooms.first.question'), size: 8.6, font: 'font.label', lines: 2 },
    ], density * 2)
    this.paper.map = this.sheet.texture
    this.paper.needsUpdate = true
    this.buildStrip()
  }

  /** The desk is out of the view, so the graphics card needs none of these pictures. The next frame with the figures loads them again. */
  release() {
    this.paint.map?.dispose()
    this.sheet?.texture.dispose()
  }

  /** @param isNarrow the window shows one figure at a time */
  setNarrow(isNarrow: boolean) {
    if (this.isNarrow === isNarrow) return
    this.isNarrow = isNarrow
    this.buildStrip()
  }

  private buildStrip() {
    const { sheet } = this
    if (!sheet) return
    this.strip.geometry.dispose()
    if (!this.isNarrow) {
      this.strip.geometry = createPaper(STRIP.width, STRIP.height, sheet.rectOf(0), { thickness: 0.4, seed: 5 })
      return
    }
    const strips = FIGURES.map((_, index) => createPaper(SHORT_STRIP.width, SHORT_STRIP.height, sheet.rectOf(1), { thickness: 0.4, seed: 5 + index }).translate(figureX(index, FIGURES.length, 0), 0, 0))
    this.strip.geometry = joinGeometries(strips)
    for (const strip of strips) strip.dispose()
  }

  dispose() {
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
      if (object instanceof InstancedMesh) object.dispose()
    })
    for (const { wood, brass, painted, slip } of this.forms.values()) for (const geometry of [...wood, ...brass, ...painted, slip]) geometry.dispose()
    this.paint.map?.dispose()
    this.sheet?.texture.dispose()
    for (const material of [this.paint, this.wood, this.paper]) material.dispose()
  }
}

/** Gives each point of a wooden part the color of its wood, see `createWood`. */
function inColor(geometry: BufferGeometry, { r, g, b }: Color): BufferGeometry {
  const { count } = geometry.getAttribute('position')
  return geometry.setAttribute('instanceColor', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => [r, g, b]).flat()), 3))
}

/**
 * Wooden parts of different colors as one draw call. The shader of the solid things takes a color only from an instanced mesh. So this is one with a single
 * instance, and three.js takes the attribute `instanceColor` of the geometry before the color of the instance.
 */
function createWood(geometry: BufferGeometry, material: MeshStandardMaterial): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, 1)
  mesh.setMatrixAt(0, new Matrix4())
  mesh.setColorAt(0, WHITE)
  return mesh
}
