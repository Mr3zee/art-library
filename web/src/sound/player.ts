import { tokens } from '../design/design.ts'
import { createNoiseBuffer, createOutput, recipes, type SoundName } from './recipes.ts'

interface Player {
  context: AudioContext
  output: AudioNode
  noise: AudioBuffer
}

let player: Player | null = null
let isOn = false

/** Turns all sounds on or off. A sound that plays now ends at once. The promise ends when a sound can play. */
export async function setSoundOn(value: boolean): Promise<void> {
  isOn = value
  if (!player) return
  if (value && !document.hidden) await player.context.resume()
  else await player.context.suspend()
}

/**
 * Plays a sound. Nothing happens while the sounds are off, while the tab is hidden, and before the first
 * press of the user, because a browser doesn't allow a sound before it.
 *
 * @param weight the weight of the book, from 0 to 1
 * @param delay in seconds
 */
export function playSound(name: SoundName, { weight = 0.35, delay = 0 } = {}) {
  if (!isOn || document.hidden || player?.context.state !== 'running') return
  const { context, output, noise } = player
  recipes[name]({ context, output, noise, start: context.currentTime + 0.005 + delay, tokens, weight })
}

/** Starts the audio with the first press. Returns the function that ends it. */
export function startAudio(): () => void {
  const onPress = () => {
    if (!player) {
      try {
        const context = new AudioContext()
        player = { context, output: createOutput(context, tokens), noise: createNoiseBuffer(context) }
      } catch {
        // A computer without an audio device has no sounds.
        return
      }
    }
    if (isOn && !document.hidden && player.context.state === 'suspended') void player.context.resume()
  }
  const onVisibility = () => {
    void setSoundOn(isOn)
  }
  // The capture phase comes before the action that plays the first sound.
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('keydown', onPress, true)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('keydown', onPress, true)
    document.removeEventListener('visibilitychange', onVisibility)
    void player?.context.close()
    player = null
  }
}
