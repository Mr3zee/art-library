import { test as base } from '@playwright/test'
import { fastClock } from './clock.ts'

/**
 * No test makes a sound on the computer. Everything that a page plays goes through a volume of 0 before it reaches the
 * speakers, in each browser. The audio graph runs as usual, so a test can look at it. The browsers of
 * `playwright.config.ts` are also mute by their own options, when they have one.
 */
export function silence() {
  const connect = Reflect.get(AudioNode.prototype, 'connect') as (this: AudioNode, ...values: unknown[]) => unknown
  const contexts: BaseAudioContext[] = []
  Object.assign(window, { audioContexts: contexts, silent: true })
  Reflect.set(AudioNode.prototype, 'connect', function (this: AudioNode, target: unknown, ...values: unknown[]) {
    if (!(target instanceof AudioDestinationNode)) return connect.call(this, target, ...values)
    if (!contexts.includes(this.context)) contexts.push(this.context)
    const nothing = this.context.createGain()
    nothing.gain.value = 0
    connect.call(this, nothing)
    return connect.call(nothing, target)
  })
}

/** How much faster than on a screen the frames of a motion come, see `clock.ts`. `scripts/scale.ts` sets it. */
const SPEED = Number(process.env['SCALE_SPEED'] ?? 1)

/** Use this `test` in all files, so no page can forget it. */
export const test = base.extend<{ clock: 'fast' | 'real' }>({
  clock: ['fast', { option: true }],
  context: async ({ context, clock }, provide, { tags }) => {
    await context.addInitScript(silence)
    // `room.ts` has these tags.
    const isReal = clock === 'real' || tags.includes('@alone') || tags.includes('@real-clock')
    if (!isReal && SPEED > 1) await context.addInitScript(fastClock, SPEED)
    await provide(context)
  },
})
