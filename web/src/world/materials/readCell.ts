import { INSET_PX } from '../books/smallVersions.ts'

const glsl = (value: number) => value.toFixed(1)

/**
 * Reads the cell of one item in an atlas. The filter compares the place of a pixel with the places of the pixels beside it, to find how much of the atlas
 * the pixel covers. In two cases it finds too much, and then it mixes the texts of items that nobody sees into this one:
 *
 * - At an edge of a part (`isAtEdge`), a pixel beside this one can take another branch of the shader. It has no place in the atlas then, and the result is
 *   undefined. So the shader finds `toRight` and `toTop`, the ways in the atlas to the pixels beside, before its branches.
 * - On a face that the reader sees almost from its edge, a pixel covers a long line of the atlas. So the ways have a longest length here, `INSET_PX`. With
 *   ways of 4 pixels, the filter took the smallest version and went on along the way too. On a thin book that leans, it read the text of the next cell.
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
    toRight *= min(1.0, ${glsl(INSET_PX)} / max(right, 0.001));
    toTop *= min(1.0, ${glsl(INSET_PX)} / max(top, 0.001));
    return isAtEdge || reach + fwidth(reach) > ${glsl(INSET_PX)};
  }
  vec4 readCell(sampler2D atlas, vec2 at, vec2 toRight, vec2 toTop, bool needsWays) {
    vec4 usual = texture2D(atlas, at);
    if (needsWays) return textureGrad(atlas, at, toRight, toTop);
    return usual;
  }`
