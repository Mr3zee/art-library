import { Mesh, type MeshStandardMaterial } from 'three'
import { smooth } from '../books/pose.ts'
import { BENT, SOLID, type BentSheet } from '../solidMarks.ts'
import { curveAt, GUTTER, pageTint, PAPER_FINENESS, type BookSize } from '../objects/bookForms.ts'
import { LiveForm, type Patch, type Spot } from '../objects/LiveForm.ts'

const HALF_SHEET = 0.09
/** The fore edge is ahead of the fold by this part of the turn while the hand lifts it, and behind it while the leaf lies down. */
const LEAD = 0.125
const STEPS = 40
/** The words on the leaf bend in so many flat strips. */
export const STRIPS = 7
/** A page that stands has less light. The light on the pages in the hand is even, so the color of the leaf has it. */
const STANDING = 0.36
const THROUGH = 0.3
/** Beside the fold, the leaf comes up to the height of the papers below it on so many millimeters. */
const REST = 4

/** What is on both sides of a leaf. The page is the plane z = 0, and it looks to +Z. */
export interface LeafPapers {
  front: readonly Patch[]
  back: readonly Patch[]
  /** The wax on the papers. It has its own material. */
  seals?: { front: readonly Patch[]; back: readonly Patch[] }
  /** How high the papers on the two pages below the leaf are, in millimeters. */
  below: { left: number; right: number }
}

interface Place {
  x: number
  z: number
  angle: number
}

/** The leaf that turns: a sheet with the papers on both of its sides. It bends as a page in a hand does, and it never stretches. */
export class TurningLeaf {
  readonly mesh: Mesh
  private readonly form: LiveForm
  private readonly seals: LiveForm | null = null
  private readonly line: Place[] = Array.from({ length: STEPS + 1 }, () => ({ x: 0, z: 0, angle: 0 }))
  private depth = 0
  private readonly below: LeafPapers['below']
  private readonly width: number

  constructor({ width, height }: BookSize, { front, back, seals, below }: LeafPapers, material: MeshStandardMaterial, wax: MeshStandardMaterial | null = null) {
    this.width = width
    this.below = below
    this.bend(0, 0)
    const across = [0, 0.3, 0.9, 1.8, 3, GUTTER, ...Array.from({ length: Math.floor((width - 8) / 3) + 1 }, (_, index) => 8 + index * 3), width]
    const sheet = (side: number): Patch => ({
      columns: across.length, rows: 2, out: [0, 0, side],
      at: (column, row, spot) => { Object.assign(spot, { x: across[column], y: row * height, z: side * HALF_SHEET, tint: pageTint(across[column] ?? 0, 1) }) },
    })
    const edge = (y: number, out: number): Patch => ({
      columns: across.length, rows: 2, out: [0, out, 0],
      at: (column, row, spot) => { Object.assign(spot, { x: across[column], y, z: (row === 0 ? 1 : -1) * HALF_SHEET, tint: 0.85 }) },
    })
    const fore: Patch = { columns: 2, rows: 2, out: [1, 0, 0], at: (column, row, spot) => { Object.assign(spot, { x: width, y: column * height, z: (row === 0 ? 1 : -1) * HALF_SHEET, tint: 0.88 }) } }
    const flat = [
      ...[sheet(1), sheet(-1), edge(0, -1), edge(height, 1), fore].map((patch) => ({ patch, isBack: false })),
      ...front.map((patch) => ({ patch: raised(patch, HALF_SHEET), isBack: false })),
      ...back.map((patch) => ({ patch: raised(patch, HALF_SHEET), isBack: true })),
    ]
    this.form = new LiveForm(flat.map(({ patch, isBack }) => this.onLeaf(patch, isBack)), PAPER_FINENESS)
    this.mesh = new Mesh(this.form.geometry, material)
    // The leaf is so near to the pages that a shadow map draws steps and dashes on it. `STANDING` shows the shade on the leaf, and the address book
    // draws the shadow on the pages below.
    this.mesh.castShadow = false
    this.mesh.userData[SOLID] = true
    const drops = seals ? [...seals.front.map((patch) => ({ patch, isBack: false })), ...seals.back.map((patch) => ({ patch, isBack: true }))] : []
    if (wax && drops.length > 0) {
      this.seals = new LiveForm(drops.map(({ patch, isBack }) => this.onLeaf(raised(patch, HALF_SHEET), isBack)), PAPER_FINENESS)
      const mesh = new Mesh(this.seals.geometry, wax)
      mesh.castShadow = false
      mesh.userData[SOLID] = true
      this.mesh.add(mesh)
    }
    // Its papers bend with it, so the sheet alone has the form of the leaf.
    this.form.geometry.userData[BENT] = [{ start: 0, columns: across.length, rows: 2 }] satisfies BentSheet[]
  }

  /** @param isBack the patch is on a page at the left of the fold, and looks to the reader there */
  private onLeaf(patch: Patch, isBack: boolean): Patch {
    const [outX, outY, outZ] = patch.out
    return {
      ...patch,
      out: isBack ? [-outX, outY, -outZ] : patch.out,
      at: (column, row, spot) => {
        patch.at(column, row, spot)
        if (isBack) {
          spot.x = -spot.x
          spot.z = -spot.z
        }
        this.lay(spot)
      },
    }
  }

  /** Brings a point of the flat leaf to its place on the bent one. */
  private lay(spot: Spot) {
    const { x, z, angle } = this.at(spot.x)
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    spot.tint *= 1 - STANDING * sin ** 2
    spot.x = x - sin * spot.z
    spot.z = z + cos * spot.z
  }

  /** @param s millimeters from the fold along the leaf */
  private at(s: number): Place {
    const { line, width } = this
    const step = Math.max(0, Math.min(STEPS - 1, Math.floor((s / width) * STEPS)))
    const [from, to] = [line[step], line[step + 1]]
    if (!from || !to) return { x: s, z: 0, angle: 0 }
    const share = (s / width) * STEPS - step
    // A tab goes straight on from the edge.
    const mix = (key: keyof Place) => from[key] + (to[key] - from[key]) * (key === 'angle' ? Math.min(1, share) : share)
    const x = mix('x')
    // The leaf rests on the cards and on the pocket below it, and doesn't go through them.
    const rest = (x < 0 ? this.below.left : this.below.right) * smooth(0, REST, Math.abs(x))
    return { x, z: mix('z') + rest - this.depth * curveAt(Math.max(0, s)), angle: mix('angle') }
  }

  private bend(turn: number, depth: number) {
    this.depth = depth
    const lead = LEAD * Math.sin(2 * Math.PI * turn)
    const [root, tip] = [Math.PI * (turn - lead), Math.PI * (turn + lead)]
    let [x, z] = [0, 0]
    const long = this.width / STEPS
    this.line.forEach((place, index) => {
      const angle = root + (tip - root) * smooth(0, 1, index / STEPS)
      if (index > 0) {
        const middle = (angle + (this.line[index - 1]?.angle ?? angle)) / 2
        x += Math.cos(middle) * long
        z += Math.sin(middle) * long
      }
      Object.assign(place, { x, z, angle })
    })
  }

  /** @param turn from 0 on the right page to 1 on the left one. @param depth how deep the pages below it go into the fold */
  place(turn: number, depth: number) {
    this.bend(turn, depth)
    this.form.update()
    this.seals?.update()
    // Thin paper lets the light through, so a page that stands keeps the warm light of the lamp. Its brightness shows the bend, see `STANDING`.
    const normal = this.form.geometry.getAttribute('normal')
    for (let index = 0; index < normal.count; index++) {
      const [x, y, z] = [normal.getX(index) * THROUGH, normal.getY(index) * THROUGH, normal.getZ(index) * THROUGH + 1 - THROUGH]
      const length = Math.hypot(x, y, z) || 1
      normal.setXYZ(index, x / length, y / length, z / length)
    }
  }

  /** The places on a side where its strips of words begin and end, from the fold to the fore edge. */
  seams(isBack: boolean): { x: number; z: number }[] {
    return Array.from({ length: STRIPS + 1 }, (_, index) => {
      const spot = { x: (this.width * index) / STRIPS, y: 0, z: (isBack ? -1 : 1) * (HALF_SHEET + 0.3), tint: 1 }
      this.lay(spot)
      return spot
    })
  }

  /** The fore edge, for the shadow of the leaf. */
  get tip(): { x: number; z: number } {
    return this.at(this.width)
  }

  dispose() {
    this.mesh.removeFromParent()
    this.form.dispose()
    this.seals?.dispose()
  }
}

const raised = (patch: Patch, by: number): Patch => ({
  ...patch,
  at: (column, row, spot) => {
    patch.at(column, row, spot)
    spot.z += by
  },
})
