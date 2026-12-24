import { chromium, firefox, test as base, webkit, type Browser, type BrowserContext, type BrowserContextOptions } from '@playwright/test'
import { launchOptions, type Engine } from '../scripts/browserArgs.ts'
import { ROOM_WITHOUT_CARD } from '../src/world/findWebGl.ts'
import { fastClock } from './clock.ts'

/**
 * No test makes a sound on the computer. Everything that a page plays goes through a volume of 0 before it reaches the
 * speakers, in each browser. The audio graph runs as usual, so a test can look at it. The browsers of
 * `playwright.config.ts` are also mute by their own options, when they have one.
 */
function silence() {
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

const LOCAL = ['localhost', '127.0.0.1']
const isOutside = ({ protocol, hostname }: URL) => /^(?:https?|wss?):$/.test(protocol) && !LOCAL.includes(hostname)

/**
 * Prepares each automated browser, also the one of a script: `await prepare(await browser.newContext())`, before the first page opens.
 * Its pages are silent, and each request to another host than this computer fails. The books of the demo have the addresses of
 * real covers, so without this rule a page asks a public server for them.
 */
export async function prepare(context: BrowserContext, { allowOtherHosts = false } = {}): Promise<BrowserContext> {
  await context.addInitScript(silence)
  // The CI has no graphics card. A person would see a note in place of the room.
  await context.addInitScript((name) => { Object.assign(window, { [name]: true }) }, ROOM_WITHOUT_CARD)
  if (!allowOtherHosts) {
    await context.route(isOutside, (route) => route.abort())
    await context.routeWebSocket(isOutside, (socket) => socket.close())
  }
  return context
}

const TYPES = { chromium, firefox, webkit }

/**
 * Starts the browser of a script. It opens no window, and it draws with the graphics card. Every script uses this function or
 * `launchProfile`, and `noWindows.test.ts` checks it. Give each context to `prepare`.
 *
 * @param options with `software`, Chromium draws with the processor
 */
export const launch = (engine: Engine, options: { software?: boolean } = {}): Promise<Browser> => TYPES[engine].launch(launchOptions(engine, options))

/** Starts a browser with a profile that stays on the disk, for a measurement of a second visit. Its context is ready: it is prepared. */
export const launchProfile = async (engine: Engine, directory: string, { software = false, ...context }: { software?: boolean } & Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'> = {}): Promise<BrowserContext> =>
  prepare(await TYPES[engine].launchPersistentContext(directory, { ...context, ...launchOptions(engine, { software }) }))

/** How much faster than on a screen the frames of a motion come, see `clock.ts`. `scripts/scale.ts` sets it. */
const SPEED = Number(process.env['SCALE_SPEED'] ?? 1)

/** Use this `test` in all files, so no page can forget it. */
export const test = base.extend<{ clock: 'fast' | 'real' }>({
  clock: ['fast', { option: true }],
  context: async ({ context, clock }, provide, { tags }) => {
    await prepare(context)
    // A test with the tag `ALONE` of `room.ts` measures.
    if (clock === 'fast' && !tags.includes('@alone') && SPEED > 1) await context.addInitScript(fastClock, SPEED)
    await provide(context)
  },
})
