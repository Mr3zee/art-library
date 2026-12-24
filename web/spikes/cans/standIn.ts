import type { BrowserContext } from '@playwright/test'

// Copied from `web/scale/recorder.ts` of the branch perf3-full-picture (commit 983e3677), without a change. Remove it when that branch is in main.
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
