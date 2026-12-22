import { motion } from 'motion/react'
import { spring } from '../design/motion.ts'

interface LampProps {
  x: number
  isLit: boolean
  /** The reason why the library didn't load. The lamp is off, and its cord loads the library again. */
  failure: string | null
  onPull: () => void
}

/** The hanging lamp. Its light shows that the library is loaded. */
export function Lamp({ x, isLit, failure, onPull }: LampProps) {
  return (
    <div className="lamp" style={{ left: x }} data-lit={isLit}>
      <div className="lamp-cable" />
      <div className="lamp-shade" />
      <div className="lamp-bulb" />
      <motion.button
        type="button"
        className="lamp-cord"
        aria-label={failure ? `${failure} Pull the cord to load the library again` : 'Lamp cord: load the library again'}
        whileTap={{ y: 14 }}
        transition={spring('motion.swing')}
        onClick={onPull}
      />
    </div>
  )
}

/** A slip of paper on the wall below the lamp. */
export function PinnedNote({ x, text }: { x: number; text: string }) {
  return (
    <motion.div
      className="pinned-note"
      role="status"
      style={{ left: x }}
      initial={{ rotate: -24, opacity: 0, y: -30 }}
      animate={{ rotate: -2, opacity: 1, y: 0 }}
      exit={{ rotate: 14, opacity: 0, y: 120 }}
      transition={spring('motion.swing')}
    >
      {text}
    </motion.div>
  )
}
