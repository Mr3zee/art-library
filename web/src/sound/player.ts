import { tokens } from '../design/design.ts'
import { createNoiseBuffer, createOutput, recipes, type SoundName } from './recipes.ts'

interface Player {
  context: AudioContext
  output: AudioNode
  noise: AudioBuffer
}

/** More sounds of one kind at the same time are only louder. */
const MAX_AT_ONCE = 3
const SAME_MOMENT_SECONDS = 0.25
const CLOSE_AGAIN_MS = 300
const CLOSE_ATTEMPTS = 5

let player: Player | null = null
let isOn = false
/** The browser doesn't allow a sound before the first press of the user. */
let hasPressed = false
const lastStarts = new Map<SoundName, number[]>()

/** Turns all sounds on or off. A sound that plays now ends at once. The promise ends when a sound can play. */
export async function setSoundOn(value: boolean): Promise<void> {
  isOn = value
  if (value) await open()
  else await close()
}

/** Without sounds, the page has no audio context, so the audio thread of the browser has no work. */
async function open() {
  if (!hasPressed || document.hidden) return
  player ??= createPlayer()
  if (player?.context.state === 'suspended') await player.context.resume()
}

function createPlayer(): Player | null {
  try {
    const context = new AudioContext()
    return { context, output: createOutput(context, tokens), noise: createNoiseBuffer(context) }
  } catch {
    // A computer without an audio device has no sounds.
    return null
  }
}

/** The page is still for this long before the audio starts, in milliseconds. */
const QUIET_MS = 400

/**
 * Creates the audio before the first press. Chrome and Firefox stop the page for 100 to 200 ms to do it, so it must not come with the first
 * motion. The audio is suspended until the press, so it has no work. Call it when the room is ready.
 *
 * @param isBusy something moves, so the audio waits
 */
export function prepareAudio(isBusy: () => boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    timer = setTimeout(() => {
      if (player || hasPressed) return
      if (isBusy()) {
        wait()
        return
      }
      if (!isOn || document.hidden) return
      player = createPlayer()
      player?.context.suspend().catch(() => undefined)
    }, QUIET_MS)
  }
  wait()
  return () => {
    clearTimeout(timer)
  }
}

async function close() {
  const closing = player
  player = null
  lastStarts.clear()
  if (!closing) return
  const { context } = closing
  // Safari can ignore a close in the first moments of the audio, or never answer it. The audio thread then runs until the
  // page closes.
  for (let attempt = 0; attempt < CLOSE_ATTEMPTS && context.state !== 'closed'; attempt++) {
    void context.close().catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, CLOSE_AGAIN_MS))
  }
}

/**
 * Plays a sound. Nothing happens while the sounds are off, while the tab is hidden, and before the first
 * press of the user.
 *
 * @param weight the weight of the book, from 0 to 1
 * @param delay in seconds
 */
export function playSound(name: SoundName, { weight = 0.35, delay = 0 } = {}) {
  if (!isOn || document.hidden || player?.context.state !== 'running') return
  const { context, output, noise } = player
  const start = context.currentTime + 0.005 + delay
  const near = (lastStarts.get(name) ?? []).filter((time) => Math.abs(time - start) < SAME_MOMENT_SECONDS)
  if (near.length >= MAX_AT_ONCE) return
  lastStarts.set(name, [...near, start])
  try {
    recipes[name]({ context, output, noise, start, tokens, weight })
  } catch (error) {
    // The action of the user goes on without its sound.
    console.error(error)
  }
}

/** Starts the audio with the first press. Returns the function that ends it. */
export function startAudio(): () => void {
  const onPress = () => {
    hasPressed = true
    if (isOn && player?.context.state !== 'running') void open()
  }
  const onVisibility = () => {
    if (document.hidden) void player?.context.suspend()
    else if (isOn && player) void player.context.resume()
  }
  // The capture phase comes before the action that plays the first sound.
  window.addEventListener('pointerdown', onPress, true)
  window.addEventListener('keydown', onPress, true)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('keydown', onPress, true)
    document.removeEventListener('visibilitychange', onVisibility)
    void close()
  }
}
