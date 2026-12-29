import { chromium, firefox, test as base, webkit, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test'
import { launchOptions, type Engine } from '../scripts/browserArgs.ts'
import { ROOM_WITHOUT_CARD } from '../src/world/findWebGl.ts'
import { fastClock, SCREEN_FRAME } from './clock.ts'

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

/**
 * The app reads the memory of the device in gigabytes, see `canPrepareAhead`. With little memory, no second room gets ready in the background, so the lamp of the
 * way sign and the numbers of the graphics card change only with an input of the test.
 */
function setMemory(memory: number) {
  Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => memory, configurable: true })
}

const LOCAL = ['localhost', '127.0.0.1']
const isOutside = ({ protocol, hostname }: URL) => /^(?:https?|wss?):$/.test(protocol) && !LOCAL.includes(hostname)

/**
 * Prepares each automated browser, also the one of a script: `await prepare(await browser.newContext())`, before the first page opens.
 * Its pages are silent, and each request to another host than this computer fails. The books of the demo have the addresses of
 * real covers, so without this rule a page asks a public server for them.
 */
export async function prepare(context: BrowserContext, { allowOtherHosts = false, preparesAhead = false } = {}): Promise<BrowserContext> {
  await context.addInitScript(setMemory, preparesAhead ? 8 : 2)
  await context.addInitScript(silence)
  // The CI has no graphics card. A person would see a note in place of the room.
  await context.addInitScript((name) => { Object.assign(window, { [name]: true }) }, ROOM_WITHOUT_CARD)
  if (!allowOtherHosts) {
    await context.route(isOutside, (route) => route.abort())
    await context.routeWebSocket(isOutside, (socket) => socket.close())
  }
  return context
}

/** Takes WebGL away from the pages that open from now on. They show the lists in place of the room. */
export const removeWebGl = (target: Page | BrowserContext) =>
  target.addInitScript(() => {
    const getContext = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (this: HTMLCanvasElement, ...values: unknown[]) => unknown
    Reflect.set(HTMLCanvasElement.prototype, 'getContext', function (this: HTMLCanvasElement, type: string, ...values: unknown[]) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...values)
    })
  })

const TYPES = { chromium, firefox, webkit }

/**
 * Starts the browser of a script. It opens no window, and it draws with the graphics card. Every script uses this function or
 * `launchProfile`, and `noWindows.test.ts` checks it. Give each context to `prepare`.
 *
 * @param options see `launchOptions`
 */
export const launch = (engine: Engine, options: { software?: boolean; isSteady?: boolean } = {}): Promise<Browser> => TYPES[engine].launch(launchOptions(engine, options))

/** Starts a browser with a profile that stays on the disk, for a measurement of a second visit. Its context is ready: it is prepared. */
export const launchProfile = async (engine: Engine, directory: string, { software = false, ...context }: { software?: boolean } & Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'> = {}): Promise<BrowserContext> =>
  prepare(await TYPES[engine].launchPersistentContext(directory, { ...context, ...launchOptions(engine, { software }) }))

type Clock = 'fast' | 'counted' | 'real'
const clocks = new WeakMap<BrowserContext, Clock>()
/** The clock that a test asked for. The context of a script has none. */
export const clockOf = (context: BrowserContext) => clocks.get(context)

/** How much faster than on a screen the frames of a motion come, see `clock.ts`. `scripts/scale.ts` sets it. */
const SPEED = Number(process.env['SCALE_SPEED'] ?? 1)

/** Longer than on a screen, because a frame without a graphics card needs up to 1 second, and shorter than the longest step of a motion. */
const COUNTED_FRAME = process.env['CI'] ? 50 : SCREEN_FRAME

/**
 * Use this `test` in all files, so no page can forget it.
 *
 * `clock`: the CI and `pnpm test:scale` have the real clock in place of the `fast` one. A test that compares times or steps of a motion takes the
 * `counted` one: there too, each frame has the same time for the page, so a slow computer changes nothing. A long `pass` needs it too.
 *
 * `preparesAhead`: the next room gets ready in the background, as on a laptop. Without it, it gets ready with an input, as on a device with little memory.
 *
 * A test with `holdClock` and `stepClock` also takes the `counted` clock, because the real one has neither. A step is a frame of a screen, also in the CI.
 */
export const test = base.extend<{ clock: Clock; preparesAhead: boolean }>({
  clock: ['fast', { option: true }],
  preparesAhead: [false, { option: true }],
  context: async ({ context, clock, preparesAhead }, provide, { tags }) => {
    await prepare(context, { preparesAhead })
    clocks.set(context, clock)
    // A test with the tag `ALONE` of `room.ts` measures.
    const isFast = clock === 'fast' && !tags.includes('@alone') && SPEED > 1
    if (isFast || clock === 'counted') await context.addInitScript(fastClock, { speed: SPEED, frame: clock === 'counted' ? COUNTED_FRAME : SCREEN_FRAME, step: SCREEN_FRAME })
    await provide(context)
  },
})
