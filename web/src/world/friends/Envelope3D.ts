import { Group, Mesh, PlaneGeometry, Vector3, type BufferGeometry, type Material, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Materials } from '../materials/materials.ts'
import { smooth } from '../books/pose.ts'
import { AJAR, bendOf, bodyOf, faceReader, flapOf, layFlap, lightOnSheet, lightUnder, liningOf, MOUTH, mouthShade, PAPER_TINT, PLACES, pointAt, UNDER, type EnvelopeState, type EnvelopeStyle } from '../objects/envelopeForm.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { ENVELOPE } from '../objects/plans.ts'
import { LiveForm } from '../objects/LiveForm.ts'
import { GRAIN_TILE } from '../objects/SolidBuilder.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import type { Point } from '../papers/cutOut.ts'
import { SOLID } from '../solidMarks.ts'
import type { Motor } from '../springs.ts'
import { cutPaper, TornCard3D, type Layer } from './TornCard3D.ts'
import type { HalfPlace } from './tornFall.ts'

/** The envelope is larger than its sheet by this at each side, in units of the sheet. */
export const MARGIN = 3.4
/** The height of the sheet that fills an envelope with the proportion of the ones in the rack, in units. */
export const heightFor = (width: number) => ((width + 2 * MARGIN) * ENVELOPE.height) / ENVELOPE.width - 2 * MARGIN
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
const AT_AJAR = FLAP * 0.3632
/** The planes of the parts. The sheet is at 0, between the two sides of the envelope. The shadow of the opening is on it, and a flap that is open goes behind it. */
const Z = { back: -0.4, shade: 0.12, front: 0.5, open: -0.2 }
/** The rows of the forms follow the edges of the flaps, and a pattern along them would smear. So the fibers of the shut envelope lie flat, as on its sheet. */
function layFibers(geometry: BufferGeometry) {
  const [uv, position] = [geometry.getAttribute('uv'), geometry.getAttribute('position')]
  for (let point = 0; point < uv.count; point++) uv.setXY(point, position.getX(point) / GRAIN_TILE.length, position.getY(point) / GRAIN_TILE.width)
}
const WHOLE: readonly Point[] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** A soft shadow of flat pieces has so many of them. */
const BANDS = 8

/** A paper with a soft shadow around its edge, from the outer end of the shadow to the paper. @param outline the outline of the paper, so much larger in parts of the height */
const shaded = (shadow: typeof UNDER.flap | typeof UNDER.seam, outline: (out: number) => Point[], below: number, own: number, z: number): Layer[] => {
  const reach = shadow.at(-1)?.[0] ?? 0
  const bands = Array.from({ length: BANDS }, (_, index) => {
    // The bands are narrow at the edge, where the shadow changes fast.
    const [out, inner] = [reach * (1 - index / BANDS) ** 1.6, reach * (1 - (index + 1) / BANDS) ** 1.6]
    return { outline: outline(out), tint: below * lightUnder(shadow, (out + inner) / 2), z: z + 0.01 * index }
  })
  return [...bands, { outline: outline(0), tint: own, z: z + 0.01 * BANDS }]
}

/** A shut envelope of flat pieces for the tear. Its halves look the same as the whole one. */
const layersOf = ({ flap, tip, tint }: EnvelopeStyle): Layer[] => {
  const body = PAPER_TINT.body * tint
  const lower = (out: number) => [...PLACES.map((x) => ({ x, y: 0.994 - 0.53 * pointAt(x, 0.1) - out })), { x: 1, y: 1 }, { x: 0, y: 1 }]
  const upper = (out: number) => [{ x: 0, y: 0 }, { x: 1, y: 0 }, ...PLACES.map((x) => ({ x, y: 0.006 + flap * pointAt(x, tip) + (x === 0 || x === 1 ? 0 : out) })).reverse()]
  return [{ outline: null, tint: body * 0.95, z: 0 }, ...shaded(UNDER.seam, lower, body * 0.95, body, 0.03), ...shaded(UNDER.flap, upper, body, PAPER_TINT.flap * tint, 0.2)]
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
  /** The paper of the envelope and its sheet. The default is the one of a letter from the rack of the friends. */
  paper?: Material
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
  private readonly front: LiveForm
  /** The forms of the envelope read it. It has the same forms as the one in the rack. */
  private readonly state: EnvelopeState = { turn: 0, stacked: 1 }
  /** The brightness of the sheet in the full light. */
  private readonly bright: Float32Array
  private readonly sheet: Mesh
  private readonly shade: Mesh
  private readonly crop: SheetCrop
  /** The time of the motion, from 0 for a shut envelope. */
  private readonly open: { now: number; target: number }
  private onEnd: (() => void) | null = null
  private readonly size

  constructor(spec: EnvelopeParts) {
    this.spec = spec
    const { materials, paper = materials.letter, motor, width, height, seed, style } = spec
    const wide = width + 2 * MARGIN
    // Rounded pixels of the sheet don't change the proportion.
    const size = { width: wide, height: Math.max(height + 2 * MARGIN, (wide * ENVELOPE.height) / ENVELOPE.width) }
    this.size = size
    this.open = { now: spec.isSealed ? 0 : AT_AJAR, target: 0 }
    const mesh = (geometry: Mesh['geometry']) => {
      const made = new Mesh(geometry, paper)
      made.receiveShadow = true
      made.userData[SOLID] = true
      return made
    }
    const [flat, crease] = [cutPaper(WHOLE, width, height, 1), creaseOf(width, height)]
    this.sheet = mesh(joinGeometries([flat, crease]))
    for (const part of [flat, crease]) part.dispose()
    this.crop = new SheetCrop(this.sheet.geometry)
    this.shade = new Mesh(new PlaneGeometry(width + 6.8, height + 6.8).translate(0.4, -1.4, -0.7), materials.shade)
    const back = mesh(new LiveForm([liningOf(style, size, Z.back)]).geometry)
    layFibers(back.geometry)
    const shadeOnSheet = new Mesh(mouthShade(size, Z.shade), materials.shade)
    this.front = new LiveForm([bodyOf(style, size, 0, this.state)])
    const front = mesh(this.front.geometry)
    this.flap = new LiveForm(flapOf(style, size, 0, () => this.state))
    const flap = mesh(this.flap.geometry)
    // The other parts have one side, so they throw no shadow on the room. The flap has two, and its shadow alone would go over the wall as a triangle.
    flap.castShadow = false
    for (const form of [this.front, this.flap]) layFibers(form.geometry)
    for (const part of [front, flap]) part.position.set(-size.width / 2, -size.height / 2, Z.front)
    for (const part of [back, shadeOnSheet]) part.position.set(-size.width / 2, -size.height / 2, 0)
    this.bright = Float32Array.from(this.sheet.geometry.getAttribute('tint').array)
    this.envelope.add(back, shadeOnSheet, front, flap)
    this.flapMesh = flap
    this.torn = new TornCard3D(materials, motor, size.width, size.height, seed, { layers: layersOf(style), material: paper, hasSheet: true })
    for (const part of this.torn.parts) part.visible = false
    this.parts = [this.shade, this.sheet, this.envelope, ...this.torn.parts]
    this.place()
  }

  /** Another thing shows the letter now. */
  hide() {
    for (const part of this.parts) part.visible = false
  }

  /** The sheet goes into the slits of a page, and only this upper part of it is out, from 0 to 1. */
  peek(share: number) {
    const { height } = this.spec
    this.crop.show((0.5 - share) * height, Infinity)
    this.shade.scale.y = share
    this.shade.position.y = (height * (1 - share)) / 2
  }

  /** The two parts of the envelope get the form of its state. */
  private takeForm() {
    this.front.update()
    this.flap.update()
    const [front, flap] = [this.front.geometry.getAttribute('normal'), this.flap.geometry.getAttribute('normal')]
    // The steps between the papers are low, and the brightness of the paper shows them.
    for (let point = 0; point < front.count; point++) front.setXYZ(point, 0, 0, 1)
    faceReader(flap)
    const [tint, light] = [this.sheet.geometry.getAttribute('tint'), lightOnSheet(this.state.turn)]
    this.bright.forEach((full, point) => tint.setX(point, full * light))
    tint.needsUpdate = true
  }

  /** The letter takes the light of the pages on its way out of the rack. @param share from 0 in the rack to 1 in front of the reader */
  comeNear(share: number) {
    // It leaves the patch of moonlight on the rack at once, so its own light comes early. Otherwise it would get darker first.
    this.spec.materials.setLetterInHand(smooth(0, NEAR, share))
    // No other envelope is beside it any more, so its sides are as light as its middle.
    const stacked = 1 - smooth(0, NEAR, share)
    if (stacked === this.state.stacked) return
    this.state.stacked = stacked
    this.takeForm()
  }

  /** The sheet comes out. */
  unfold(onEnd: (() => void) | null = null) {
    this.onEnd = onEnd
    this.open.target = WHOLE_WAY
    this.spec.motor.start(this.step)
  }

  /** The sheet goes in. @param isForTear the hand presses the flap flat, and in the other case it stays a little open */
  fold(isForTear: boolean, onEnd: () => void) {
    this.onEnd = onEnd
    this.open.target = isForTear ? 0 : AT_AJAR
    this.spec.motor.start(this.step)
  }

  /** Two hands rip the shut envelope with its sheet. Without words on it, it can bend. */
  rip(onHalves: (left: HalfPlace, right: HalfPlace) => void, onGone: () => void) {
    this.showHalves()
    this.torn.rip(this.spec.depth(), onHalves, onGone)
  }

  /** Tears the shut envelope with its sheet. Each half stays flat, so the words on it go with it. */
  tear(onHalves: (left: HalfPlace, right: HalfPlace) => void, onGone: () => void) {
    this.showHalves()
    this.torn.tear(this.spec.depth(), onHalves, onGone)
  }

  private showHalves() {
    for (const part of [this.shade, this.sheet, this.envelope]) part.visible = false
    for (const part of this.torn.parts) part.visible = true
  }

  /** For the tests: from 0 for a shut envelope to 1 for a sheet without its envelope. */
  get openness(): number {
    return this.open.now / WHOLE_WAY
  }

  /** How far the envelope is below its sheet, in units, or `null` when it is outside of the window. */
  get fallen(): number | null {
    return this.envelope.visible ? -this.envelope.position.y : null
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
    this.state.turn = turn
    this.takeForm()
    const { width, height } = this.size
    this.flapMesh.position.z = Z.front + (Z.open - Z.front - 0.006 * height) * turn
    const [aside, above] = [(width - this.spec.width) / 2, (height - this.spec.height) / 2]
    const x = (share: number) => share * width - aside
    const y = (share: number) => share * height - above + down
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
    } else this.spec.onShow([{ x: x(0), y: -above }, { x: x(1), y: -above }, { x: x(1), y: y(0) }, middle, { x: x(0), y: y(0) }])
  }

  /** The outline of the part of the flap that stands above the envelope, as the reader sees it on the sheet. It is empty while the flap is down. */
  get raisedFlap(): Point[] {
    const edge = this.envelope.visible ? this.flapEdge('highest') : []
    const [first] = edge
    return first && edge.some(({ y }) => y < first.y - 0.5) ? edge : []
  }

  /**
   * The lowest or the highest points of the flap as the reader sees it, from left to right. A flap that stands off the envelope looks larger than a
   * flat one.
   */
  private flapEdge(end: 'lowest' | 'highest' = 'lowest'): Point[] {
    const { size: { width, height }, spec: { style, onSheet }, flapMesh } = this
    const long = height * style.flap
    flapMesh.updateWorldMatrix(true, false)
    return PLACES.map((x) => {
      const points = [0, 0.4, 0.7, 1].map((share) => {
        const { y, z } = layFlap(bendOf(this.state.turn), long * pointAt(x, style.tip) * share, long)
        return onSheet(flapMesh.localToWorld(new Vector3(x * width, 0.994 * height + y, z)))
      })
      return points.reduce((best, point) => ((end === 'lowest' ? point.y > best.y : point.y < best.y) ? point : best))
    })
  }

  dispose() {
    this.spec.motor.stop(this.step)
    this.torn.dispose()
    for (const part of [this.shade, this.sheet, this.envelope]) part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
  }
}
