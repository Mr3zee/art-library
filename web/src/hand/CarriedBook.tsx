import type { BookView } from 'art-library-client'
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform, useVelocity, type MotionValue } from 'motion/react'
import { useEffect, useEffectEvent, useLayoutEffect } from 'react'
import { BookBody } from '../book/BookBody.tsx'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'
import { atDepth, type Geometry } from '../scene/geometry.ts'
import type { Spot } from '../scene/rows.ts'
import { FLAT } from '../book/style.ts'
import './hand.css'

/** The angle in degrees for a speed of one pixel per second. */
const SWAY_FOR_SPEED = 0.006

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
  const rest = -tokens['size.setback'] * mm
  const maxSway = tokens['motion.sway']
  const lift = tokens['motion.lift'] * mm

  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const z = useMotionValue(rest)
  const depth = useMotionValue(FLAT)
  const shake = useMotionValue(0)
  const speed = useVelocity(x)
  const sway = useMotionValue(0)
  const rotate = useTransform(() => sway.get() + shake.get())
  const shadowOffset = useTransform(z, [rest, lift], [0, lift * 0.55])
  const shadowOpacity = useTransform(z, [rest, lift], [0, tokens['shadow.strength']])

  useMotionValueEvent(speed, 'change', (value) => {
    if (prefersReducedMotion()) return
    animate(sway, Math.max(-maxSway, Math.min(maxSway, value * SWAY_FOR_SPEED)), spring('motion.settle'))
  })

  const moveTo = (point: Point, height: number, name: 'motion.follow' | 'motion.settle' | 'motion.travel') => {
    const target = atDepth(geometry, point.x, point.y, height)
    return [animate(x, target.x, spring(name)), animate(y, target.y, spring(name))]
  }

  const follow = () => {
    if (goal === 'follow') moveTo({ x: grip.x.get(), y: grip.y.get() }, lift, 'motion.follow')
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
    await Promise.all([
      ...moveTo(above, near, distance > 260 * mm ? 'motion.travel' : 'motion.settle'),
      animate(z, near, spring('motion.settle')),
    ])
    if (!isCurrent()) return
    const slide = { duration: seconds('motion.slide'), ease: easing('easing.drop') }
    // The speed of the book also animates the sway, and an interrupted animation never ends.
    animate(sway, 0, slide)
    animate(depth, FLAT, slide)
    animate(x, place.x, slide)
    animate(y, place.y, slide)
    await animate(z, rest, slide)
    if (isCurrent()) props.onLanded()
  })

  const start = useEffectEvent((isCurrent: () => boolean) => {
    if (goal === 'land') {
      animate(depth, 1, { duration: seconds('motion.slide') })
      void land(isCurrent)
      return
    }
    animate(depth, 1, { duration: seconds('motion.slide') })
    animate(z, lift, spring('motion.pull'))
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
    if (!isRefused || prefersReducedMotion()) return
    const angle = tokens['motion.shake-angle']
    animate(shake, [0, -angle, angle * 0.8, angle * -0.6, angle * 0.4, 0], { duration: seconds('motion.shake') })
  }, [isRefused, shake])

  return (
    <div className="hand" style={{ perspective: camera.distance, perspectiveOrigin: `${String(camera.x)}px ${String(camera.y)}px` }}>
      <motion.div className="hand-anchor" style={{ x, y, z: rest }}>
        <motion.div
          className="hand-shadow"
          style={{
            x: shadowOffset,
            y: shadowOffset,
            opacity: shadowOpacity,
            width: book.thicknessMm * mm,
            height: book.heightMm * mm,
          }}
        />
      </motion.div>
      <motion.div className="hand-anchor" data-testid="carried" style={{ x, y, z, rotate }}>
        <BookBody book={book} depth={depth} showsCover />
      </motion.div>
    </div>
  )
}
