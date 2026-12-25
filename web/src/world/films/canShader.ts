import { BAND, BAND_END, LIP_MM, POSTER, TAPE } from './canForm.ts'

/** The number of the film can among the parts of an item, see `bookMaterial.ts`. */
export const CAN_KIND = 3

const glsl = (value: number) => value.toFixed(4)

/** Makes one number from a linear color, from 1 to 2^24. 0 is a can without a tape. */
export function tapeNumber({ r, g, b }: { r: number; g: number; b: number }): number {
  const [red, green, blue] = [r, g, b].map((each) => Math.round(Math.sqrt(Math.min(1, Math.max(0, each))) * 255)) as [number, number, number]
  return Math.max(1, red * 65536 + green * 256 + blue)
}

/** `vCan` has the color of the tape and the angle on the rim. `vAcross` is 1 for a can that lies on its side. */
export const canVertex = /* glsl */ `
    vCan = vec4(-1.0, -1.0, -1.0, part.z);
    if (traits.z > 0.5) {
      vCan.rgb = vec3(floor(traits.z / 65536.0), mod(floor(traits.z / 256.0), 256.0), mod(traits.z, 256.0)) / 255.0;
      vCan.rgb *= vCan.rgb;
    }
    vec3 axis = (modelMatrix * vec4(instanceMatrix[0].xyz, 0.0)).xyz;
    vAcross = step(0.7, axis.y / length(axis));
    vec2 onCan = part.x < 0.5 ? vec2(inBook.x, part.z * 0.5 * bookSize.y) : inBook.yz;
    vNormalMapUv = onCan / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17));`

const middleOf = ({ from, to }: { from: number; to: number }) => glsl((from + to) / 2)
/** A poster is higher than wide, by this ratio. */
const RATIO = 1.5
/** The part of the poster on the band of a standing can: from 14 % of its height, and 46 % of it. The thickest can shows its complete width. */
const CROP = { top: 0.14, height: 0.46 }
const PICTURE_MM = BAND.picture.to - BAND.picture.from
/** On a lying can, the picture is wide and low, so it is a strip through the faces. */
const LYING = { width: 0.92, middle: 0.45 }

/**
 * The color of a can. The rim has two lips, which only the light makes, and the paper band between them. The band has the tape, a part of the
 * poster, and the texts from the atlas. The year and the rating stand upright on a lying can too: the shader turns their two squares.
 */
export const canColor = /* glsl */ `
    float radius = 0.5 * vBookSize.y;
    vec3 tin = mix(uBand[0], uBand[1], fract(vTraits.x * 13.7)) * (0.8 + 0.4 * detail.r);
    if (vPart < 0.5) {
      float toEnd = min(vInBook.x, vBookSize.x - vInBook.x);
      float side = vInBook.x * 2.0 < vBookSize.x ? -1.0 : 1.0;
      float soft = max(0.05, fwidth(vInBook.x) * 0.75);
      float lip = 1.0 - smoothstep(${glsl(LIP_MM)} - soft, ${glsl(LIP_MM)} + soft, toEnd);
      // The light bends on a flat lip as on a round wire.
      if (vPart < 0.1) dent.x = side * lip * clamp((0.8 - toEnd) / 0.5, -1.5, 2.5);
      float isBand = (1.0 - lip) * (1.0 - smoothstep(${glsl(BAND_END - 0.005)}, ${glsl(BAND_END + 0.005)}, abs(vCan.w)));
      // Millimeters down the rim from the front of the can, and to the right from its middle.
      float down = -vCan.w * radius;
      float right = vInBook.x - 0.5 * vBookSize.x;
      vec3 paper = vColor.rgb * (0.95 + 0.1 * detail.r);
      if (vShares.x > 1.5) {
        vec2 upright = vec2(0.5 + right * ${glsl((CROP.height * RATIO) / PICTURE_MM)}, ${glsl(CROP.top)} + (down - ${glsl(BAND.picture.from)}) * ${glsl(CROP.height / PICTURE_MM)});
        vec2 across = vec2(0.5 + (down - ${middleOf(BAND.picture)}) * ${glsl(LYING.width / PICTURE_MM)}, ${glsl(LYING.middle)} - right * ${glsl(LYING.width / PICTURE_MM / RATIO)});
        vec4 image = texture2D(uCover, vCover.xy + clamp(mix(upright, across, vAcross), 0.0, 1.0) * vCover.zw);
        float edge = max(0.05, fwidth(down) * 0.75);
        float isPicture = smoothstep(-edge, edge, down - ${glsl(BAND.picture.from)}) * (1.0 - smoothstep(${glsl(BAND.picture.to - 9)}, ${glsl(BAND.picture.to)}, down));
        paper = mix(paper, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)), isPicture * image.a);
      }
      vec2 onText = vec2(right, down);
      if (vAcross > 0.5) {
        float square = abs(down - ${glsl(BAND.year)}) < ${glsl(BAND.yearHalf)} ? ${glsl(BAND.year)} : abs(down - ${glsl(BAND.rating)}) < ${glsl(BAND.ratingHalf)} ? ${glsl(BAND.rating)} : -1.0;
        if (square > 0.0) onText = vec2(down - square, square - right);
      }
      vec2 share = vec2(onText.x / vBookSize.x + 0.5, onText.y / vBookSize.y + 0.5);
      vec4 text = texture2D(uAtlas, vAtlas.xy + clamp(share, 0.0, 1.0) * vAtlas.zw);
      paper = mix(paper, toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0)), text.a * vShares.y);
      // The shadow of the lip on the band.
      paper *= 0.55 + 0.45 * smoothstep(${glsl(LIP_MM)}, ${glsl(LIP_MM + 0.75)}, toEnd);
      foil = 1.0 - isBand;
      diffuseColor.rgb = mix(tin, paper, isBand);
      if (vCan.r >= 0.0) {
        float width = fwidth(vCan.w) * 0.75;
        float isTape = 1.0 - smoothstep(${glsl(TAPE.half)} - width, ${glsl(TAPE.half)} + width, abs(vCan.w - ${glsl(TAPE.angle)}));
        // Woven cloth: the threads go over and under. From far away, only their mean tone is there.
        vec2 thread = vec2(vInBook.x, vCan.w * radius) / 1.1;
        float fine = 1.0 - smoothstep(0.25, 0.6, max(fwidth(thread.x), fwidth(thread.y)));
        vec2 wave = thread * 6.2832;
        float weave = sin(wave.x) * sin(wave.y) * fine;
        // Coarse ribs across the tape stay visible on the shelf. The cut edges of the cloth are darker.
        float rib = thread.x * 1.5708;
        float ribs = 1.0 - smoothstep(0.7, 1.8, fwidth(rib));
        float selvage = smoothstep(${glsl(TAPE.half * 0.72)}, ${glsl(TAPE.half)}, abs(vCan.w - ${glsl(TAPE.angle)}));
        diffuseColor.rgb = mix(diffuseColor.rgb, vCan.rgb * (0.85 + 0.3 * detail.r + 0.3 * weave + 0.16 * sin(rib) * ribs) * (1.0 - 0.22 * selvage), isTape);
        foil *= 1.0 - isTape;
        dent = mix(dent, vec2(-cos(rib) * ribs * 0.4 - cos(wave.x) * sin(wave.y) * fine * 0.35, 0.0), isTape);
        letter = isTape;
      }
    } else if (vPart < 1.25 || (vPart > 1.75 && vPart < 3.0)) {
      vec2 at = vec2(vInBook.y - radius, vInBook.z + radius);
      float ring = length(at) / radius;
      // Two pressed rings near the edge.
      dent = -at / max(0.001, ring * radius) * (smoothstep(0.93, 0.95, ring) - smoothstep(0.95, 0.97, ring) - smoothstep(0.86, 0.88, ring) + smoothstep(0.88, 0.90, ring)) * 0.6;
      diffuseColor.rgb = tin;
      foil = 1.0;
      if (vPart < 1.25 && vShares.x > 0.0) {
        vec2 onPoster = vec2(0.5 - at.y / ${glsl(POSTER.width)}, 0.5 - at.x / ${glsl(POSTER.height)});
        vec4 image = texture2D(uCover, vCover.xy + clamp(onPoster, 0.0, 1.0) * vCover.zw);
        float isPoster = step(max(abs(onPoster.x - 0.5), abs(onPoster.y - 0.5)), 0.5) * image.a;
        diffuseColor.rgb = mix(tin, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)), isPoster);
        foil = 1.0 - isPoster;
        print = isPoster;
      }
    } else if (vPart < 1.75) {
      vec4 image = texture2D(uCover, vCover.xy + clamp(vec2(-vInBook.z / vBookSize.z, 1.0 - vInBook.y / vBookSize.y), 0.0, 1.0) * vCover.zw);
      diffuseColor.rgb = toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0));
      print = 1.0;
    } else {
      // The brass wire of the stand.
      diffuseColor.rgb = vec3(0.45, 0.30, 0.12);
      foil = 1.0;
    }`
