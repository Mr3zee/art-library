import { Mesh, PlaneGeometry, type Material, type Object3D } from 'three'
import { tokens } from '../../../design/design.ts'
import { prefersReducedMotion } from '../../../design/reducedMotion.ts'
import { playSound } from '../../../sound/player.ts'
import { fallOf } from '../../friends/tornFall.ts'
import type { Materials } from '../../materials/materials.ts'
import { PAPER_FINENESS } from '../../objects/bookForms.ts'
import { Handled } from '../../objects/handled.ts'
import { LiveForm } from '../../objects/LiveForm.ts'
import { SOLID } from '../../solidMarks.ts'
import type { Motor } from '../../springs.ts'
import { STRIP } from '../ledgerPlan.ts'
import { patchesOfStrip, placePanels, unfoldingTime, type SheetSize, type StripPose } from './stripForm.ts'

/** The seconds from folded to flat, for a sheet with five panels. */
const UNFOLD = (tokens['motion.turn'] / 1000) * 1.5
const LIFT = { duration: tokens['motion.turn'] / 1000, bounce: 0 }
const EDGE = 3.4
/** The corner lies down faster when the strip goes back. */
const HURRY = 2.2

/** The brightness of the two sides of a strip, as in its slits. */
export interface PaperSides {
  white: number
  gray: number
}

/** A strip of the ledger in the hand: it unfolds, its corner lifts, and it tears. The middle of its first panel is the origin. */
export class FoldedStrip {
  readonly parts: Object3D[]
  readonly seed: number
  private readonly motor: Motor
  private readonly size: SheetSize
  private readonly sides: PaperSides
  private readonly form: LiveForm
  private readonly shade: Mesh
  private readonly now: Parameters<typeof patchesOfStrip>[2]
  private readonly lift = new Handled(0, 0.002, LIFT, 0.06)
  private readonly notch = new Handled(0, 0.002, LIFT, 0.06)
  private goal = 0
  private onOpen: (() => void) | null = null
  private torn: { seconds: number; depth: number; onGone: () => void } | null = null
  /** Called when the sheet has another form, so its words go along. */
  onForm: () => void = () => undefined

  /** @param paper the paper of the strips in the ledger */
  constructor({ shade }: Pick<Materials, 'shade'>, paper: Material, motor: Motor, { size, sides, seed, isGray }: { size: SheetSize; sides: PaperSides; seed: number; isGray: boolean }) {
    this.motor = motor
    this.size = size
    this.sides = sides
    this.seed = seed
    this.now = { pose: { open: 1, lift: 0, notch: 0, fall: null }, tint: { front: 1, back: 1 }, panels: placePanels(1, size.panels) }
    // The form learns from the flat sheet which side is in front.
    this.form = new LiveForm(patchesOfStrip(seed, size, this.now), PAPER_FINENESS)
    const sheet = new Mesh(this.form.geometry, paper)
    sheet.receiveShadow = true
    sheet.userData[SOLID] = true
    this.shade = new Mesh(new PlaneGeometry(size.width + 2 * EDGE, size.height + 2 * EDGE), shade)
    this.parts = [this.shade, sheet]
    this.now.pose.open = 0
    this.setGray(isGray)
  }

  get pose(): Readonly<StripPose> {
    return this.now.pose
  }

  get panels(): Parameters<typeof patchesOfStrip>[2]['panels'] {
    return this.now.panels
  }

  /** The corner or the first tear is on its way. */
  get isMoving(): boolean {
    return !this.lift.isAtRest || !this.notch.isAtRest || this.goal !== this.now.pose.open || this.torn !== null
  }

  /** The other side of the paper is in front now. */
  setGray(isGray: boolean) {
    const { white, gray } = this.sides
    this.now.tint = isGray ? { front: gray, back: white } : { front: white, back: gray }
    this.show()
  }

  /** Unfolds the strip, or folds it. A lifted corner lies down first. */
  setOpen(isOpen: boolean, onDone: () => void) {
    this.goal = Number(isOpen)
    this.onOpen = onDone
    if (!isOpen) {
      this.lift.aim(0)
      this.notch.aim(0)
    }
    playSound('paper')
    this.motor.start(this.step)
  }

  setMark(isLifted: boolean, isNotched: boolean) {
    if (this.lift.target === Number(isLifted) && this.notch.target === Number(isNotched)) return
    if (isNotched && this.notch.target === 0) playSound('tear', { weight: 0.1 })
    else playSound('paper')
    this.lift.aim(Number(isLifted))
    this.notch.aim(Number(isNotched))
    this.motor.start(this.step)
  }

  /** @param depth how far the halves sink until nobody sees them, in millimeters of the strip */
  tear(depth: number, onGone: () => void) {
    this.torn = { seconds: 0, depth, onGone }
    this.shade.visible = false
    playSound('tear')
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const { pose } = this.now
    const quick = seconds * (this.goal === 0 ? HURRY : 1)
    const isMarking = [this.lift.step(quick), this.notch.step(quick)].includes(true)
    pose.lift = Math.max(0, this.lift.value)
    pose.notch = Math.max(0, this.notch.value)
    // The corner lies down before the sheet folds.
    if (!isMarking && pose.open !== this.goal) pose.open = prefersReducedMotion() ? this.goal : Math.max(0, Math.min(1, pose.open + ((this.goal === 1 ? 1 : -1) * seconds) / (UNFOLD * unfoldingTime(this.size.panels))))
    const { torn } = this
    if (torn) {
      torn.seconds += seconds
      const place = (side: 'left' | 'right') => (prefersReducedMotion() ? { x: 0, y: torn.depth, angle: 0 } : fallOf(side, torn.seconds, this.size.height))
      pose.fall = { left: place('left'), right: place('right') }
      if (Math.min(pose.fall.left.y, pose.fall.right.y) >= torn.depth) {
        this.torn = null
        this.show()
        torn.onGone()
        return false
      }
    }
    this.show()
    if (this.onOpen && !isMarking && pose.open === this.goal) {
      const { onOpen } = this
      this.onOpen = null
      onOpen()
    }
    return this.isMoving
  }

  private show() {
    const { now, shade, size } = this
    now.panels = placePanels(now.pose.open, size.panels)
    this.form.update()
    const ends = now.panels.map(({ y, z, angle }) => ({ y: y - Math.cos(angle) * STRIP.height, z: z - Math.sin(angle) * STRIP.height }))
    const [top, bottom, back] = [STRIP.height / 2, Math.min(...ends.map(({ y }) => y)), Math.min(0, ...ends.map(({ z }) => z))]
    shade.scale.y = (top - bottom + 2 * EDGE) / (size.height + 2 * EDGE)
    shade.position.set(0.4, (top + bottom) / 2 - 1.4, back - 0.5)
    this.onForm()
  }

  dispose() {
    this.motor.stop(this.step)
    this.form.dispose()
    this.shade.geometry.dispose()
  }
}
