import { Group, Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { DESK } from '../deskPlan.ts'
import { Spring } from '../springs.ts'
import { buildCord, buildCordOnWheel, buildCordShade, buildHook, buildTooth, buildWheel, cordTo, PULLEY, TOOTH } from './railForm.ts'

const { rail } = DESK
const CLICK = 'ratchet'

/** The two ends of the thing that runs on the rail, in millimeters from the card slot. */
interface Runner {
  left: number
  right: number
}

/**
 * What moves on the rail of the desk: a cord, a wheel, and a catch. A weight behind the desk pulls the cord to the left, so a thing on the rail runs to the
 * left as soon as the catch beside the card lets it go. On the way back, the reader pulls the thing and the weight, until the catch holds it again.
 *
 * Each desk has these parts. Without a thing on the rail, the hook of the cord is at the wheel.
 */
export class RailRun {
  readonly group = new Group()
  /** 0: the tooth of the catch is up. 1: it is below the wood. */
  readonly tooth = new Spring(0, 0.002, { duration: tokens['motion.follow'].duration * 1.3, bounce: 0 })
  /** The place of the hook. */
  readonly hook = new Spring(rail.hook, 0.05, { duration: tokens['motion.way'] / 1600, bounce: 0 })
  private runner: Runner | null = null
  private readonly pieces: Record<'cord' | 'shade' | 'hook' | 'wheel' | 'tooth', Mesh>

  constructor({ deskBrass, deskTwine, footShade }: Pick<SharedMaterials, 'deskBrass' | 'deskTwine' | 'footShade'>) {
    const [cord, shade, hook, wheel, tooth, onWheel] = [new Mesh(buildCord(), deskTwine), new Mesh(buildCordShade(), footShade), new Mesh(buildHook(), deskBrass), new Mesh(buildWheel(), deskBrass), new Mesh(buildTooth(), deskBrass), new Mesh(buildCordOnWheel(), deskTwine)]
    this.pieces = { cord, shade, hook, wheel, tooth }
    cord.position.set(PULLEY.x, rail.cord, rail.z)
    shade.position.set(PULLEY.x, 0.45, rail.z - 5)
    hook.position.set(0, rail.cord, rail.z)
    for (const mesh of [wheel, onWheel]) mesh.position.set(PULLEY.x, PULLEY.y, rail.z)
    tooth.position.x = rail.catch.from
    this.group.add(cord, shade, hook, wheel, tooth, onWheel)
    this.apply()
  }

  get isMoving(): boolean {
    return !this.tooth.isAtRest || !this.hook.isAtRest
  }

  /** The hook holds this thing from now on, and it goes along with it. */
  carry(runner: Runner) {
    this.runner = runner
    this.hook.jump(runner.left - rail.ring)
  }

  /** A hand brings the empty hook to a thing outside of the view. @param left the left end of the thing. Returns `true` when the hook is there */
  reach(left: number): boolean {
    this.hook.aim(left - rail.ring)
    return this.hook.isAtRest
  }

  /** The thing is gone, and the weight pulls the empty hook back to the wheel. @param isSeen somebody sees the desk */
  release(isSeen: boolean) {
    this.runner = null
    if (isSeen) this.hook.aim(rail.hook)
    else this.hook.jump(rail.hook)
  }

  /** The thing is above the tooth and presses it down. */
  private get isPressed(): boolean {
    const { runner } = this
    return runner !== null && runner.right > rail.catch.from && runner.left < rail.catch.to
  }

  /**
   * @param isLeaving the reader goes away from the card, or wants to
   * @returns `true` when the catch doesn't hold the thing
   */
  step(seconds: number, isLeaving: boolean): boolean {
    const { runner, tooth } = this
    // The tooth stays down until the complete thing is over it.
    const isLetGo = isLeaving && runner !== null && runner.right > rail.catch.from
    const target = Number(isLetGo || this.isPressed)
    if (tooth.target !== target) {
      // The room hears the catch when it lets the thing go and when it holds it, and not when the thing is only over it or away from it.
      if (runner !== null && runner.left >= rail.catch.to) playSound(CLICK)
      tooth.aim(target)
    }
    if (this.isPressed) tooth.jump(1)
    tooth.step(seconds)
    this.hook.step(seconds)
    return !isLetGo || tooth.value > 0.95
  }

  apply() {
    const { cord, shade, hook, wheel, tooth } = this.pieces
    const x = this.hook.value
    hook.position.x = x
    cord.scale.x = shade.scale.x = cordTo(x)
    wheel.rotation.z = (rail.hook - x) / PULLEY.groove
    tooth.rotation.z = -TOOTH.down * this.tooth.value
  }

  /** For the tests: the place of the hook, and how far the tooth is down. */
  probe() {
    return { hook: this.hook.value, tooth: this.tooth.value }
  }
}
