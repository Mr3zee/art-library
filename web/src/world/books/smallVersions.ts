import type { Texture, WebGLRenderer } from 'three'

/** The smallest version of a shared texture has a quarter of its width and of its height. */
const LAST = 2

/**
 * The pixels of the texture to each side that a pixel of the smallest version has in it, also between two of its places. Two pictures in one
 * texture need this space between them, or their edges must be at whole pixels of the smallest version.
 */
export const MIXED_PX = 1.5 * 2 ** LAST

/** A place this far inside of a picture reads nothing of the picture beside it, when the edges are at whole pixels of the smallest version. */
export const INSET_PX = 2 ** LAST / 2

/**
 * Many books have their pictures in one texture. In its very small versions, all pictures are mixed. The graphics card takes such a version for a
 * side that the reader sees from its edge, so the top of a book would have the colors of other books, and another color after each new picture.
 * three.js has no setting for the smallest version.
 */
export function limitVersions(renderer: WebGLRenderer, texture: Texture) {
  const { properties, state } = renderer
  const gl = renderer.getContext() as WebGL2RenderingContext
  const { __webglTexture: own } = properties.get(texture) as { __webglTexture: WebGLTexture }
  state.bindTexture(gl.TEXTURE_2D, own)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, LAST)
  state.unbindTexture()
}
