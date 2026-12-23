import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Engine } from '../Engine.ts'
import { MATCH } from './pictures.ts'

/** The way of the match to the cord of the lamp, in seconds. */
const WALK = 1.7
const BLOW_OUT = 0.3
/** The dark moment before the lamp turns on. The books come to the shelves in it. */
const DIM = 0.16
const HOLD = 0.07
const DAWN = 0.7
/** A long frame isn't a jump of the light. */
const MAX_FRAME = 1 / 24

/** The light of the real room until the lamp is on: the dark moment, and the burning match of the prototype C. */
export class FirstLight {
  private readonly engine: Engine
  private readonly match: SVGElement | null
  private time = 0
  private outAt: number | null = null
  private dark: number
  private hold = 0
  private onDark: (() => void) | null = null
  private isEnding = false

  constructor(engine: Engine, root: HTMLElement) {
    this.engine = engine
    this.match = root.querySelector<SVGElement>('.first-match')
    this.dark = this.match ? 1 : 0
    if (!this.match) return
    engine.motor.start(this.step)
    this.apply()
  }

  /** @param onDark called in the dark moment, or `null` when the light of the night comes back at once */
  finish(onDark: (() => void) | null) {
    this.outAt = this.time
    this.isEnding = true
    this.onDark = onDark
    if (prefersReducedMotion()) {
      this.dark = 0
      this.reachDark()
    }
    this.engine.motor.start(this.step)
  }

  private reachDark() {
    const { onDark } = this
    this.onDark = null
    onDark?.()
    this.hold = HOLD
  }

  private readonly step = (seconds: number): boolean => {
    const passed = Math.min(seconds, MAX_FRAME)
    this.time += passed
    const isOut = this.outAt === null || this.time - this.outAt > BLOW_OUT
    if (this.onDark) {
      this.dark = Math.min(1, this.dark + passed / DIM)
      if (this.dark === 1 && (isOut || !this.match)) this.reachDark()
    } else if (this.hold > 0) this.hold -= passed
    else if (this.isEnding) this.dark = Math.max(0, this.dark - passed / DAWN)
    this.apply()
    if (this.isEnding && this.dark === 0 && isOut) {
      this.engine.objects.lamp.setFire(null)
      return false
    }
    // A still flame needs no frames.
    return this.isEnding || !prefersReducedMotion()
  }

  private apply() {
    const { time, outAt, engine } = this
    const { room, rig } = engine
    // The cord is out of the view of a narrow window, so the match stays at the shelves.
    const isNarrow = (rig.framing?.stops.length ?? 1) > 1
    const start = MATCH[isNarrow ? 'narrow' : 'wide']
    const end = isNarrow ? { ...start, y: start.y + 90 } : { x: room.lamp.x + 56, y: room.height - 172, z: 90 }
    const isStill = prefersReducedMotion()
    const share = isStill ? 0 : smooth(((outAt ?? time) - 0.25) / WALK)
    // The hand goes a little down between the two places.
    const x = start.x + (end.x - start.x) * share
    const y = start.y + (end.y - start.y) * share - Math.sin(share * Math.PI) * 26 + (isStill ? 0 : Math.sin(time * 1.9) * 2.5)
    const z = start.z + (end.z - start.z) * share
    const flicker = isStill ? 0 : 0.07 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 15.7 + 1) + 0.04 * Math.sin(time * 4.3 + 2)
    const burning = this.match ? 1 - (outAt === null ? 0 : Math.min(1, (time - outAt) / BLOW_OUT)) : 0
    engine.objects.desk.setDark(0.96 * smooth(this.dark))
    engine.objects.lamp.setFire({ x, y, z, level: (1 + flicker) * burning, dark: smooth(this.dark) })
    if (!this.match || outAt !== null || !rig.framing) return
    const place = engine.project(x, y, z)
    this.match.style.left = `${String(place.x)}px`
    this.match.style.top = `${String(place.y)}px`
  }

  dispose() {
    this.engine.motor.stop(this.step)
    this.engine.objects.lamp.setFire(null)
    this.engine.objects.desk.setDark(0)
  }
}

const smooth = (value: number) => {
  const share = Math.min(1, Math.max(0, value))
  return share * share * (3 - 2 * share)
}
