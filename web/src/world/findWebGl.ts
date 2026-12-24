/**
 * `card`: a graphics card draws the room. `processor`: the browser computes each pixel itself, for example in a virtual machine
 * or with a blocked graphics card. `none`: there is no WebGL 2, and three.js needs it.
 */
export type WebGl = 'card' | 'processor' | 'none'

/** The names of the programs that draw without a graphics card: in Chrome, in Firefox and Safari on Linux, and on Windows. */
const PROCESSOR = /swiftshader|llvmpipe|softpipe|software|basic render/i

export function findWebGl(): WebGl {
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
    return PROCESSOR.test(name) ? 'processor' : 'card'
  } catch {
    return 'none'
  }
}
