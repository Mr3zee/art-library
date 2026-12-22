import type { BookView } from 'art-library-client'
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform, useVelocity, type MotionValue } from 'motion/react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { BookBody } from '../book/BookBody.tsx'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, settled, spring } from '../design/motion.ts'
import { atDepth, type Geometry } from '../scene/geometry.ts'
import { useCamera } from '../scene/roomMotion.ts'
import type { Spot } from '../scene/rows.ts'
import { cssVariable, depthOf, FLAT, lightOn, weightOf } from '../book/style.ts'
import { playSound } from '../sound/player.ts'
import './hand.css'

/** The angle in degrees for a speed of one pixel per second. */
const SWAY_FOR_SPEED = 0.006

const REFUSAL_PUSH_MM = 30

export interface Point {
  x: number
  y: number
}

/** The lower left corner of the spine on the screen, as the pointer holds it. */
export interface Grip {
  x: MotionValue<number>
  y: MotionValue<number>
}

/**
 * What the book in the hand does: it follows the pointer, it waits in front of its place (keyboard), or
 * it goes to its place and leaves the hand.
 */
export type Goal = 'follow' | 'hover' | 'land'

interface CarriedBookProps {
  book: BookView
  geometry: Geometry
  from: Spot
  /** The place of the book on the shelf, for `hover` and `land`. `null` when no place accepts the book. */
  spot: Spot | null
  /** Converts a place to a point of the screen. It depends on the scroll position, so don't call it in a render. */
  toPoint: (spot: Spot) => Point
  /** A new value means that the places moved on the screen. */
  scroll: number
  goal: Goal
  grip: Grip
  isRefused: boolean
  onLanded: () => void
}

/**
 * A book between two places. It is in front of the room, with the same camera, so the change from the
 * shelf to the hand isn't visible.
 */
export function CarriedBook(props: CarriedBookProps) {
  const { book, geometry, from, spot, toPoint, scroll, goal, grip, isRefused } = props
  const { mm, camera } = geometry
  const rest = -depthOf(book) * mm
  const maxSway = tokens['motion.sway']
  const lift = tokens['motion.lift'] * mm

  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const z = useMotionValue(rest)
  const depth = useMotionValue(FLAT)
  const shake = useMotionValue(0)
  const pitch = useMotionValue(0)
  const weight = weightOf(book)
  const stage = useRef<HTMLDivElement>(null)
  useCamera(stage, geometry, 0, 0)
  const speed = useVelocity(x)
  const sway = useMotionValue(0)
  const rotate = useTransform(() => sway.get() + shake.get())
  // The lamp is at the upper right, so the shadow falls to the lower left. Near the board, the shadow is small
  // and sharp. It goes away from the book, and it becomes soft, when the book rises.
  const shadowX = useTransform(z, [rest, lift], [0, lift * -0.5])
  const shadowY = useTransform(z, [rest, lift], [0, lift * 0.42])
  const sharpOpacity = useTransform(z, [rest, (rest + lift) / 2, lift], [0, tokens['shadow.strength'], 0])
  const softOpacity = useTransform(z, [rest, lift], [0, tokens['shadow.strength']])

  useMotionValueEvent(speed, 'change', (value) => {
    if (prefersReducedMotion()) return
    animate(sway, Math.max(-maxSway, Math.min(maxSway, value * SWAY_FOR_SPEED)), spring('motion.settle', 0, weight))
  })

  const moveTo = (point: Point, height: number, name: 'motion.follow' | 'motion.settle' | 'motion.travel') => {
    const target = atDepth(geometry, point.x, point.y, height)
    return [animate(x, target.x, spring(name, 0, weight)), animate(y, target.y, spring(name, 0, weight))]
  }

  const follow = () => {
    if (goal !== 'follow') return
    // The cart pushes a book back that it doesn't take.
    const push = isRefused ? REFUSAL_PUSH_MM * mm : 0
    moveTo({ x: grip.x.get() - push, y: grip.y.get() - push * 0.3 }, lift, isRefused ? 'motion.settle' : 'motion.follow')
  }
  useMotionValueEvent(grip.x, 'change', follow)
  useMotionValueEvent(grip.y, 'change', follow)

  const takeFrom = useEffectEvent(() => {
    const point = toPoint(from)
    x.jump(point.x)
    y.jump(point.y)
  })
  useLayoutEffect(() => {
    takeFrom()
  }, [])

  const land = useEffectEvent(async (isCurrent: () => boolean) => {
    const place = spot && toPoint(spot)
    if (!place) {
      props.onLanded()
      return
    }
    const distance = Math.hypot(place.x - x.get(), place.y - y.get())
    const above = { x: place.x, y: place.y - 3 * mm }
    const near = lift * 0.45
    const travel = distance > 260 * mm ? 'motion.travel' : 'motion.settle'
    moveTo(above, near, travel)
    animate(z, near, spring('motion.settle', 0, weight))
    animate(pitch, 0, spring('motion.settle', 0, weight))
    await settled(travel, weight)
    if (!isCurrent()) return
    const slide = { duration: seconds('motion.slide'), ease: easing('easing.drop') }
    // The speed of the book also animates the sway, and an interrupted animation never ends.
    animate(sway, 0, slide)
    animate(depth, FLAT, slide)
    animate(x, place.x, slide)
    animate(y, above.y, slide)
    await animate(z, rest, slide)
    // The last millimeters are a fall. The neighbors feel it.
    await animate(y, place.y, { duration: seconds('motion.slide') * 0.5, ease: easing('easing.drop') })
    if (!isCurrent()) return
    playSound('thud', { weight })
    props.onLanded()
  })

  const start = useEffectEvent((isCurrent: () => boolean) => {
    if (goal === 'land') {
      animate(depth, 1, { duration: seconds('motion.slide') })
      void land(isCurrent)
      return
    }
    animate(depth, 1, { duration: seconds('motion.slide') })
    animate(z, lift, spring('motion.pull', 0, weight))
    // React StrictMode starts an effect two times. Only the second one is current after this task.
    const isLift = depth.get() < 0.5
    queueMicrotask(() => {
      if (isLift && isCurrent()) playSound('lift', { weight })
    })
    // A finger pulls the head of the spine first, and the foot follows.
    const tip = -tokens['motion.tip'] * 1.3
    animate(pitch, prefersReducedMotion() ? 0 : [pitch.get(), tip, 0], { duration: seconds('motion.slide') * 2.4, ease: easing('easing.rise') })
    const place = spot && toPoint(spot)
    if (goal === 'hover' && place) moveTo({ x: place.x, y: place.y - 9 * mm }, lift, 'motion.settle')
    else follow()
  })
  useEffect(() => {
    let isActive = true
    start(() => isActive)
    return () => {
      isActive = false
    }
  }, [goal, spot?.area, spot?.x, spot?.y, scroll])

  useEffect(() => {
    if (isRefused) playSound('refusal')
    if (!isRefused || prefersReducedMotion()) return
    const angle = tokens['motion.shake-angle']
    animate(shake, [0, -angle, angle * 0.8, angle * -0.6, angle * 0.4, 0], { duration: seconds('motion.shake') })
  }, [isRefused, shake])
  const pushAway = useEffectEvent(follow)
  useEffect(() => {
    pushAway()
  }, [isRefused])

  const shadowSize = { width: book.thicknessMm * mm, height: book.heightMm * mm }
  return (
    <div className="hand" ref={stage} style={{ perspective: camera.distance }}>
      <motion.div className="hand-anchor" style={{ x, y, z: rest }}>
        <motion.div className="hand-shadow" style={{ ...shadowSize, x: shadowX, y: shadowY, opacity: sharpOpacity }} />
        <motion.div
          className="hand-shadow"
          data-soft
          style={{ ...shadowSize, x: shadowX, y: shadowY, opacity: softOpacity, rotate }}
        />
      </motion.div>
      <motion.div
        className="hand-anchor"
        data-testid="carried"
        style={{ x, y, z, rotateX: pitch, rotate, ...lightOn(0.6), ...cssVariable('--grip', `${String(-book.heightMm * mm)}px`) }}
      >
        <BookBody book={book} depth={depth} showsCover />
      </motion.div>
    </div>
  )
}
