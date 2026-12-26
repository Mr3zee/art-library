import { Group, Mesh, PlaneGeometry, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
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
const TINT = { body: 0.92, inside: 0.84, flap: 0.98, line: 0.52 }
const WHOLE: readonly Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
const flapOf = (out: number): Point[] => [{ x: 0.005, y: 0.005 }, { x: 0.995, y: 0.005 }, { x: 0.5, y: ENVELOPE.flap + out }]
const pocketOf = (down: number): Point[] => [{ x: 0, y: down }, { x: 0.5, y: MOUTH + down }, { x: 1, y: down }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** A shut envelope. Its halves look the same as the whole one. */
const LAYERS: readonly Layer[] = [
  { outline: null, tint: TINT.body, z: 0 },
  { outline: flapOf(0.012), tint: TINT.line, z: 0.15 },
  { outline: flapOf(0), tint: TINT.flap, z: 0.3 },
]

interface EnvelopeParts {
  materials: Materials
  motor: Motor
  /** The size of the sheet in units. */
  width: number
  height: number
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
  private readonly flap = new Group()
  private readonly sheet: Mesh
  private readonly shade: Mesh
  private readonly crop: SheetCrop
  private readonly open = new Spring(0, 0.002, OPEN)
  private onEnd: (() => void) | null = null
  private readonly size

  constructor(spec: EnvelopeParts) {
    this.spec = spec
    const { materials, motor, width, height, seed } = spec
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
    const back = mesh(piece(WHOLE, TINT.inside, -0.4))
    // The dark line at the opening shows where the sheet goes in.
    const pocket = [piece(pocketOf(0), TINT.line, 0.4), piece(pocketOf(0.007), TINT.body, 0.5)]
    const front = mesh(mergeGeometries(pocket))
    // The hinge is the upper edge. The other side of the flap looks to the reader when it is open.
    const inside = piece(flapOf(0), TINT.inside, 0).rotateY(Math.PI).translate(0, 0, -0.1)
    const layers = [piece(flapOf(0.012), TINT.line, 0), piece(flapOf(0), TINT.flap, 0.1), inside]
    const flap = mesh(mergeGeometries(layers).translate(0, -size.height / 2, 0))
    for (const layer of [...pocket, ...layers]) layer.dispose()
    this.flap.add(flap)
    this.flap.position.y = size.height / 2
    this.envelope.add(back, front, this.flap)
    this.torn = new TornCard3D(materials, motor, size.width, size.height, seed, LAYERS)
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
    const turn = Math.min(1, value / FLAP)
    const sunk = Math.max(0, (value - FLAP) / (1 - FLAP))
    const down = sunk ** 1.4 * this.spec.depth()
    this.envelope.position.y = -down
    this.envelope.visible = value < 1
    // A flat flap lies on the envelope, and an open one is behind the sheet.
    this.flap.rotation.x = -turn * Math.PI
    this.flap.position.z = 0.75 - 0.95 * turn
    const { width, height } = this.size
    const x = (share: number) => share * width - MARGIN
    const y = (share: number) => share * height - MARGIN + down
    const middle = { x: x(0.5), y: y(MOUTH) }
    if (value === 1) this.spec.onShow(null)
    else if (turn < 1) {
      // The flap still covers the upper part of the opening.
      const edge = Math.max(0, Math.cos(turn * Math.PI)) * ENVELOPE.flap
      this.spec.onShow(edge >= MOUTH ? [] : [{ x: x(0), y: y(0) }, { x: x(0.5), y: y(edge) }, { x: x(1), y: y(0) }, middle])
    } else this.spec.onShow([{ x: x(0), y: -MARGIN }, { x: x(1), y: -MARGIN }, { x: x(1), y: y(0) }, middle, { x: x(0), y: y(0) }])
  }

  dispose() {
    this.spec.motor.stop(this.step)
    this.torn.dispose()
    for (const part of [this.shade, this.sheet, this.envelope]) part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}
