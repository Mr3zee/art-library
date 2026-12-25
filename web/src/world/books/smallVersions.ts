import { WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'

/** The smallest version of an atlas has a quarter of its width and of its height. */
const LAST = 2

/**
 * An atlas has the pictures of many items. A pixel of its smallest version has this many pixels of the atlas in it, in each direction. When the
 * size of each cell is a multiple of it, no pixel has parts of two cells.
 */
export const WHOLE_PX = 2 ** LAST

/** The space between two pictures that aren't in such cells. The filter mixes two pixels of the smallest version, so it reads this far. */
export const MIXED_PX = 1.5 * WHOLE_PX

/** The distance of the picture from the edge of its cell. Nearer to the edge, the filter also reads the next cell. */
export const INSET_PX = WHOLE_PX / 2

/**
 * Keeps the pictures of two items apart: the graphics card gets no version of the atlas in which they are mixed. Otherwise, it takes a very small
 * version for a side that the reader sees from its edge. The top of an item then has the colors of other items, and it changes with each new
 * picture of an item that nobody sees. The room draws no frame for such a picture.
 *
 * Each atlas of items needs this, and `MIXED_PX` between its pictures or cells with `WHOLE_PX` and `INSET_PX`. An `ItemKind` with its own atlas
 * calls `keepItemsApart` of the shared materials. three.js has no setting for the smallest version.
 */
export function limitVersions(renderer: WebGLRenderer, atlas: WebGLRenderTarget | Texture) {
  const isTarget = atlas instanceof WebGLRenderTarget
  if (isTarget) renderer.initRenderTarget(atlas)
  else renderer.initTexture(atlas)
  const { properties, state } = renderer
  const { __webglTexture: own } = properties.get(isTarget ? atlas.texture : atlas) as { __webglTexture?: WebGLTexture }
  if (!own) throw new Error('The atlas has no picture yet, so the graphics card has no texture for it.')
  const gl = renderer.getContext() as WebGL2RenderingContext
  state.bindTexture(gl.TEXTURE_2D, own)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, LAST)
  state.unbindTexture()
}
