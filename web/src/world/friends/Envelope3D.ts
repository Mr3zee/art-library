import { Group, Mesh, PlaneGeometry, Vector3, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Materials } from '../materials/materials.ts'
import { smooth } from '../books/pose.ts'
import { AJAR, bendOf, layFlap, MOUTH, PAPER_TINT, pointAt, type EnvelopeStyle } from '../objects/envelopeForm.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import type { Point } from '../papers/cutOut.ts'
import { SOLID } from '../solids.ts'
import type { Motor } from '../springs.ts'
import { cutPaper, TornCard3D, type HalfPlace, type Layer } from './TornCard3D.ts'

/** The envelope is larger than its sheet by this at each side, in units of the sheet. */
export const MARGIN = 3.4
/**
 * The motion in seconds. The flap opens, and just before it lies behind the sheet, the hand lets the envelope go. The envelope falls faster and faster
 * until it is below the window, and the sheet stays. On its way back, the envelope comes up fast and slows down around the sheet.
 */
const FLAP = (tokens['motion.open'] / 1000) * 0.62
const FALL = (tokens['motion.open'] / 1000) * 0.66
const LETS_GO = FLAP * 0.9
const WHOLE_WAY = LETS_GO + FALL
/** The letter has all the light of the pages after this part of its way. It is in front of the rack then, see `fromWall`. */
const NEAR = 0.25
/** The time at which `smooth` gives `AJAR`. */
const AT_AJAR = FLAP * 0.2444
/** The inner side has a darker lining, and the strip of the gum at the edge of the flap is bare. */
const TINT = { lining: 0.72, gum: 0.95 }
const GUM = 0.9
const WHOLE: readonly Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** The places along an edge. They are close at the middle, where it is round. Between them, no corner shows while the flap turns. */
const PLACES = [0.005, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.34, 0.38, 0.41, 0.435, 0.455, 0.47, 0.485, 0.5, 0.515, 0.53, 0.545, 0.565, 0.59, 0.62, 0.66, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.995]
const flapOf = ({ flap, tip }: EnvelopeStyle, out: number): Point[] => {
  const edge = PLACES.map((x) => ({ x, y: 0.005 + (flap + out) * pointAt(x, tip) }))
  return edge.reverse()
}
const pocketOf = (down: number): Point[] => [{ x: 0, y: down }, { x: 0.46, y: MOUTH * 0.95 + down }, { x: 0.5, y: MOUTH + down }, { x: 0.54, y: MOUTH * 0.95 + down }, { x: 1, y: down }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** The edges of the lower flap, from each lower corner to the middle. @param below how far the lines are below the edge, in parts of the height */
const seamsOf = (from: number, to: number): Point[][] => [0, 1].map((x) => {
  const y = (at: number) => 0.995 - 0.53 * at
  const inside = Math.abs(x - 0.485)
  const line = [{ x, y: y(0) - from }, { x: inside, y: y(1) - from }, { x: inside, y: y(1) - to }, { x, y: y(0) - to }]
  return x === 0 ? line.reverse() : line
})
/** The front of the body: the lower flap lies over the ones of the sides, so its edge has a shadow above it. */
const seamLayers = (tint: number): Layer[] => [[0, 0.02, 0.9], [0, 0.011, 0.8], [-0.004, 0, 1.06]].flatMap(([from = 0, to = 0, light = 1]) => seamsOf(from, to).map((outline, index) => ({ outline, tint: tint * light, z: 0.03 + 0.02 * (light === 0.9 ? 0 : 1) + 0.001 * index })))
/** The soft shadow of a sheet on the one below it, from its outer edge to its inner one. */
const SHADOW = [[0.03, 0.9], [0.021, 0.8], [0.012, 0.66]] as const
/** A shut envelope. Its halves look the same as the whole one. */
const layersOf = (style: EnvelopeStyle): Layer[] => {
  const body = PAPER_TINT.body * style.tint
  return [
    { outline: null, tint: body, z: 0 },
    ...seamLayers(body),
    ...SHADOW.map(([out, light], index) => ({ outline: flapOf(style, out), tint: body * light, z: 0.12 + 0.03 * index })),
    { outline: flapOf(style, 0), tint: PAPER_TINT.flap * style.tint, z: 0.3 },
  ]
}

/** The sheet was folded one time, so a soft crease goes over its middle: it is dark where the paper goes in, and light where it comes out again. */
const CREASE = [[-2.6, 1], [-1.1, 0.975], [-0.35, 0.93], [0, 0.86], [0.3, 1.05], [1, 1.025], [2.4, 1]] as const
const creaseOf = (width: number, height: number) => new LiveForm([{
  columns: 2, rows: CREASE.length, out: [0, 0, 1],
  at: (column, row, spot) => {
    const [y, tint] = CREASE[row] ?? CREASE[0]
    Object.assign(spot, { x: (column - 0.5) * width, y: y + height * 0.02, z: 0.03, tint })
  },
}]).geometry

interface EnvelopeParts {
  materials: Materials
  motor: Motor
  /** The size of the sheet in units. */
  width: number
  height: number
  style: EnvelopeStyle
  seed: number
  /** Nobody opened it yet, so its flap is shut. */
  isSealed: boolean
  /** How far the envelope goes until it is below the window, in units. */
  depth: () => number
  /** The part of the sheet that the reader sees, as a `clip-path` in units from its upper left corner. `null` is all of it. */
  onShow: (outline: readonly Point[] | null) => void
  /** The place of a point of the room on the sheet, as the reader sees it, in units from its upper left corner. */
  onSheet: (point: Vector3) => Point
}

/** An envelope with a sheet in it. The flap opens, and the envelope goes down and leaves the sheet in front of the reader. */
export class Envelope3D {
  readonly parts: Object3D[]
  readonly torn: TornCard3D
  private readonly spec: EnvelopeParts
  private readonly envelope = new Group()
  private readonly flap: LiveForm
  private readonly flapMesh: Mesh
  /** The turn of the flap at its fold and at its end, in radians. */
  private bent = bendOf(0)
  private readonly sheet: Mesh
  private readonly shade: Mesh
  private readonly crop: SheetCrop
  /** The time of the motion, from 0 for a shut envelope. */
  private readonly open: { now: number; target: number }
  private onEnd: (() => void) | null = null
  private readonly size

  constructor(spec: EnvelopeParts) {
    this.spec = spec
    const { materials, motor, width, height, seed, style } = spec
    const size = { width: width + 2 * MARGIN, height: height + 2 * MARGIN }
    this.size = size
    this.open = { now: spec.isSealed ? 0 : AT_AJAR, target: 0 }
    const piece = (outline: readonly Point[], tint: number, z: number) => cutPaper(outline, size.width, size.height, tint, z)
    const mesh = (geometry: Mesh['geometry']) => {
      const made = new Mesh(geometry, materials.letter)
      made.receiveShadow = true
      made.userData[SOLID] = true
      return made
    }
    const [flat, crease] = [cutPaper(WHOLE, width, height, 1), creaseOf(width, height)]
    this.sheet = mesh(joinGeometries([flat, crease]))
    for (const part of [flat, crease]) part.dispose()
    this.crop = new SheetCrop(this.sheet.geometry)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.7), materials.shade)
    const body = PAPER_TINT.body * style.tint
    // The lining is darker below the mouth, where less light comes in.
    const lining = [piece(WHOLE, body * 0.7, -0.5).scale(1 + 0.3 / size.width, 1 + 0.3 / size.height, 1), piece(WHOLE, TINT.lining * style.tint, -0.4), piece([{ x: 0, y: MOUTH * 0.3 }, { x: 1, y: MOUTH * 0.3 }, { x: 1, y: 1 }, { x: 0, y: 1 }], TINT.lining * style.tint * 0.86, -0.38)]
    const back = mesh(joinGeometries(lining))
    // The bright cut edge at the opening shows the thickness of the paper, and the sheet goes in behind it.
    const pocket = [piece(pocketOf(-0.004), body * 0.66, 0.38), piece(pocketOf(0), body * 1.08, 0.44), piece(pocketOf(0.006), body, 0.5), ...seamLayers(body).map(({ outline, tint, z }) => piece(outline ?? WHOLE, tint, 0.5 + z))]
    const front = mesh(joinGeometries(pocket))
    for (const layer of [...lining, ...pocket]) layer.dispose()
    this.flap = this.buildFlap()
    const flap = mesh(this.flap.geometry)
    // The other parts have one side, so they throw no shadow on the room. The flap has two, and its shadow alone would go over the wall as a triangle.
    flap.castShadow = false
    flap.position.set(0, size.height / 2, 0)
    this.envelope.add(back, front, flap)
    this.flapMesh = flap
    this.torn = new TornCard3D(materials, motor, size.width, size.height, seed, layersOf(style))
    for (const part of this.torn.parts) part.visible = false
    this.parts = [this.shade, this.sheet, this.envelope, ...this.torn.parts]
    this.place()
  }

  /** The sheet goes into the slits of a page, and only this upper part of it is out, from 0 to 1. */
  peek(share: number) {
    const { height } = this.spec
    this.crop.show((0.5 - share) * height, Infinity)
    this.shade.scale.y = share
    this.shade.position.y = (height * (1 - share)) / 2
  }

  /** The flap hangs from its fold at y = 0. It has two sides, and it bends while a finger lifts its end. */
  private buildFlap(): LiveForm {
    const { size: { width, height }, spec: { style } } = this
    const rows = 11
    const lay = (down: number) => layFlap(this.bent, down, height * style.flap)
    const side = (out: number, reach: (long: number) => readonly [number, number], tint: number, over: number, count = rows): Patch => ({
      columns: PLACES.length, rows: count, out: [0, 0, out],
      at: (column, row, spot) => {
        const x = PLACES[column] ?? 0
        const [from, to] = reach(height * style.flap * pointAt(x, style.tip))
        const { y, z, angle } = lay(from + (to - from) * (row / (count - 1)))
        Object.assign(spot, { x: (x - 0.5) * width, y: y + Math.sin(angle) * over * out, z: z + Math.cos(angle) * over * out, tint: tint * style.tint * (1 - 0.34 * Math.sin(angle) ** 2) })
      },
    })
    return new LiveForm([
      ...SHADOW.map(([out, light], index) => side(1, (long): [number, number] => [Math.max(0, long - 1), long + (long > 0.4 ? out * height * Math.max(0, 1 - this.bent.end / 1.1) : 0)], PAPER_TINT.body * light, -0.2 + 0.03 * index, 2)),
      side(1, (long) => [0, long], PAPER_TINT.flap, 0.08),
      // The cut edge catches the light, so the flap has an outline in each place of its turn.
      side(1, (long) => [Math.max(0, long - 0.35), long], PAPER_TINT.flap * 1.12, 0.14, 2),
      side(-1, (long) => [0, long], TINT.gum, 0.04),
      side(-1, (long) => [0, Math.max(0, long - GUM)], TINT.lining, 0.18),
    ])
  }

  /** The letter takes the light of the pages on its way out of the rack. @param share from 0 in the rack to 1 in front of the reader */
  comeNear(share: number) {
    // It leaves the patch of moonlight on the rack at once, so its own light comes early. Otherwise it would get darker first.
    this.spec.materials.setLetterInHand(smooth(0, NEAR, share))
  }

  /** The sheet comes out. */
  unfold() {
    this.onEnd = null
    this.open.target = WHOLE_WAY
    this.spec.motor.start(this.step)
  }

  /** The sheet goes in. @param isForTear the hand presses the flap flat, and in the other case it stays a little open */
  fold(isForTear: boolean, onEnd: () => void) {
    this.onEnd = onEnd
    this.open.target = isForTear ? 0 : AT_AJAR
    this.spec.motor.start(this.step)
  }

  /** Tears the shut envelope with its sheet. */
  tear(onHalves: (left: HalfPlace) => void, onGone: () => void) {
    for (const part of [this.shade, this.sheet, this.envelope]) part.visible = false
    for (const part of this.torn.parts) part.visible = true
    this.torn.tear(this.spec.depth(), onHalves, onGone)
  }

  /** For the tests: from 0 for a shut envelope to 1 for a sheet without its envelope. */
  get openness(): number {
    return this.open.now / WHOLE_WAY
  }

  private readonly step = (seconds: number): boolean => {
    const { open } = this
    const left = open.target - open.now
    open.now = prefersReducedMotion() || Math.abs(left) <= seconds ? open.target : open.now + Math.sign(left) * seconds
    this.place()
    if (open.now !== open.target) return true
    const { onEnd } = this
    this.onEnd = null
    onEnd?.()
    return false
  }

  private place() {
    const { now } = this.open
    const isOut = now === WHOLE_WAY
    const turn = smooth(0, FLAP, now)
    // A thing that falls has twice the way of its first half in its second one, and more.
    const down = Math.max(0, (now - LETS_GO) / FALL) ** 2 * this.spec.depth()
    this.envelope.position.y = -down
    this.envelope.visible = !isOut
    // The finger lifts the end of the flap, and its fold follows. A flat flap lies on the envelope, and an open one is behind the sheet.
    this.bent = bendOf(turn)
    this.flap.update()
    this.flapMesh.position.z = 0.75 - 0.95 * turn
    const { width, height } = this.size
    const x = (share: number) => share * width - MARGIN
    const y = (share: number) => share * height - MARGIN + down
    const middle = { x: x(0.5), y: y(MOUTH) }
    if (isOut) this.spec.onShow(null)
    else if (turn <= AJAR) this.spec.onShow([])
    else if (turn < 1) {
      // The words end at the edge of the flap and at the edge of the opening.
      const edge = this.flapEdge().map((point) => {
        const across = Math.max(x(0), Math.min(x(1), point.x))
        const mouth = y(0) + (middle.y - y(0)) * (1 - Math.abs(across - middle.x) / (middle.x - x(0)))
        return { x: across, y: Math.max(y(0), Math.min(mouth, point.y)) }
      })
      this.spec.onShow([...edge, middle])
    } else this.spec.onShow([{ x: x(0), y: -MARGIN }, { x: x(1), y: -MARGIN }, { x: x(1), y: y(0) }, middle, { x: x(0), y: y(0) }])
  }

  /** The lowest points of the flap as the reader sees it, from left to right. A flap that stands off the envelope looks larger than a flat one. */
  private flapEdge(): Point[] {
    const { size: { width, height }, spec: { style, onSheet }, flapMesh } = this
    const long = height * style.flap
    flapMesh.updateWorldMatrix(true, false)
    return PLACES.map((x) => {
      const points = [0, 0.4, 0.7, 1].map((share) => {
        const { y, z } = layFlap(this.bent, long * pointAt(x, style.tip) * share, long)
        return onSheet(flapMesh.localToWorld(new Vector3((x - 0.5) * width, y, z)))
      })
      return points.reduce((lowest, point) => (point.y > lowest.y ? point : lowest))
    })
  }

  dispose() {
    this.spec.motor.stop(this.step)
    this.torn.dispose()
    for (const part of [this.shade, this.sheet, this.envelope]) part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}
