import { motion } from 'motion/react'
import { tokens } from '../design/design.ts'
import { useRoomMotion } from './roomMotion.ts'
import { spring } from '../design/motion.ts'

interface LampProps {
  x: number
  /** The size of one millimeter in pixels. */
  scale: number
  isLit: boolean
  /** The reason why the library didn't load. The lamp is off, and its cord loads the library again. */
  failure: string | null
  onPull: () => void
}

/** The hanging lamp. Its light shows that the library is loaded. */
export function Lamp({ x, scale, isLit, failure, onPull }: LampProps) {
  const { swing } = useRoomMotion()
  return (
    <motion.div className="lamp" style={{ left: x, rotate: swing }} data-lit={isLit}>
      <div className="lamp-cable" />
      <div className="lamp-inside" />
      <div className="lamp-shade" />
      <div className="lamp-bulb" />
      <motion.button
        type="button"
        className="lamp-cord"
        aria-label={failure ? `${failure} Pull the cord to load the library again` : 'Lamp cord: load the library again'}
        whileTap={{ y: tokens['motion.cord'] * scale }}
        transition={spring('motion.swing')}
        onClick={onPull}
      />
    </motion.div>
  )
}

/** A slip of paper on the wall below the lamp. */
export function PinnedNote({ x, text }: { x: number; text: string }) {
  return (
    <motion.div
      className="pinned-note"
      style={{ left: x }}
      initial={{ rotate: -tokens['motion.swing-angle'], opacity: 0, y: '-40%' }}
      animate={{ rotate: -2, opacity: 1, y: 0 }}
      exit={{ rotate: tokens['motion.swing-angle'] / 2, opacity: 0, y: '140%' }}
      transition={spring('motion.swing')}
    >
      {text}
    </motion.div>
  )
}
