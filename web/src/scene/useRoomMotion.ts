import { animate, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useMemo } from 'react'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'
import type { Geometry } from './geometry.ts'
import type { RoomMotion } from './roomMotion.ts'

/** A pendulum: each swing is smaller than the one before. */
const PENDULUM = [0, 1, -0.82, 0.63, -0.46, 0.31, -0.18, 0.08, 0]

/** Creates the motion of the lamp and of the camera. */
export function useRoomMotionSource(geometry: Geometry): { motion: RoomMotion; swingLamp: () => void } {
  const swing = useMotionValue(0)
  const cameraX = useMotionValue(0)
  const cameraY = useMotionValue(0)
  const reach = tokens['light.sway'] * geometry.mm
  const shadow = useTransform(swing, (angle) => (-angle / tokens['motion.lamp-angle']) * reach * 0.4)

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || prefersReducedMotion()) return
      const limit = tokens['scene.parallax'] * geometry.mm
      animate(cameraX, (event.clientX / geometry.width - 0.5) * 2 * limit, spring('motion.camera'))
      animate(cameraY, (event.clientY / geometry.height - 0.5) * 1.4 * limit, spring('motion.camera'))
    }
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
    }
  }, [geometry, cameraX, cameraY])

  const motion = useMemo(() => ({ swing, shadow, cameraX, cameraY }), [swing, shadow, cameraX, cameraY])
  return {
    motion,
    swingLamp: () => {
      if (prefersReducedMotion()) return
      const angles = PENDULUM.map((share) => share * tokens['motion.lamp-angle'])
      animate(swing, [swing.get(), ...angles.slice(1)], { duration: seconds('motion.lamp'), ease: easing('easing.pendulum') })
    },
  }
}
