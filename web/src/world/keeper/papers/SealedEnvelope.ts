import { Group, Mesh, type Material, type Object3D, type Vector3 } from 'three'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { playSound } from '../../../sound/player.ts'
import { Envelope3D, MARGIN } from '../../friends/Envelope3D.ts'
import type { HalfPlace } from '../../friends/tornFall.ts'
import type { Materials } from '../../materials/materials.ts'
import { LiveForm } from '../../objects/LiveForm.ts'
import { ENVELOPE } from '../../objects/plans.ts'
import type { Point } from '../../papers/cutOut.ts'
import { SOLID } from '../../solidMarks.ts'
import type { Motor } from '../../springs.ts'
import { buildHeldStamp, buildHeldStick } from '../rackForm.ts'
import { PRESSED_AT, sealingAt, SEALING_SECONDS, type Held } from './sealingTime.ts'
import { DROP, SEAL, sealOf } from './waxForm.ts'

/** The seal is so large on the envelope, in parts of its size in the plan. */
const SIZE = 0.8
/** The middle of the seal, in parts of the height of the envelope from its upper edge. It holds the end of the flap. */
export const SEAL_AT = 0.52
/** The radius of the seal in parts of the width of the envelope. */
export const SEAL_SHARE = (SIZE * SEAL.radius) / ENVELOPE.width
/** The plane of the seal in units: on the flap. */
const ON_FLAP = 0.95
/** The hand holds the tools so high above the paper, in millimeters. */
const HEIGHT = { stick: DROP + 1, stamp: 30 }
/** A hand never holds a tool exactly upright, and outside of the window it lies in the hand. In radians. */
const LEAN = { over: 0.16, away: 0.7 }

interface SealedEnvelopeParts {
  materials: Materials
  /** The paper and the wax with the light of the ledger. */
  paper: Material
  wax: Material
  motor: Motor
  /** The size of the sheet in units. */
  width: number
  height: number
  seed: number
  isSealed: boolean
  depth: () => number
  /** The way of a tool from the seal to a place outside of the window, in units. Y goes up. */
  away: () => Point
  onShow: (outline: readonly Point[] | null) => void
  onSheet: (point: Vector3) => Point
}

/** An envelope of the rack in the hand. It gets a seal of red wax, and the seal breaks with it. */
export class SealedEnvelope {
  readonly parts: Object3D[]
  readonly envelope: Envelope3D
  private readonly spec: SealedEnvelopeParts
  private readonly seal = new Group()
  private readonly halves: { left: Mesh; right: Mesh }
  private readonly forms: LiveForm[]
  private readonly now: { crack: number; size: number; pressed: number }
  private readonly tools: { stick: Group; stamp: Group }
  private seconds = 0
  private onSealed: (() => void) | null = null

  constructor(spec: SealedEnvelopeParts) {
    this.spec = spec
    const { materials, paper, wax, motor, width, height, seed, isSealed, depth, onShow, onSheet } = spec
    this.envelope = new Envelope3D({ materials, paper, motor, width, height, seed, depth, onShow, onSheet, style: { flap: ENVELOPE.flap, tip: 0.12, tint: 1 }, isSealed: true })
    // No other envelope is beside it, so its sides are as light as its middle.
    this.envelope.comeNear(1)
    // The forms learn from the whole seal which side is in front. `step` gives them their size.
    this.now = { crack: 0, size: 1, pressed: 1 }
    const patches = sealOf(seed, this.now)
    this.forms = [new LiveForm(patches.slice(0, 2)), new LiveForm(patches.slice(2))]
    const [left, right] = this.forms.map(({ geometry }) => {
      const half = new Mesh(geometry, wax)
      half.userData[SOLID] = true
      // The seal breaks from its upper end to the lower one, as the paper tears.
      half.rotation.z = Math.PI / 2
      return half
    }) as [Mesh, Mesh]
    this.halves = { left, right }
    this.seal.add(left, right)
    this.seal.visible = isSealed
    const { wood, brass } = buildHeldStamp()
    // The wood and the brass of the stamp in the rack: it has the light of the desk also in the hand.
    this.tools = { stick: toolOf(new Mesh(buildHeldStick(), wax)), stamp: toolOf(new Mesh(wood, materials.deskWood), new Mesh(brass, materials.deskBrass)) }
    for (const group of [this.seal, this.tools.stick, this.tools.stamp]) this.putOnFlap(group)
    this.parts = [...this.envelope.parts, this.seal, this.tools.stick, this.tools.stamp]
  }

  private get high(): number {
    return this.spec.height + 2 * MARGIN
  }

  private get scale(): number {
    return (SIZE * (this.spec.width + 2 * MARGIN)) / ENVELOPE.width
  }

  private putOnFlap(thing: Object3D) {
    thing.position.set(0, (0.5 - SEAL_AT) * this.high, ON_FLAP)
    thing.scale.setScalar(this.scale)
  }

  /** The hand melts the wax over the end of the flap, and presses the stamp into it. */
  close(onSealed: () => void) {
    this.onSealed = onSealed
    this.seconds = prefersReducedMotion() ? SEALING_SECONDS : 0
    this.seal.visible = true
    playSound('stamp', { delay: PRESSED_AT - this.seconds })
    this.spec.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    this.seconds = Math.min(SEALING_SECONDS, this.seconds + seconds)
    const { wax, pressed, stick, stamp } = sealingAt(this.seconds)
    this.now.size = Math.max(0.001, wax)
    this.now.pressed = pressed
    for (const form of this.forms) form.update()
    this.hold(this.tools.stick, stick, HEIGHT.stick)
    this.hold(this.tools.stamp, stamp, HEIGHT.stamp)
    if (this.seconds < SEALING_SECONDS) return true
    const { onSealed } = this
    this.onSealed = null
    onSealed?.()
    return false
  }

  private hold(tool: Group, held: Held | null, high: number) {
    tool.visible = held !== null
    if (!held) return
    const { x, y } = this.spec.away()
    const lean = LEAN.over * Math.min(1, held.height) + LEAN.away * held.away
    this.putOnFlap(tool)
    tool.position.x += x * held.away
    tool.position.y += y * held.away
    // A tool that leans stands on the edge of its foot.
    tool.position.z += this.scale * (high * held.height + (held.height === 0 ? SEAL.low : 0) + SEAL.pressed * Math.sin(lean))
    tool.rotation.x = Math.PI / 2 + lean
  }

  /** Tears the envelope through its seal. */
  tear(onHalves: (left: HalfPlace, right: HalfPlace) => void, onGone: () => void) {
    for (const side of ['left', 'right'] as const) {
      const half = this.halves[side]
      half.position.copy(this.seal.position)
      half.scale.copy(this.seal.scale)
      this.envelope.torn.attach(side, half)
    }
    playSound('tear')
    this.envelope.tear(onHalves, onGone)
  }

  dispose() {
    this.spec.motor.stop(this.step)
    for (const tool of [this.tools.stick, this.tools.stamp]) tool.traverse((part) => { if (part instanceof Mesh) (part as Mesh).geometry.dispose() })
    for (const { geometry } of this.forms) geometry.dispose()
    this.envelope.dispose()
  }
}

function toolOf(...parts: Mesh[]): Group {
  const tool = new Group()
  for (const part of parts) {
    part.userData[SOLID] = true
    part.receiveShadow = true
  }
  tool.add(...parts)
  tool.visible = false
  return tool
}
