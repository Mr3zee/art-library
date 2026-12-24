import type { BrowserContext, Page } from '@playwright/test'
import type { Object3D, SpotLight } from 'three'
import type {} from './room.ts'

/** One frame that the room drew. */
export interface FrameRecord {
  /** The time since the frame before in the same motion, or `null` for the first one after a rest. */
  interval: number | null
  /** The time of the script: the motions and the calls of the graphics card. */
  script: number
  drawCalls: number
  triangles: number
  /** The pictures of the shadows that this frame drew again. */
  shadows: number
  /** The bytes that the page gave to the graphics card for the buffers and for the textures. */
  bufferBytes: number
  textureBytes: number
  /** The commits of React since the frame before. */
  commits: number
  /** Compiled programs. */
  programs: number
  /** The pixels for one CSS pixel, see `quality.ts`. */
  ratio: number
}

export interface Recording {
  frames: FrameRecord[]
  /** The time from the first input event to the end of the first frame after it, or `null` without an input. */
  inputDelay: number | null
  /** What the page did between the input and that frame. The numbers don't depend on the speed of the computer. */
  beforeAnswer: { commits: number; layoutReads: number } | null
  /** The times of the graphics card for the frames that it answered, in milliseconds. */
  graphics: number[]
}

/** Counts the commits of React, also in a build for production. Add it before the page opens. */
export function countCommits() {
  const hook = { commits: 0, supportsFiber: true, isDisabled: false, inject: () => 1, onCommitFiberUnmount: () => undefined, onPostCommitFiberRoot: () => undefined, onCommitFiberRoot: () => { hook.commits++ } }
  Object.assign(window, { __REACT_DEVTOOLS_GLOBAL_HOOK__: hook })
}

/** Counts the programs that the page gives to the graphics card, also the ones that it throws away. Add it before the page opens. */
export function countPrograms() {
  const counter = { programs: 0 }
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>
  const link = proto['linkProgram'] as (program: WebGLProgram) => void
  proto['linkProgram'] = function (this: WebGL2RenderingContext, program: WebGLProgram) {
    counter.programs++
    link.call(this, program)
  }
  Object.assign(window, { programCounter: counter })
}

/**
 * Makes the graphics card `times` slower: it draws each frame so many times. The stand-in for the graphics chip of an average laptop, see
 * "Performance budgets" in `docs/architecture.md`. Add it before `installRecorder`.
 */
export const slowGraphics = (context: BrowserContext, times: number) =>
  context.addInitScript((times) => {
    // The room puts its probe on the window before its first frame. So the measurement behind the shutter sees the slow card too.
    const assign = Object.assign
    Object.assign = (target: object, ...sources: object[]) => {
      const result = assign(target, ...sources) as unknown
      if (target === window && sources.some((source) => 'room' in source)) slowDown()
      return result
    }
    const slowDown = () => {
      const { engine } = window.room
      const { renderer } = engine
      const gl = renderer.getContext() as WebGL2RenderingContext
      const texture = gl.createTexture()
      const other = gl.createFramebuffer()
      renderer.state.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, other)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null)
      const draw = renderer.render.bind(renderer)
      renderer.render = (...values: Parameters<typeof draw>) => {
        const target = renderer.getRenderTarget()
        const { shadowMap } = renderer
        const { key, moon } = engine.objects.lamp as unknown as { key: SpotLight; moon: SpotLight }
        const [hasShadows, hasKey, hasMoon] = [shadowMap.needsUpdate, key.shadow.needsUpdate, moon.shadow.needsUpdate]
        draw(...values)
        for (let count = 1; count < times && target === null; count++) {
          // Without another target between them, the card may drop a picture that nobody sees.
          renderer.state.bindFramebuffer(gl.FRAMEBUFFER, other)
          gl.clear(gl.COLOR_BUFFER_BIT)
          renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null)
          shadowMap.needsUpdate = hasShadows
          ;[key.shadow.needsUpdate, moon.shadow.needsUpdate] = [hasKey, hasMoon]
          draw(...values)
        }
      }
    }
  }, times)

/** Starts the counters of the frames. The room needs to be there. */
export async function installRecorder(page: Page, { hasTimer = false } = {}) {
  await page.evaluate((hasTimer) => {
    const { engine } = window.room
    const { renderer } = engine
    const gl = renderer.getContext() as WebGL2RenderingContext
    const hook = (Reflect.get(window, '__REACT_DEVTOOLS_GLOBAL_HOOK__') ?? { commits: 0 }) as { commits: number }
    let frames: FrameRecord[] = []
    let graphics: number[] = []
    let bufferBytes = 0
    let textureBytes = 0
    let programs = 0
    let commits = hook.commits
    let input: number | null = null
    let inputDelay: number | null = null
    let beforeAnswer: Recording['beforeAnswer'] = null
    let layoutReads = 0
    let atInput = { commits: 0, layoutReads: 0 }
    // Each of these questions makes the browser compute the layout when something changed before it.
    for (const [owner, names] of [[Element.prototype, ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft']], [HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft']]] as const) {
      for (const name of names) {
        const own = Object.getOwnPropertyDescriptor(owner, name)
        if (own?.get) Object.defineProperty(owner, name, { ...own, get(this: Element) { layoutReads++; return own.get?.call(this) as unknown } })
      }
    }
    const element = Element.prototype as unknown as Record<string, unknown>
    const measure = element['getBoundingClientRect'] as () => DOMRect
    element['getBoundingClientRect'] = function (this: Element) { layoutReads++; return measure.call(this) }

    const wrap = (name: string, before: (...values: unknown[]) => void) => {
      const own = Reflect.get(gl, name) as (...values: unknown[]) => unknown
      Reflect.set(gl, name, (...values: unknown[]) => {
        before(...values)
        return own.apply(gl, values)
      })
    }
    const sizeOf = (data: unknown) => (typeof data === 'number' ? data : ArrayBuffer.isView(data) || data instanceof ArrayBuffer ? data.byteLength : 0)
    wrap('bufferData', (_, data, __, ___, length) => { bufferBytes += length && ArrayBuffer.isView(data) ? Number(length) * ((data as Uint8Array).BYTES_PER_ELEMENT) : sizeOf(data) })
    wrap('bufferSubData', (_, __, data, ___, length) => { bufferBytes += length && ArrayBuffer.isView(data) ? Number(length) * ((data as Uint8Array).BYTES_PER_ELEMENT) : sizeOf(data) })
    wrap('linkProgram', () => { programs++ })
    const pictureSize = (name: string, values: unknown[]) => {
      // The part of a texture: (target, level, x, y, width, height, format, type, data).
      if (name === 'texSubImage2D' && values.length >= 9) return Number(values[4]) * Number(values[5]) * 4
      const last = values.at(-1)
      if (last instanceof HTMLCanvasElement || last instanceof HTMLImageElement || last instanceof ImageBitmap || last instanceof OffscreenCanvas) return last.width * last.height * 4
      return sizeOf(last)
    }
    for (const name of ['texImage2D', 'texSubImage2D']) wrap(name, (...values) => { if (values.at(-1) !== null) textureBytes += pictureSize(name, values) })

    const timer = hasTimer ? (gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null) : null
    const queries: WebGLQuery[] = []
    const readQueries = () => {
      if (!timer) return
      for (let query = queries[0]; query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) as boolean; query = queries[0]) {
        queries.shift()
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) graphics.push(Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6)
        gl.deleteQuery(query)
      }
    }

    let start = 0
    /** The browser gives all scripts of one frame the same time, so a late start of the script doesn't look like a long frame. */
    const frameTime = () => Number(document.timeline.currentTime ?? performance.now())
    let time = 0
    let last: number | null = null
    let shadows = 0
    const tick = engine.tick.bind(engine)
    engine.tick = (seconds) => {
      start = performance.now()
      time = frameTime()
      tick(seconds)
      shadows = 0
    }
    const draw = renderer.render.bind(renderer)
    /** All lights with shadows, also a new one that this file doesn't know. The scene has the same ones all the time. */
    let lights: SpotLight[] | null = null
    const findLights = (scene: Object3D) => {
      const found: SpotLight[] = []
      scene.traverse((object) => { if ('isLight' in object && object.castShadow) found.push(object as SpotLight) })
      return found
    }
    renderer.render = (...values: Parameters<typeof draw>) => {
      // Another picture, for example the light around the furniture, isn't a frame.
      if (renderer.getRenderTarget() !== null) {
        draw(...values)
        return
      }
      if (renderer.shadowMap.needsUpdate || renderer.shadowMap.autoUpdate) shadows += (lights ??= findLights(values[0])).filter(({ intensity, shadow }) => intensity > 0 && (shadow.needsUpdate || shadow.autoUpdate)).length
      const query = timer ? gl.createQuery() : null
      if (timer && query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      draw(...values)
      if (timer && query) gl.endQuery(timer.TIME_ELAPSED_EXT)
      if (query) queries.push(query)
      const end = performance.now()
      if (input !== null && inputDelay === null) {
        inputDelay = end - input
        beforeAnswer = { commits: hook.commits - atInput.commits, layoutReads: layoutReads - atInput.layoutReads }
      }
      if (start === 0) return
      const { info } = renderer
      frames.push({ interval: last === null ? null : time - last, script: end - start, drawCalls: info.render.calls, triangles: info.render.triangles, shadows, bufferBytes, textureBytes, commits: hook.commits - commits, programs, ratio: renderer.getPixelRatio() })
      last = engine.motor.isMoving ? time : null
      commits = hook.commits
      bufferBytes = textureBytes = programs = 0
      start = 0
      readQueries()
    }
    for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, (event) => {
      if (input !== null) return
      input = event.timeStamp
      atInput = { commits: hook.commits, layoutReads }
    }, { capture: true, passive: true })
    Object.assign(window, {
      recorder: {
        start: () => {
          readQueries()
          frames = []
          graphics = []
          input = inputDelay = last = beforeAnswer = null
          commits = hook.commits
          bufferBytes = textureBytes = programs = 0
        },
        stop: () => {
          readQueries()
          return { frames, graphics, inputDelay, beforeAnswer }
        },
      },
    })
  }, hasTimer)
}

const recorder = (page: Page, name: 'start' | 'stop') =>
  page.evaluate((name) => (Reflect.get(window, 'recorder') as Record<typeof name, () => Recording>)[name](), name)

/** Records the frames of an action until the room is at rest. */
export async function record(page: Page, action: () => Promise<void>, rest: (page: Page) => Promise<void>): Promise<Recording> {
  await recorder(page, 'start')
  await action()
  await rest(page)
  return recorder(page, 'stop')
}

export const percentile = (values: readonly number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0
