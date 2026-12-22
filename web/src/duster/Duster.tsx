import { animate, AnimatePresence, motion, useMotionValue, useMotionValueEvent, useVelocity } from 'motion/react'
import { useEffect, useEffectEvent, useRef, type PointerEvent, type RefObject } from 'react'
import { cssVariable, mm } from '../book/style.ts'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'
import type { Geometry, Rect } from '../scene/geometry.ts'
import { playSound } from '../sound/player.ts'
import { DusterHandle, Feathers } from './Feathers.tsx'
import './duster.css'

const SORTS = [
  { sort: 'AUTHOR', label: 'Author' },
  { sort: 'TITLE', label: 'Title' },
  { sort: 'DATE', label: 'Date read' },
  { sort: 'RATING', label: 'Rating' },
  { sort: 'COLOR', label: 'Color' },
] as const

interface DusterProps {
  geometry: Geometry
  isInHand: boolean
  /** The place of the shelf under the duster on the screen, or `null`. */
  shelf: (Rect & { id: string; name: string }) | null
  /** The last sweep. A new number starts the motion. */
  sweep: { number: number; rect: Rect } | null
  handle: RefObject<HTMLButtonElement | null>
  onTake: (event: PointerEvent | null) => void
  onSort: (sort: string) => void
  onNextShelf: (step: 1 | -1) => void
  onHang: () => void
}

/** The feather duster. On its hook it is a button. Over a shelf, its paper tags are the sort orders. */
export function Duster(props: DusterProps) {
  const { geometry, isInHand, shelf, sweep, handle } = props
  const { mm: scale, duster: hook } = geometry
  const x = useMotionValue(hook.x)
  const y = useMotionValue(hook.y)
  const rotate = useMotionValue(0)
  const size = useMotionValue(1)
  // The feathers are soft, so they stay behind the handle and swing after a stop.
  const trail = useMotionValue(0)
  const speed = useVelocity(x)
  useMotionValueEvent(speed, 'change', (value) => {
    if (prefersReducedMotion()) return
    const limit = tokens['motion.sway'] * 1.8
    const angle = Math.max(-limit, Math.min(limit, value * 0.012)) * Math.cos((rotate.get() * Math.PI) / 180)
    animate(trail, angle, spring('motion.swing'))
  })
  /** The number of the running sweep, or 0. A sweep that another motion stopped never ends. */
  const activeSweep = useRef(0)
  const tags = useRef<HTMLDivElement>(null)

  const goTo = (point: { x: number; y: number }, angle: number, name: 'motion.follow' | 'motion.travel') => {
    animate(x, point.x, spring(name))
    animate(y, point.y, spring(name))
    animate(rotate, angle, spring(name === 'motion.follow' ? 'motion.settle' : 'motion.swing'))
  }

  const isFollowing = isInHand && !shelf
  useEffect(() => {
    if (!isFollowing) return
    const onMove = (event: globalThis.PointerEvent) => {
      goTo({ x: event.clientX, y: event.clientY - 30 * scale }, 24, 'motion.follow')
    }
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
    }
  })

  const settle = useEffectEvent(() => {
    if (isInHand) activeSweep.current = 0
    // Over a shelf, the duster is near the reader and holds all tags.
    animate(size, shelf ? 1.22 : 1, spring('motion.travel'))
    if (shelf) goTo({ x: shelf.left + shelf.width / 2 + 100 * scale, y: shelf.top + 34 * scale }, 90, 'motion.travel')
    else if (isInHand) goTo({ x: x.get() - 20 * scale, y: y.get() - 14 * scale }, 24, 'motion.travel')
    else if (activeSweep.current === 0) goTo(hook, 0, 'motion.travel')
  })
  useEffect(() => {
    settle()
  }, [shelf?.left, shelf?.top, shelf?.width, isInHand, hook.x, hook.y])

  const run = useEffectEvent(async () => {
    if (!sweep) return
    playSound('duster')
    if (prefersReducedMotion()) return
    const { number } = sweep
    activeSweep.current = number
    const { left, top, width, height } = sweep.rect
    const duration = seconds('motion.sweep')
    animate(rotate, [90, 130, 100, 135, 105, 130, 60], { duration })
    animate(y, [top + 30 * scale, top + height * 0.4, top + height * 0.3, top + height * 0.45, top + height * 0.35], { duration })
    await animate(x, [left + width, left + width * 0.7, left + width * 0.45, left + width * 0.2, left + 30 * scale], { duration })
    if (activeSweep.current !== number) return
    activeSweep.current = 0
    goTo(hook, 0, 'motion.travel')
  })
  const sweepNumber = sweep?.number
  useEffect(() => {
    if (sweepNumber !== undefined) void run()
  }, [sweepNumber])

  const shelfId = shelf?.id
  useEffect(() => {
    if (shelfId) tags.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [shelfId])

  const length = tokens['size.duster'] * scale
  return (
    <div className="duster-layer">
      <div className="duster-hook" style={{ left: hook.x, top: hook.y }} />
      <motion.div className="duster" style={{ x, y, rotate, scale: size }}>
        <button
          ref={handle}
          type="button"
          className="duster-handle"
          data-in-hand={isInHand}
          tabIndex={isInHand ? -1 : 0}
          style={{ width: length * 0.42, height: length }}
          aria-label="Feather duster: tidy up a shelf"
          onPointerDown={(event) => {
            if (event.button === 0 && !isInHand) props.onTake(event)
          }}
          onClick={(event) => {
            // A pointer click has a count, and `onPointerDown` handles it.
            if (event.detail === 0 && !isInHand) props.onTake(null)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            props.onTake(null)
          }}
        >
          <motion.div className="duster-feathers" style={{ rotate: trail }}>
            <Feathers />
          </motion.div>
          <DusterHandle />
        </button>
      </motion.div>
      <AnimatePresence>
        {shelf && (
          <motion.div
            key={shelf.id}
            ref={tags}
            role="menu"
            aria-label={`Sort the shelf ${shelf.name}`}
            className="duster-tags"
            style={{ left: shelf.left + shelf.width / 2, top: shelf.top + 34 * scale }}
            exit={{ opacity: 0 }}
            transition={{ duration: seconds('motion.fade') }}
            onKeyDown={(event) => {
              const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
              if (step) moveFocus(event.currentTarget, step)
              else if (event.key === 'ArrowDown') props.onNextShelf(1)
              else if (event.key === 'ArrowUp') props.onNextShelf(-1)
              else if (event.key === 'Tab') props.onHang()
              else return
              event.preventDefault()
            }}
          >
            {SORTS.map(({ sort, label }, index) => (
              <motion.button
                key={sort}
                type="button"
                role="menuitem"
                className="duster-tag"
                tabIndex={index === 0 ? 0 : -1}
                style={cssVariable('--string', mm(20 + ((index * 13) % 22)))}
                initial={{ rotate: tokens['motion.swing-angle'] - index * 6, y: -20 * scale, opacity: 0 }}
                animate={{ rotate: ((index * 7) % 5) - 2, y: 0, opacity: 1 }}
                whileHover={{ rotate: 0, y: 4 * scale }}
                whileFocus={{ rotate: 0, y: 4 * scale }}
                transition={spring('motion.swing', index * seconds('motion.stagger'))}
                onClick={() => {
                  props.onSort(sort)
                }}
              >
                <span className="duster-tag-paper">{label}</span>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      {sweep && !prefersReducedMotion() && <Dust key={sweep.number} rect={sweep.rect} scale={scale} />}
    </div>
  )
}

function moveFocus(menu: HTMLElement, step: number) {
  const items = [...menu.querySelectorAll('button')]
  const current = items.findIndex((item) => item === document.activeElement)
  items[(current + step + items.length) % items.length]?.focus()
}

/** The dust that the duster raises. It floats in the light of the lamp. */
function Dust({ rect, scale }: { rect: Rect; scale: number }) {
  return Array.from({ length: 22 }, (_, index) => {
    const start = ((index * 61) % 100) / 100
    return (
      <motion.i
        key={index}
        className="dust"
        style={{
          left: rect.left + rect.width * start,
          top: rect.top + rect.height * (0.3 + ((index * 37) % 40) / 100),
          scale: 0.5 + ((index * 29) % 10) / 10,
        }}
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.85, 0], x: (((index * 43) % 60) - 40) * scale, y: -(20 + ((index * 17) % 50)) * scale }}
        transition={{ duration: seconds('motion.dust') * (0.8 + ((index * 23) % 10) / 20),
          delay: (1 - start) * seconds('motion.sweep') * 0.7,
          ease: easing('easing.rise'),
        }}
      />
    )
  })
}
