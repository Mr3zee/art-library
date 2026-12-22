import { motionValue, useMotionValueEvent, type MotionValue } from 'motion/react'
import { createContext, useContext, useLayoutEffect, type RefObject } from 'react'
import type { Geometry } from './geometry.ts'

/** The slow motions of the whole room. Each object that they move reads them without a new render. */
export interface RoomMotion {
  /** The angle of the lamp in degrees. */
  swing: MotionValue<number>
  /** The shift of the shadows in pixels, against the motion of the lamp. */
  shadow: MotionValue<number>
  /** The shift of the camera in pixels. It follows the pointer a little. */
  cameraX: MotionValue<number>
  cameraY: MotionValue<number>
}

export const RoomMotionContext = createContext<RoomMotion>({
  swing: motionValue(0),
  shadow: motionValue(0),
  cameraX: motionValue(0),
  cameraY: motionValue(0),
})

export function useRoomMotion(): RoomMotion {
  return useContext(RoomMotionContext)
}

/**
 * Sets the vanishing point of an element with a perspective. A point on the front plane of the room doesn't
 * move with the camera, so the camera has no effect on the layout and on the pointer.
 */
export function useCamera(element: RefObject<HTMLElement | null>, geometry: Geometry, left: number, top: number) {
  const { cameraX, cameraY } = useRoomMotion()
  const apply = () => {
    if (!element.current) return
    const x = geometry.camera.x - left + cameraX.get()
    const y = geometry.camera.y - top + cameraY.get()
    element.current.style.setProperty('perspective-origin', `${x.toFixed(1)}px ${y.toFixed(1)}px`)
  }
  useLayoutEffect(apply)
  useMotionValueEvent(cameraX, 'change', apply)
  useMotionValueEvent(cameraY, 'change', apply)
}
