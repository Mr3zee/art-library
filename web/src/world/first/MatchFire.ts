import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Engine } from '../Engine.ts'
import { MATCH } from './pictures.ts'

/** The way to the cord of the lamp, in seconds. */
const WALK = 1.6
const BLOW_OUT = 0.35
const MOONRISE = 0.9

/** The burning match lights the real room. While the library loads, it goes along the shelves to the cord of the lamp. */
export class MatchFire {
  private readonly engine: Engine
  private readonly match: HTMLElement | SVGElement | null
  private readonly start
  private readonly end
  private time = 0
  private outAt: number | null = null

  constructor(engine: Engine, root: HTMLElement) {
    this.engine = engine
    this.match = root.querySelector<SVGElement>('.first-match')
    const { room } = engine
    const { framing } = engine.rig
    const isNarrow = (framing?.stops.length ?? 1) > 1
    this.start = MATCH[isNarrow ? 'narrow' : 'wide']
    // The cord is out of the view of a narrow window, so the match stays at the shelves.
    this.end = isNarrow ? { ...this.start, y: this.start.y + 90 } : { x: room.lamp.x + 58, y: room.height - 168, z: 90 }
    engine.motor.start(this.step)
    this.apply()
  }

  blowOut() {
    this.outAt ??= this.time
    this.engine.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    this.time += seconds
    this.apply()
    const isBurning = this.outAt === null || this.time - this.outAt < MOONRISE
    if (!isBurning) this.engine.objects.lamp.setFire(null)
    // A still flame needs no frames.
    return isBurning && !(prefersReducedMotion() && this.outAt === null)
  }

  private apply() {
    const { start, end, time, outAt } = this
    const share = prefersReducedMotion() ? 0 : smooth(((outAt ?? time) - 0.25) / WALK)
    // The hand goes a little down between the two places.
    const x = start.x + (end.x - start.x) * share
    const y = start.y + (end.y - start.y) * share - Math.sin(share * Math.PI) * 26 + Math.sin(time * 1.9) * 2.5
    const z = start.z + (end.z - start.z) * share
    const out = outAt === null ? 0 : time - outAt
    const flicker = prefersReducedMotion() ? 0 : 0.07 * Math.sin(time * 9.1) + 0.05 * Math.sin(time * 15.7 + 1) + 0.04 * Math.sin(time * 4.3 + 2)
    this.engine.objects.lamp.setFire({ x, y, z, level: (1 + flicker) * Math.max(0, 1 - out / BLOW_OUT), dark: 1 - smooth(out / MOONRISE) })
    if (!this.match || outAt !== null) return
    const place = this.engine.project(x, y, z)
    this.match.style.left = `${String(place.x)}px`
    this.match.style.top = `${String(place.y)}px`
  }

  dispose() {
    this.engine.motor.stop(this.step)
    this.engine.objects.lamp.setFire(null)
  }
}

const smooth = (value: number) => {
  const share = Math.min(1, Math.max(0, value))
  return share * share * (3 - 2 * share)
}
