/**
 * Takes the chance out of a page, so two shoots of the same code give the same pictures. The clock of `scale/clock.ts` must be there before it.
 *
 * - The random numbers are the same after each load. The demo makes the codes of its invitations from them.
 * - Work for an idle browser comes with the clock of the page, and not when the computer has time.
 * - A question whether the graphics card is ready waits for the answer. Otherwise the number of the frames until then is another one each time.
 *
 * It runs in the page, so it uses nothing from this file.
 */
export function steadyPage() {
  let state = 0x2f6e2b1
  /** The generator mulberry32. */
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
  Math.random = random
  crypto.getRandomValues = <Values extends ArrayBufferView | null>(values: Values) => {
    if (values) {
      const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
      for (let at = 0; at < bytes.length; at++) bytes[at] = Math.floor(random() * 256)
    }
    return values
  }

  window.requestIdleCallback = (action) => window.setTimeout(() => { action({ didTimeout: false, timeRemaining: () => 10 }) }, 1)
  window.cancelIdleCallback = (id) => { window.clearTimeout(id) }

  const { prototype } = WebGL2RenderingContext
  const getSyncParameter = Reflect.get(prototype, 'getSyncParameter') as (this: WebGL2RenderingContext, sync: WebGLSync, name: number) => unknown
  prototype.getSyncParameter = function (this: WebGL2RenderingContext, sync: WebGLSync, name: number) {
    if (name !== this.SYNC_STATUS) return getSyncParameter.call(this, sync, name)
    this.finish()
    return this.SIGNALED
  }
}
