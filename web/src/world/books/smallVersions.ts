import type { Texture, WebGLRenderer } from 'three'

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

const glsl = (value: number) => value.toFixed(1)

/**
 * Reads the cell of one item in an atlas. The filter compares the place of a pixel with the places of the pixels beside it, to find how much of the atlas
 * the pixel covers. In two cases it finds too much, and then it mixes the texts of items that nobody sees into this one:
 *
 * - At an edge of a part (`isAtEdge`), a pixel beside this one can take another branch of the shader. It has no place in the atlas then, and the result is
 *   undefined. So the shader finds `toRight` and `toTop`, the ways in the atlas to the pixels beside, before its branches.
 * - On a face that the reader sees almost from its edge, a pixel covers a long line of the atlas. So the ways have a longest length here.
 *
 * All other pixels use the usual filter, because explicit ways can cost more.
 *
 * `prepareCell` gives the ways their longest length, and it answers if the usual filter is wrong for this pixel. The place stays one pixel inside of the
 * cell, because the relief of the letters also reads the pixels beside it. The usual filter can use the ways of one pixel for all four that the card
 * draws together, so `reach` has a reserve. `readCell` reads with the usual filter before its branch, because the pixels beside this one must read it too.
 *
 * These comments are outside of the shader, because its text goes to each browser.
 */
export const readCell = /* glsl */ `
  bool prepareCell(sampler2D atlas, vec4 cell, bool isAtEdge, inout vec2 at, inout vec2 toRight, inout vec2 toTop) {
    vec2 size = vec2(textureSize(atlas, 0));
    vec2 edge = 1.0 / size;
    at = clamp(at, cell.xy + edge, cell.xy + cell.zw - edge);
    float right = length(toRight * size);
    float top = length(toTop * size);
    float reach = max(right, top);
    toRight *= min(1.0, ${glsl(WHOLE_PX)} / max(right, 0.001));
    toTop *= min(1.0, ${glsl(WHOLE_PX)} / max(top, 0.001));
    return isAtEdge || reach + fwidth(reach) > ${glsl(INSET_PX)};
  }
  vec4 readCell(sampler2D atlas, vec2 at, vec2 toRight, vec2 toTop, bool needsWays) {
    vec4 usual = texture2D(atlas, at);
    if (needsWays) return textureGrad(atlas, at, toRight, toTop);
    return usual;
  }`

/**
 * Keeps the pictures of two items apart: the graphics card gets no version of the atlas in which they are mixed. Otherwise, it takes a very small
 * version for a side that the reader sees from its edge. The top of an item then has the colors of other items, and it changes with each new
 * picture of an item that nobody sees. The room draws no frame for such a picture.
 *
 * Each atlas of items needs this, and `MIXED_PX` between its pictures or cells with `WHOLE_PX` and `INSET_PX`. An `ItemKind` with its own atlas
 * calls `keepItemsApart` of the shared materials. three.js has no setting for the smallest version.
 *
 * @param atlas a texture with its picture, or the one of a target after `initRenderTarget`
 */
export function limitVersions(renderer: WebGLRenderer, atlas: Texture) {
  renderer.initTexture(atlas)
  const { __webglTexture } = renderer.properties.get(atlas) as { __webglTexture?: WebGLTexture }
  if (!__webglTexture) throw new Error('The atlas has no picture.')
  const gl = renderer.getContext() as WebGL2RenderingContext
  renderer.state.bindTexture(gl.TEXTURE_2D, __webglTexture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, LAST)
}
