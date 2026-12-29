import { registerHooks } from 'node:module'

/** Files that a bundler understands and Node doesn't. */
registerHooks({
  resolve(specifier, context, next) {
    // Only the bundler knows the version of the app.
    if (specifier.endsWith('/version.ts')) return { url: 'data:text/javascript,export const VERSION = ""', shortCircuit: true }
    if (specifier.startsWith('@fontsource') || specifier.endsWith('.css')) return { url: 'data:text/javascript,', shortCircuit: true }
    if (specifier.endsWith('.json')) return { ...next(specifier, { ...context, importAttributes: { type: 'json' } }), importAttributes: { type: 'json' } }
    return next(specifier, context)
  },
})

/** An object that accepts each call and each property. */
function anything(known: object = {}): unknown {
  const target = Object.assign(() => undefined, known)
  return new Proxy(target, {
    get: (object, key) => {
      if (key in known) return Reflect.get(object, key) as unknown
      if (key === Symbol.toPrimitive) return () => 0
      if (key === Symbol.iterator) return function* () { /* It is empty. */ }
      if (key === 'then') return undefined
      return anything()
    },
    set: (_, key, value) => { (known as Record<PropertyKey, unknown>)[key] = value; Reflect.set(target, key, value); return true },
    apply: () => anything(),
    construct: () => anything() as object,
  })
}
export { anything }

const context = () => {
  const data = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(Math.max(1, width * height * 4)) })
  return anything({
    measureText: (text: string) => ({ width: text.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    createImageData: data,
    getImageData: (_x: number, _y: number, width: number, height: number) => data(width, height),
  })
}
const element = () => {
  const own = context()
  return anything({ width: 300, height: 150, style: { setProperty: () => undefined }, dataset: {}, getContext: () => own, className: '' })
}
const define = (name: string, value: unknown) => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }) }
const events = { addEventListener: () => undefined, removeEventListener: () => undefined }
define('document', anything({ createElement: element, createElementNS: element, hidden: false, fonts: anything({ load: () => Promise.resolve([]), ready: Promise.resolve() }), ...events }))
define('window', globalThis)
define('Element', class { readonly isFake = true })
define('WheelEvent', { DOM_DELTA_PIXEL: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 })
Object.assign(globalThis, { innerWidth: 1150, innerHeight: 650, devicePixelRatio: 1, ...events, matchMedia: () => ({ matches: false, ...events }) })
define('Image', class { set src(_: string) { /* No picture loads. */ } })
define('Path2D', class { roundRect() { /* Nothing draws. */ } })
define('OffscreenCanvas', class { getContext() { return context() } })

/** The time of the tests. It goes on only with `advance`, so each run is the same on each machine. */
let now = 0
let lastId = 0
const timers = new Map<number, { at: number; run: () => void }>()
let frames = new Map<number, () => void>()
define('setTimeout', (run: (...values: unknown[]) => void, wait = 0, ...values: unknown[]) => {
  timers.set(++lastId, { at: now + Math.max(0, wait), run: () => { run(...values) } })
  return lastId
})
define('clearTimeout', (id: number) => { timers.delete(id) })
define('requestAnimationFrame', (run: () => void) => { frames.set(++lastId, run); return lastId })
define('cancelAnimationFrame', (id: number) => { frames.delete(id) })
Object.defineProperty(performance, 'now', { value: () => now })
const START = Date.UTC(2030, 0, 1)
Date.now = () => START + now
// The Kotlin code asks `new Date()` for the time, for example for the answers to a list of books.
const RealDate = Date
define('Date', new Proxy(RealDate, { construct: (target, values: unknown[], newTarget) => Reflect.construct(target, values.length > 0 ? values : [START + now], newTarget) as object }))

/** Ends all work that waits for nothing, for example the coroutines of the view models. */
export const settle = () => new Promise<void>((resolve) => { setImmediate(resolve) })

/** Lets the time go on and runs the timers and the frame callbacks. */
export async function advance(milliseconds: number) {
  now += milliseconds
  for (;;) {
    const due = [...timers].filter(([, { at }]) => at <= now).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
    if (due.length === 0) break
    for (const [id, { run }] of due) if (timers.delete(id)) run()
    await settle()
  }
  await settle()
  const ready = frames
  frames = new Map()
  for (const run of ready.values()) run()
}

/** A renderer that draws nothing. It knows which pictures it has, because some things wait for theirs. */
export function createRenderer() {
  const known = new WeakMap<object, { __version?: number }>()
  const get = (thing: object) => {
    const found = known.get(thing) ?? (anything({ __version: undefined }) as { __version?: number })
    known.set(thing, found)
    return found
  }
  return anything({ properties: { get }, initTexture: (picture: { version: number }) => { get(picture).__version = picture.version }, coordinateSystem: 2000, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, autoClear: true, toneMapping: 0, xr: { enabled: false }, shadowMap: { autoUpdate: false, needsUpdate: false }, capabilities: { getMaxAnisotropy: () => 4, maxTextureSize: 8192, isWebGL2: true }, getPixelRatio: () => 1, info: { programs: [], render: {}, memory: {} } })
}
