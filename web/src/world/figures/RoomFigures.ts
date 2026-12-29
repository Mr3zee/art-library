import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Vector2, type Material, type MeshStandardMaterial } from 'three'
import figures from '../../design/figures.colors.json' with { type: 'json' }
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { t } from '../../texts/texts.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { createSolidMaterial, dropPicture } from '../materials/solidMaterial.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { SLIP_REST, slipPose } from './slipFall.ts'
import { createPaper } from '../objects/paperSheet.ts'
import { TextSheet, type PaperText } from '../objects/TextSheet.ts'
import { roomName } from '../objects/WaySigns.ts'
import { buildFigure } from '../rooms/figures.ts'
import { SOLID } from '../solidMarks.ts'
import type { SolidPart } from '../objects/SolidBuilder.ts'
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
 * All figures together are four draw calls: the wood, the brass, the paint with the printed words, and the soft shadows. The strip is one more. While a figure
 * goes to another place, each figure is drawn apart from the same buffers, so the graphics card gets nothing again. This stays so until the reader leaves the desk.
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
  private readonly shade: Mesh
  /** For each mesh of all figures: where the points and the corners of each figure are in it. */
  private readonly shares = new Map<Mesh, Share[]>()
  /** Each figure as a thing of its own, from the left to the right as in `order`. They are there after the first move. */
  private apart: Group[] = []
  /** The parts of each figure around its own middle, and its slip "Not open yet". */
  private readonly forms: ReadonlyMap<FigureName, FigureParts>
  /** From the left to the right, as the figures are in the meshes. */
  order: readonly FigureName[] = FIGURES
  private isOpen: (name: FigureName) => boolean = () => true
  /** The figures without a slip, as the mesh has them now. */
  private folded: string | null = null
  /** The slips that fall off. */
  private readonly falling: { mesh: Mesh; x: number; time: number }[] = []
  private sheet: TextSheet | null = null
  /** A password link just set a password, and the strip under the question says it. */
  private isPasswordSet = false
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
    this.painted = new Mesh(new BufferGeometry(), this.paint)
    this.brass = new Mesh(new BufferGeometry(), deskBrass)
    this.timber = createWood(new BufferGeometry(), this.wood)
    this.build()
    for (const mesh of [this.timber, this.brass, this.painted]) mesh.userData[SOLID] = true
    const planes = places.flatMap((x) => SHADES.map((shade, index) => new PlaneGeometry(shade.width, shade.depth).rotateX(-Math.PI / 2).translate(x + shade.x, 0.3 + index * 0.05, shade.z)))
    this.strip.material = this.paper
    this.strip.position.set(0, STRIP.height, STRIP.z)
    this.strip.rotation.x = -STRIP.lean
    this.strip.visible = false
    this.group.position.z = FIGURE_PLACE.z
    this.shade = new Mesh(joinGeometries(planes), footShade)
    this.shares.set(this.shade, sharesOf(FIGURES.map((_, index) => planes.slice(index * SHADES.length, (index + 1) * SHADES.length))))
    this.group.add(this.timber, this.brass, this.painted, this.shade, this.strip)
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

  /** The slip falls off the figure of a room that opens. With the calm setting, it is gone at once. Call it before `setOpen`. */
  dropSlip(name: FigureName) {
    const form = this.forms.get(name)
    if (!form || this.isOpen(name)) return
    const { x, y, z } = SLIP_REST
    // It turns around its own middle, and the geometry already leans.
    const mesh = new Mesh(form.slip.clone().translate(-x, -y, -z).rotateX(TAG.lean), this.paint)
    const index = this.order.indexOf(name)
    this.falling.push({ mesh, x: figureX(index, this.order.length, 0) + (this.apart[index]?.position.x ?? 0), time: 0 })
    this.group.add(mesh)
    this.stepSlips(0)
  }

  get isSlipFalling(): boolean {
    return this.falling.length > 0
  }

  /** @returns `false` when no slip falls */
  stepSlips(seconds: number): boolean {
    const whole = prefersReducedMotion() ? 0 : tokens['motion.arrival'] / 1000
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

  /**
   * Builds all figures again at their places. Call it only while nobody sees them, because the graphics card gets all points again.
   *
   * @param order from the left to the right, with each figure exactly once
   */
  arrange(order: readonly FigureName[]) {
    if (order.length !== FIGURES.length || order.every((name, index) => name === this.order[index])) return
    this.order = order
    this.removeApart()
    this.build()
  }

  private build() {
    this.renew(this.painted, 'painted')
    this.folded = null
    this.foldSlips()
    this.renew(this.brass, 'brass')
    this.renew(this.timber, 'wood')
  }

  /** @param placeOf where a figure is now, from the middle of all of them. `z` is the way to the front */
  place(placeOf: (name: FigureName) => { x: number; z: number }) {
    const ways = this.order.map((name, index) => {
      const { x, z } = placeOf(name)
      return { x: x - figureX(index, this.order.length, 0), z }
    })
    const isApart = ways.some(({ x, z }) => x !== 0 || z !== 0)
    if (isApart && this.apart.length === 0) this.takeApart()
    for (const [index, { x, z }] of ways.entries()) this.apart[index]?.position.set(x, 0, z)
    for (const each of this.apart) each.visible = isApart
    for (const mesh of this.shares.keys()) mesh.visible = !isApart
  }

  private takeApart() {
    this.apart = this.order.map((_, index) => {
      const figure = new Group()
      for (const [mesh, shares] of this.shares) {
        const share = shares[index]
        if (!share) continue
        const geometry = shareOf(mesh.geometry, share)
        const part = mesh === this.timber ? createWood(geometry, this.wood) : new Mesh(geometry, mesh.material as Material)
        part.renderOrder = mesh.renderOrder
        if (mesh.userData[SOLID] === true) part.userData[SOLID] = true
        figure.add(part)
      }
      return figure
    })
    this.group.add(...this.apart)
  }

  /** The buffers go away with the meshes of all figures, so call it only before a new `build`. */
  private removeApart() {
    for (const figure of this.apart) {
      figure.removeFromParent()
      disposeAll(figure)
    }
    this.apart = []
    for (const mesh of this.shares.keys()) mesh.visible = true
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

  /** Gives a mesh the parts of one material of all figures at their places. */
  private renew(mesh: Mesh, part: 'wood' | 'brass' | 'painted') {
    const pieces = this.order.map((name, index) => {
      const form = this.forms.get(name)
      if (!form) return []
      const x = figureX(index, this.order.length, 0)
      return [...form[part], ...(part === 'painted' ? [form.slip] : [])].map((geometry) => geometry.clone().translate(x, 0, 0))
    })
    mesh.geometry.dispose()
    mesh.geometry = joinGeometries(pieces.flat())
    this.shares.set(mesh, sharesOf(pieces))
    for (const piece of pieces.flat()) piece.dispose()
  }

  get isPrinted(): boolean {
    return this.sheet !== null
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    dropPicture(this.paint)
    this.paint.map = paintFigures({ books: roomName('books'), films: roomName('films'), closed: t('rooms.closed'), sign: t('rooms.sign') })
    this.paint.needsUpdate = true
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet([
      this.wideStrip(),
      { width: SHORT_STRIP.width, height: SHORT_STRIP.height, foot: SHORT_STRIP.foot, text: t('rooms.first.question'), size: 8.6, font: 'font.label', lines: 2 },
    ], density * 2)
    this.paper.map = this.sheet.texture
    this.paper.needsUpdate = true
    this.buildStrip()
  }

  /** The strip of a narrow window has no line for this. */
  sayPasswordSet(isPasswordSet: boolean) {
    if (this.isPasswordSet === isPasswordSet) return
    this.isPasswordSet = isPasswordSet
    if (!this.sheet?.write(0, this.wideStrip())) return
    this.sheet.texture.needsUpdate = true
  }

  /** For the tests: the words on the strips with the question. */
  get stripTexts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  private wideStrip(): PaperText {
    const below = { text: this.isPasswordSet ? t('desk.link.set') : t('rooms.first.later'), size: 7.4, lines: 1 }
    return { width: STRIP.width, height: STRIP.height, foot: STRIP.foot, text: t('rooms.first.question'), size: 10.6, font: 'font.label', lines: 1, below }
  }

  /** The desk is out of the view, so the graphics card needs none of these pictures. The next frame with the figures loads them again. */
  release() {
    dropPicture(this.paint)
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
    disposeAll(this.group)
    for (const { wood, brass, painted, slip } of this.forms.values()) for (const geometry of [...wood, ...brass, ...painted, slip]) geometry.dispose()
    dropPicture(this.paint)
    this.sheet?.texture.dispose()
    for (const material of [this.paint, this.wood, this.paper]) material.dispose()
  }
}

/** The points and the corners of one figure in a mesh with all figures. */
interface Share {
  points: { start: number; end: number }
  corners: { start: number; count: number }
}

/** @param pieces the parts of each figure, in the order in which `joinGeometries` gets them */
function sharesOf(pieces: readonly (readonly BufferGeometry[])[]): Share[] {
  let [point, corner] = [0, 0]
  return pieces.map((parts) => {
    const [start, first] = [point, corner]
    for (const part of parts) {
      const { count } = part.getAttribute('position')
      point += count
      corner += part.index?.count ?? count
    }
    return { points: { start, end: point }, corners: { start: first, count: corner - first } }
  })
}

/** One figure from the buffers of all figures. */
function shareOf(whole: BufferGeometry, { points, corners }: Share): BufferGeometry {
  const share = new BufferGeometry()
  for (const [name, attribute] of Object.entries(whole.attributes)) share.setAttribute(name, attribute)
  share.setIndex(whole.index)
  share.setDrawRange(corners.start, corners.count)
  // The collision check looks at the points of these parts.
  share.userData['parts'] = (whole.userData['parts'] as SolidPart[]).filter(({ start }) => start >= points.start && start < points.end)
  return share
}

function disposeAll(group: Group) {
  group.traverse((object) => {
    if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    if (object instanceof InstancedMesh) object.dispose()
  })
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
