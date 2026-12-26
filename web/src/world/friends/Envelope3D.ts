import { Group, Mesh, PlaneGeometry, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { smooth } from '../books/pose.ts'
import { PAPER_TINT, pointAt, type EnvelopeStyle } from '../objects/envelopeForm.ts'
import { LiveForm, type Patch } from '../objects/LiveForm.ts'
import { ENVELOPE } from '../objects/plans.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import type { Point } from '../papers/cutOut.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { cutPaper, TornCard3D, type HalfPlace, type Layer } from './TornCard3D.ts'

/** The envelope is larger than its sheet by this at each side, in units of the sheet. */
export const MARGIN = 3.4
/** The opening for the sheet goes down to this part of the height in the middle. The flap covers it. */
const MOUTH = ENVELOPE.flap - 0.12
/** The flap opens in this part of the motion. Then the envelope goes down, and the sheet stays. */
const FLAP = 0.4
const SHUT = 0.01
const OPEN = { duration: (tokens['motion.open'] / 1000) * 1.5, bounce: 0 }
/** The inner side has a darker lining, and the strip of the gum at the edge of the flap is bare. */
const TINT = { lining: 0.72, gum: 0.95 }
const GUM = 0.9
const WHOLE: readonly Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** The places along an edge, close at the middle, where it is round. */
const PLACES = [0.005, 0.2, 0.36, 0.42, 0.45, 0.47, 0.485, 0.5, 0.515, 0.53, 0.55, 0.58, 0.64, 0.8, 0.995]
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

interface EnvelopeParts {
  materials: Materials
  motor: Motor
  /** The size of the sheet in units. */
  width: number
  height: number
  style: EnvelopeStyle
  seed: number
  /** How far the envelope goes until it is below the window, in units. */
  depth: () => number
  /** The part of the sheet that the reader sees, as a `clip-path` in units from its upper left corner. `null` is all of it. */
  onShow: (outline: readonly Point[] | null) => void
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
  private readonly bent = { fold: 0, end: 0 }
  private readonly sheet: Mesh
  private readonly shade: Mesh
  private readonly crop: SheetCrop
  private readonly open = new Spring(0, 0.002, OPEN)
  private onEnd: (() => void) | null = null
  private readonly size

  constructor(spec: EnvelopeParts) {
    this.spec = spec
    const { materials, motor, width, height, seed, style } = spec
    const size = { width: width + 2 * MARGIN, height: height + 2 * MARGIN }
    this.size = size
    const piece = (outline: readonly Point[], tint: number, z: number) => cutPaper(outline, size.width, size.height, tint, z)
    const mesh = (geometry: Mesh['geometry']) => {
      const made = new Mesh(geometry, materials.indexCard)
      made.receiveShadow = true
      made.userData[SOLID] = true
      return made
    }
    this.sheet = mesh(cutPaper(WHOLE, width, height, 1))
    this.crop = new SheetCrop(this.sheet.geometry)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.7), materials.shade)
    const body = PAPER_TINT.body * style.tint
    // The lining is darker below the mouth, where less light comes in.
    const lining = [piece(WHOLE, body * 0.7, -0.5).scale(1 + 0.3 / size.width, 1 + 0.3 / size.height, 1), piece(WHOLE, TINT.lining * style.tint, -0.4), piece([{ x: 0, y: MOUTH * 0.3 }, { x: 1, y: MOUTH * 0.3 }, { x: 1, y: 1 }, { x: 0, y: 1 }], TINT.lining * style.tint * 0.86, -0.38)]
    const back = mesh(mergeGeometries(lining))
    // The bright cut edge at the opening shows the thickness of the paper, and the sheet goes in behind it.
    const pocket = [piece(pocketOf(-0.004), body * 0.66, 0.38), piece(pocketOf(0), body * 1.08, 0.44), piece(pocketOf(0.006), body, 0.5), ...seamLayers(body).map(({ outline, tint, z }) => piece(outline ?? WHOLE, tint, 0.5 + z))]
    const front = mesh(mergeGeometries(pocket))
    for (const layer of [...lining, ...pocket]) layer.dispose()
    this.flap = this.buildFlap()
    const flap = mesh(this.flap.geometry)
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
    const { size: { width, height }, bent, spec: { style } } = this
    const rows = 11
    /** The place of a point of the flat flap. @param down from the fold, in units */
    const lay = (down: number) => {
      const long = height * style.flap
      let [y, z] = [0, 0]
      const steps = 8
      for (let step = 0; step < steps; step++) {
        const angle = bent.fold + (bent.end - bent.fold) * ((step + 0.5) / steps) * (down / long)
        y -= Math.cos(angle) * (down / steps)
        z += Math.sin(angle) * (down / steps)
      }
      return { y, z, angle: bent.fold + (bent.end - bent.fold) * (down / long) }
    }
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
      ...SHADOW.map(([out, light], index) => side(1, (long): [number, number] => [Math.max(0, long - 1), long + (long > 0.4 ? out * height * Math.max(0, 1 - bent.end / 1.1) : 0)], PAPER_TINT.body * light, -0.2 + 0.03 * index, 2)),
      side(1, (long) => [0, long], PAPER_TINT.flap, 0.08),
      // The cut edge catches the light, so the flap has an outline in each place of its turn.
      side(1, (long) => [Math.max(0, long - 0.35), long], PAPER_TINT.flap * 1.12, 0.14, 2),
      side(-1, (long) => [0, long], TINT.gum, 0.04),
      side(-1, (long) => [0, Math.max(0, long - GUM)], TINT.lining, 0.18),
    ])
  }

  /** The sheet comes out. */
  unfold() {
    this.onEnd = null
    this.open.aim(1)
    this.spec.motor.start(this.step)
  }

  /** The sheet goes in, and the flap shuts. */
  fold(onEnd: () => void) {
    this.onEnd = onEnd
    this.open.aim(0)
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
    return this.open.value
  }

  private readonly step = (seconds: number): boolean => {
    // The last part of the way shows no change, and the next motion waits for its end.
    const isMoving = this.open.step(seconds) && !(this.open.target === 0 && this.open.value < SHUT)
    if (!isMoving) this.open.jump(this.open.target)
    this.place()
    if (isMoving) return true
    const { onEnd } = this
    this.onEnd = null
    onEnd?.()
    return false
  }

  private place() {
    const { value } = this.open
    const turn = smooth(0, FLAP, value)
    const sunk = Math.max(0, (value - FLAP * 0.92) / (1 - FLAP * 0.92))
    const down = sunk ** 1.6 * this.spec.depth()
    this.envelope.position.y = -down
    this.envelope.visible = value < 1
    // The finger lifts the end of the flap, and its fold follows. A flat flap lies on the envelope, and an open one is behind the sheet.
    const lead = 0.17 * Math.sin(Math.PI * turn)
    Object.assign(this.bent, { fold: Math.PI * (turn - lead * 0.6), end: Math.PI * (turn + lead * 0.9) })
    this.flap.update()
    this.flapMesh.position.z = 0.75 - 0.95 * turn
    const { width, height } = this.size
    const x = (share: number) => share * width - MARGIN
    const y = (share: number) => share * height - MARGIN + down
    const middle = { x: x(0.5), y: y(MOUTH) }
    if (value === 1) this.spec.onShow(null)
    else if (turn < 1) {
      // The flap still covers the upper part of the opening.
      const edge = Math.max(0, Math.cos(this.bent.fold)) * this.spec.style.flap
      this.spec.onShow(edge >= MOUTH ? [] : [{ x: x(0), y: y(0) }, { x: x(0.5), y: y(edge) }, { x: x(1), y: y(0) }, middle])
    } else this.spec.onShow([{ x: x(0), y: -MARGIN }, { x: x(1), y: -MARGIN }, { x: x(1), y: y(0) }, middle, { x: x(0), y: y(0) }])
  }

  dispose() {
    this.spec.motor.stop(this.step)
    this.torn.dispose()
    for (const part of [this.shade, this.sheet, this.envelope]) part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}
