import { tokens } from '../design/design.ts'
import { Spring, type Motor } from './springs.ts'

const REST_MS = 160

/**
 * The scroll position of a piece of furniture in millimeters. It is outside of React, because it changes in each
 * frame. After a scroll, it stops at a whole board, so the cornice and the base never cut a book.
 */
export class Scroller {
  private readonly spring = new Spring(0, 0.02, { duration: tokens['motion.follow'].duration, bounce: 0 })
  private readonly motor: Motor
  private readonly onMove: () => void
  private timer: ReturnType<typeof setTimeout> | undefined
  private max = 0
  private row = 1

  constructor(motor: Motor, onMove: () => void) {
    this.motor = motor
    this.onMove = onMove
  }

  get position(): number {
    return this.spring.value
  }

  get limit(): number {
    return this.max
  }

  /** The number of the first visible board stays when the size of the boards changes. */
  resize(row: number, hiddenRows: number) {
    const board = Math.min(hiddenRows, Math.round(this.spring.target / this.row))
    this.row = row
    this.max = Math.max(0, hiddenRows * row)
    this.spring.jump(board * row)
    clearTimeout(this.timer)
  }

  scrollBy(distance: number) {
    if (this.max > 0) this.scrollTo(this.spring.target + distance)
  }

  scrollTo(position: number) {
    this.spring.configure({ duration: tokens['motion.follow'].duration, bounce: 0 })
    this.spring.target = Math.min(this.max, Math.max(0, position))
    this.motor.start(this.step)
    clearTimeout(this.timer)
    this.timer = setTimeout(this.settle, REST_MS)
  }

  private readonly settle = () => {
    const target = Math.round(this.spring.target / this.row) * this.row
    if (target === this.spring.target) return
    this.spring.configure({ duration: tokens['motion.camera'].duration, bounce: 0 })
    this.spring.target = Math.min(this.max, target)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number) => {
    const isMoving = this.spring.step(seconds)
    this.onMove()
    return isMoving
  }

  dispose() {
    clearTimeout(this.timer)
    this.motor.stop(this.step)
  }
}
