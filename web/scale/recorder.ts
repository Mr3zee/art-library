import type { BrowserContext, Page } from '@playwright/test'
import type {} from './room.ts'

/**
 * The most that one frame of any motion costs, with 2,000 books in a window of 1150x650 with one pixel for one. The numbers don't depend on the
 * speed of the computer. A bound for a number that grows with the room is about 10 percent above the value of today. The others are exact.
 *
 * To raise a bound on purpose, see "Performance budgets" in `docs/architecture.md`.
 */
export const FRAME_BUDGETS = {
  /** Pictures of the shadows. Each one draws the things of the room again. */
  shadows: 2,
  /** Bytes that go to the graphics card in one frame. */
  bufferBytes: 750_000,
  /** A late frame can have the picture of the open page and a group of spine texts together. */
  textureBytes: 4_200_000,
  /** Shaders that compile. One of them can stop a motion for 200 ms, so `Engine.compile` needs all of them before the first frame. All shaders of a room have
   * their own budget, `programs` in `RoomBudgets`. */
  compiles: 0,
}

/** One frame that the room drew. */
export interface FrameRecord {
  /** The time since the frame before in the same motion, or `null` for the first one after a rest. */
  interval: number | null
  /** The time of the script: the motions and the calls of the graphics card. */
  script: number
  drawCalls: number
  triangles: number
  /** The part of the picture that the frame drew, from 0 to 1. */
  share: number
  /** The pictures of the shadows that this frame drew again. */
  shadows: number
  /** The bytes that the page gave to the graphics card for the buffers and for the textures, in this frame or in the motion since the last one. */
  bufferBytes: number
  textureBytes: number
  /**
   * The largest task since the last frame while nothing moved, or the largest frame that drew nothing. The last frame has the tasks after it too. The picture
   * stands still then, but an input waits for the end of the task.
   */
  still: { bufferBytes: number; textureBytes: number; compiles: number }
  /** The commits of React since the frame before. */
  commits: number
  /** The shaders that compiled for this frame. */
  compiles: number
  /** The pixels for one CSS pixel, see `quality.ts`. */
  ratio: number
}

export interface Recording {
  frames: FrameRecord[]
  /** The time from the first input event to the end of the first frame that draws after it, or `null` without an input. */
  inputDelay: number | null
  /** What the page did between the input and the first frame after it, also one that keeps the picture. The numbers don't depend on the speed of the computer. */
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
 * Makes the graphics card slower: it draws each thing `times` times, in one call. The stand-in for the graphics chip of an old laptop, see
 * "Performance budgets" in `docs/architecture.md`. Add it before the page opens.
 *
 * - The processor sends the same number of calls as before, so the time of the scripts stays the same.
 * - The card computes all corners and all pixels of a thing again for each copy. A new card with tiles leaves out the pixels that something
 *   covers later, and an old chip doesn't. So all things are mixed with the picture, with the weight 1: the colors stay the same, and the card
 *   can't leave out a pixel.
 * - A transparent thing is darker than in the real picture, because its copies lie on each other. Read no pixels from such a page.
 * - It doesn't slow the copies of the picture to the canvas, the uploads, and the compiler.
 */
export const slowGraphics = (context: BrowserContext, times: number) =>
  context.addInitScript((times) => {
    const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...values: unknown[]) => unknown>
    const own = Object.fromEntries(['enable', 'disable', 'blendFunc', 'blendFuncSeparate', 'vertexAttribDivisor', 'drawElementsInstanced', 'drawArraysInstanced'].map((name) => [name, proto[name]])) as Record<string, (...values: unknown[]) => unknown>
    const { BLEND, CONSTANT_COLOR, ONE_MINUS_CONSTANT_COLOR } = WebGL2RenderingContext
    const states = new WeakMap<object, { isMixing: boolean; weights: unknown[] }>()
    const stateOf = (gl: object) => {
      let state = states.get(gl)
      if (!state) states.set(gl, (state = { isMixing: false, weights: [1, 0, 1, 0] }))
      return state
    }
    const draw = (gl: object, call: () => void) => {
      const { isMixing, weights } = stateOf(gl)
      if (isMixing) {
        call()
        return
      }
      own['enable']?.call(gl, BLEND)
      ;(gl as WebGL2RenderingContext).blendColor(1, 1, 1, 1)
      own['blendFuncSeparate']?.call(gl, CONSTANT_COLOR, ONE_MINUS_CONSTANT_COLOR, CONSTANT_COLOR, ONE_MINUS_CONSTANT_COLOR)
      call()
      own['blendFuncSeparate']?.call(gl, ...weights)
      own['disable']?.call(gl, BLEND)
    }
    Object.assign(proto, {
      enable(this: object, what: number) { if (what === BLEND) stateOf(this).isMixing = true; own['enable']?.call(this, what) },
      disable(this: object, what: number) { if (what === BLEND) stateOf(this).isMixing = false; own['disable']?.call(this, what) },
      blendFunc(this: object, from: number, to: number) { stateOf(this).weights = [from, to, from, to]; own['blendFunc']?.call(this, from, to) },
      blendFuncSeparate(this: object, ...weights: number[]) { stateOf(this).weights = weights; own['blendFuncSeparate']?.call(this, ...weights) },
      // The copies of an instance have the same values.
      vertexAttribDivisor(this: object, index: number, divisor: number) { own['vertexAttribDivisor']?.call(this, index, divisor * times) },
      drawElements(this: object, mode: number, count: number, type: number, offset: number) { draw(this, () => own['drawElementsInstanced']?.call(this, mode, count, type, offset, times)) },
      drawArrays(this: object, mode: number, first: number, count: number) { draw(this, () => own['drawArraysInstanced']?.call(this, mode, first, count, times)) },
      drawElementsInstanced(this: object, mode: number, count: number, type: number, offset: number, instances: number) { draw(this, () => own['drawElementsInstanced']?.call(this, mode, count, type, offset, instances * times)) },
      drawArraysInstanced(this: object, mode: number, first: number, count: number, instances: number) { draw(this, () => own['drawArraysInstanced']?.call(this, mode, first, count, instances * times)) },
    })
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
    /**
     * The work for the graphics card. While something moves, the frame waits for all work since the last one. At rest, the page answers between two
     * tasks, so each task counts for itself. `still` has the largest one, and the next frame gets it.
     */
    const nothing = () => ({ bufferBytes: 0, textureBytes: 0, compiles: 0 })
    type Work = ReturnType<typeof nothing>
    let [work, task, largest] = [nothing(), nothing(), nothing()]
    const larger = (one: Work, two: Work): Work => ({ bufferBytes: Math.max(one.bufferBytes, two.bufferBytes), textureBytes: Math.max(one.textureBytes, two.textureBytes), compiles: Math.max(one.compiles, two.compiles) })
    const { port1: end, port2: afterTask } = new MessageChannel()
    let isTask = false
    const endTask = () => {
      largest = larger(largest, task)
      task = nothing()
      isTask = false
    }
    end.onmessage = endTask
    /** @returns the counter for a call of now */
    const count = (): Work => {
      if (start > 0 || engine.motor.isMoving) return work
      if (!isTask) afterTask.postMessage(null)
      isTask = true
      return task
    }
    const takeWork = (): Work & { still: Work } => {
      endTask()
      const all = { ...work, still: largest }
      work = nothing()
      largest = nothing()
      return all
    }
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
    wrap('bufferData', (_, data, __, ___, length) => { count().bufferBytes += length && ArrayBuffer.isView(data) ? Number(length) * ((data as Uint8Array).BYTES_PER_ELEMENT) : sizeOf(data) })
    wrap('bufferSubData', (_, __, data, ___, length) => { count().bufferBytes += length && ArrayBuffer.isView(data) ? Number(length) * ((data as Uint8Array).BYTES_PER_ELEMENT) : sizeOf(data) })
    wrap('linkProgram', () => { count().compiles++ })
    const pictureSize = (name: string, values: unknown[]) => {
      // The part of a texture: (target, level, x, y, width, height, format, type, data).
      if (name === 'texSubImage2D' && values.length >= 9) return Number(values[4]) * Number(values[5]) * 4
      const last = values.at(-1)
      if (last instanceof HTMLCanvasElement || last instanceof HTMLImageElement || last instanceof ImageBitmap || last instanceof OffscreenCanvas) return last.width * last.height * 4
      return sizeOf(last)
    }
    for (const name of ['texImage2D', 'texSubImage2D']) wrap(name, (...values) => { if (values.at(-1) !== null) count().textureBytes += pictureSize(name, values) })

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
    const endAnswer = () => {
      if (input !== null) beforeAnswer ??= { commits: hook.commits - atInput.commits, layoutReads: layoutReads - atInput.layoutReads }
    }
    // The engine can keep the picture in a frame. The reader sees a still room, and the frame still has all work since the last one.
    const drawRoom = engine.draw.bind(engine)
    engine.draw = () => {
      drawRoom()
      if (start === 0) return
      endAnswer()
      largest = larger(largest, work)
      work = nothing()
      start = 0
    }
    const { picture } = engine
    const draw = picture.draw.bind(picture)
    picture.draw = (...values: Parameters<typeof draw>) => {
      const query = timer ? gl.createQuery() : null
      if (timer && query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      draw(...values)
      if (timer && query) gl.endQuery(timer.TIME_ELAPSED_EXT)
      if (query) queries.push(query)
      const { cost } = picture
      shadows += cost.shadows
      const end = performance.now()
      if (input !== null) inputDelay ??= end - input
      endAnswer()
      if (start === 0) return
      frames.push({ interval: last === null ? null : time - last, script: end - start, drawCalls: cost.drawCalls, triangles: cost.triangles, share: cost.share, shadows, commits: hook.commits - commits, ...takeWork(), ratio: renderer.getPixelRatio() })
      last = engine.motor.isMoving ? time : null
      commits = hook.commits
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
          takeWork()
        },
        stop: () => {
          readQueries()
          // The work that comes at rest after the motion.
          const last = frames.at(-1)
          const late = takeWork()
          if (last) Object.assign(last, larger(last, late), { still: larger(last.still, late.still) })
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

/** Counts what the page holds on the graphics card. three.js knows only the things that it made itself. */
export function countGraphics() {
  const held = { textures: 0, buffers: 0, programs: 0, framebuffers: 0 }
  Object.assign(window, { held })
  const { prototype } = WebGL2RenderingContext
  for (const [key, name] of Object.entries({ textures: 'Texture', buffers: 'Buffer', programs: 'Program', framebuffers: 'Framebuffer' }) as [keyof typeof held, string][]) {
    const [create, remove] = [`create${name}`, `delete${name}`]
    const [make, drop] = [create, remove].map((method) => Reflect.get(prototype, method) as (this: unknown, ...args: unknown[]) => unknown) as [() => unknown, (each: unknown) => unknown]
    const alive = new WeakSet()
    Reflect.set(prototype, create, function (this: unknown) {
      held[key]++
      const made = make.call(this) as object
      alive.add(made)
      return made
    })
    Reflect.set(prototype, remove, function (this: unknown, each: object | null) {
      if (each && alive.delete(each)) held[key]--
      return drop.call(this, each)
    })
  }
}

export const readHeld = (page: Page) =>
  page.evaluate(() => {
    const { memory, programs } = window.room.engine.renderer.info
    return { ...(Reflect.get(window, 'held') as Record<'textures' | 'buffers' | 'programs' | 'framebuffers', number>), geometriesOfScene: memory.geometries, texturesOfScene: memory.textures, programsOfScene: programs?.length ?? 0 }
  })
