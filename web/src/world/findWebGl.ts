/**
 * What draws the room:
 *
 * - `card`: a graphics card.
 * - `processor`: the browser computes each pixel itself, for example with hardware acceleration switched off, or in a virtual machine. That is
 *   too slow for the room, so the reader sees a note in its place (P-122).
 * - `tests`: the same in an automated browser that asked for the room. The CI has no graphics card. See `ROOM_WITHOUT_CARD`.
 * - `none`: there is no WebGL 2, and three.js needs it.
 */
export type WebGl = 'card' | 'processor' | 'tests' | 'none'

/** The names of the programs that draw without a graphics card: in Chrome, in Firefox and Safari on Linux, and on Windows. */
const PROCESSOR = /swiftshader|llvmpipe|softpipe|software|basic render/i

/** `prepare` in `scale/silent.ts` sets this property of the window before the page starts. No setting and no address of the app does it. */
export const ROOM_WITHOUT_CARD = 'roomWithoutCard'

let found: WebGl | undefined

/** The answer stays the same for the page. */
export const findWebGl = (): WebGl => (found ??= look())

function look(): WebGl {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    if (!context) return 'none'
    let name = String(context.getParameter(context.RENDERER))
    // Chrome and Safari give the real name only with the extension, and Firefox warns about the extension.
    // eslint-disable-next-line texts/catalog-only -- the name of a graphics driver
    if (name === 'WebKit WebGL') {
      const info = context.getExtension('WEBGL_debug_renderer_info')
      if (info) name = String(context.getParameter(info.UNMASKED_RENDERER_WEBGL))
    }
    context.getExtension('WEBGL_lose_context')?.loseContext()
    if (!PROCESSOR.test(name)) return 'card'
    return Reflect.get(window, ROOM_WITHOUT_CARD) === true ? 'tests' : 'processor'
  } catch {
    return 'none'
  }
}
