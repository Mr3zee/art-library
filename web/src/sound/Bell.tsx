import { createSettingsViewModel } from 'art-library-client'
import { animate, motion, useMotionValue } from 'motion/react'
import { useEffect } from 'react'
import { tokens } from '../design/design.ts'
import { easing, prefersReducedMotion, seconds, spring } from '../design/motion.ts'
import { useViewModel } from '../useViewModel.ts'
import { playSound, setSoundOn, startAudio } from './player.ts'
import './bell.css'

/**
 * A small brass bell on the wall: the switch for the sounds. A felt hood over the bell means that the room is
 * silent. It is temporary until the settings drawer has the switch.
 */
export function Bell({ x, y }: { x: number; y: number }) {
  const [settings, model] = useViewModel(createSettingsViewModel)
  const swing = useMotionValue(0)
  useEffect(startAudio, [])
  useEffect(() => {
    void setSoundOn(settings.isSoundOn)
  }, [settings.isSoundOn])

  return (
    <button
      type="button"
      className="bell"
      role="switch"
      aria-checked={settings.isSoundOn}
      aria-label="Sounds"
      style={{ left: x, top: y }}
      onClick={() => {
        model.toggleSound()
        if (!settings.isSoundOn) {
          void setSoundOn(true).then(() => {
            playSound('cord')
          })
        }
        if (prefersReducedMotion()) return
        const angle = tokens['motion.swing-angle'] * 0.5
        animate(swing, [0, angle, -angle * 0.7, angle * 0.4, -angle * 0.2, 0], {
          duration: seconds('motion.shake') * 2,
          ease: easing('easing.pendulum'),
        })
      }}
    >
      <span className="bell-bracket" />
      <motion.span className="bell-body" style={{ rotate: swing }}>
        <span className="bell-clapper" />
        <span className="bell-brass" />
        <motion.span
          className="bell-hood"
          initial={false}
          animate={{ y: settings.isSoundOn ? '-70%' : '0%', opacity: settings.isSoundOn ? 0 : 1 }}
          transition={spring('motion.settle')}
        />
      </motion.span>
    </button>
  )
}
