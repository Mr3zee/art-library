import { BAND, BAND_END, LID, LIP_MM, LYING_BAND, POSTER, RINGS, SEASON_PICTURE, SLOT_MM, TAPE, TAPE_ON_LID_MM } from './canForm.ts'

/** The number of the film can among the parts of an item, see `bookMaterial.ts`. */
export const CAN_KIND = 3

const glsl = (value: number) => value.toFixed(4)

/** Makes one number from a linear color, from 1 to 2^24. 0 is a can without a tape. */
export function tapeNumber({ r, g, b }: { r: number; g: number; b: number }): number {
  const [red, green, blue] = [r, g, b].map((each) => Math.round(Math.sqrt(Math.min(1, Math.max(0, each))) * 255)) as [number, number, number]
  return Math.max(1, red * 65536 + green * 256 + blue)
}

const SEASONS_BASE = 8
/** The second number of `traits` of the can of a season: its place among the cans that show one poster together. A film has 0 there. */
export const seasonNumber = (index: number, count: number) => count * SEASONS_BASE + index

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

/**
 * Woven cloth: fine threads go over and under, and some of them are thicker or paler. From far away, only their mean tone is there. `mm` is the way along
 * the cloth and the way from its middle, and `most` is half of its width. The edges are darker. `bend` gets the slope of the threads along and across.
 */
export const canPars = /* glsl */ `
  float clothTone(vec2 mm, float most, out vec2 bend) {
    vec2 thread = mm / 0.9;
    float fine = 1.0 - smoothstep(0.25, 0.6, max(fwidth(thread.x), fwidth(thread.y)));
    vec2 wave = thread * 6.2832;
    float uneven = fineGrain(vec2(mm.x * 0.16, thread.y * 2.0)) + fineGrain(vec2(thread.x * 2.0, mm.y * 0.16 + 40.0)) - 1.0;
    float toEdge = most - abs(mm.y);
    bend = vec2(-cos(wave.x) * sin(wave.y), -sin(wave.x) * cos(wave.y)) * fine * 0.2 + vec2(0.0, sign(mm.y) * smoothstep(0.6, 0.0, toEdge) * 0.6);
    return (1.0 + 0.2 * uneven + 0.2 * sin(wave.x) * sin(wave.y) * fine) * (1.0 - 0.25 * smoothstep(0.9, 0.0, toEdge));
  }`

/**
 * The color of a can.
 *
 * - Tin: the sheet turned while it was polished, so its fine lines go around the axis (`spun` is their way), and the light makes a wedge across them, see
 *   `metalReflection` in `bookMaterial.ts`. Its gloss is the same everywhere: at night, single glossy lines are points of light.
 * - Rim: two rolled lips, and the paper band between them, with a cut edge at both ends. The light alone makes the lips of a can on a board (`vPart` below 0.1).
 * - The texts come from the atlas. On a can that lies on its side, the year and the rating stand upright, each in its own part of the band. The ways to
 *   the pixels beside come from the can and not from the place in the atlas, so no line shows between two parts. The year is right above the sticker in the
 *   atlas, so the part of the sticker has no space for a shadow there.
 * - The cans of the seasons show one poster together, see `seasonNumber`.
 * - Tape: one piece of cloth goes from the band over the lip, and onto the lid. It lies a little higher, so a dark line is beside it.
 *   Its end is cut with pinking shears, so the cloth doesn't lose its threads.
 * - The lip throws a shadow on the band. The cut ends of the paper are pale, with a shadow on the tin.
 * - Lid: a flat front with two pressed rings, and a printed label with a cut edge and round corners, which lies inside of the rings.
 */
export const canColor = /* glsl */ `
    float radius = 0.5 * vBookSize.y;
    vec2 fromAxis = vec2(vInBook.y - radius, vInBook.z + radius);
    float away = length(fromAxis);
    vec2 outward = fromAxis / max(0.001, away);
    detail.r = vPart < 0.5
      ? 0.4 + 0.2 * fineGrain(vec2(vInBook.x * 7.0, vCan.w * 9.0))
      : 0.44 + 0.1 * fineGrain(vec2(away * 7.0, outward.x * 4.0 + outward.y * 2.6)) + 0.03 * fineGrain(vec2(away * 1.7, outward.y * 3.0));
    detail.g = 1.0;
    spun = vPart < 0.5 ? vec2(0.0, 1.0) : vPart < 3.0 ? vec2(-outward.y, outward.x) : vec2(0.0);
    vec3 tin = mix(uBand[0], uBand[1], fract(vTraits.x * 13.7)) * (0.72 + 0.56 * detail.r);
    if (vPart < 0.5) {
      float toEnd = min(vInBook.x, vBookSize.x - vInBook.x);
      float side = vInBook.x * 2.0 < vBookSize.x ? -1.0 : 1.0;
      float soft = max(0.05, fwidth(vInBook.x) * 0.75);
      float lip = 1.0 - smoothstep(${glsl(LIP_MM)} - soft, ${glsl(LIP_MM)} + soft, toEnd);
      if (vPart < 0.1) dent.x = side * lip * clamp((0.8 - toEnd) / 0.5, -1.5, 2.5);
      float down = -vCan.w * radius;
      float right = vInBook.x - 0.5 * vBookSize.x;
      float toCut = ${glsl(BAND_END)} * radius - abs(down);
      float along = max(0.05, fwidth(down) * 0.75);
      float isBand = (1.0 - lip) * smoothstep(-along, along, toCut);
      float fibers = 0.95 + 0.06 * fineGrain(vec2(right, down) * vec2(5.0, 2.0)) + 0.04 * fineGrain(vec2(right, down) * 0.9);
      vec3 paper = vColor.rgb * fibers;
      if (vTraits.y > 0.5 && vShares.x > 1.5) {
        float count = floor(vTraits.y / ${glsl(SEASONS_BASE)});
        float index = mod(vTraits.y, ${glsl(SEASONS_BASE)});
        float wide = max(count * ${glsl(SLOT_MM)}, ${glsl(SEASON_PICTURE.least)});
        float high = ${glsl(SEASON_PICTURE.to - SEASON_PICTURE.from)} / (1.5 * wide);
        vec2 on = vec2(0.5 + ((index + 0.5 - 0.5 * count) * ${glsl(SLOT_MM)} + right) / wide, ${glsl(SEASON_PICTURE.top)} + 0.3 * (${glsl(1 - SEASON_PICTURE.top)} - high) + (down - ${glsl(SEASON_PICTURE.from)}) / (1.5 * wide));
        vec4 image = coverAt(clamp(on, 0.0, 1.0));
        float isPicture = smoothstep(-along, along, min(down - ${glsl(SEASON_PICTURE.from)}, ${glsl(SEASON_PICTURE.to)} - down));
        paper = mix(paper, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)) * fibers, isPicture * image.a);
      }
      vec2 onText = vec2(right, down);
      vec2 toRight = vec2(dFdx(right), dFdx(down));
      vec2 toTop = vec2(dFdy(right), dFdy(down));
      float hasText = 1.0;
      if (vAcross > 0.5 && down > ${glsl(LYING_BAND.from)}) {
        bool isYear = down < ${glsl(LYING_BAND.year + LYING_BAND.yearHalf)};
        float middle = isYear ? ${glsl(LYING_BAND.year)} : ${glsl(LYING_BAND.rating)};
        float high = isYear ? ${glsl(1 / Math.cos(BAND.year / 92))} : 1.0;
        float wide = isYear ? ${glsl(LYING_BAND.narrow)} : 1.0;
        onText = vec2((down - middle) * wide, (isYear ? ${glsl(BAND.year)} : ${glsl(BAND.rating)}) - right * high);
        toRight = vec2(toRight.y * wide, -toRight.x * high);
        toTop = vec2(toTop.y * wide, -toTop.x * high);
        hasText = isYear ? step(abs(right * high), ${glsl(BAND.yearHalf)}) : step(max(max(-right, right + 0.9), abs(down - middle)), ${glsl(BAND.ratingHalf + 0.9)});
      }
      vec2 mmInAtlas = vAtlas.zw / vBookSize.xy;
      vec2 share = clamp(onText / vBookSize.xy + 0.5, 0.0, 1.0);
      vec4 text = textureGrad(uAtlas, vAtlas.xy + share * vAtlas.zw, toRight * mmInAtlas, toTop * mmInAtlas) * hasText;
      paper = mix(paper, toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0)), text.a * vShares.y);
      paper *= 0.55 + 0.45 * smoothstep(${glsl(LIP_MM)}, ${glsl(LIP_MM + 0.75)}, toEnd);
      paper = mix(paper, paper * 1.25 + 0.06, smoothstep(0.7, 0.2, toCut) * 0.6);
      tin *= 1.0 - 0.6 * (1.0 - lip) * smoothstep(-1.8, 0.0, toCut);
      foil = 1.0 - isBand;
      print = isBand * 0.8;
      diffuseColor.rgb = mix(tin, paper, isBand);
      if (vCan.r >= 0.0) {
        float across = (vCan.w - ${glsl(TAPE.angle)}) * radius;
        float most = ${glsl(TAPE.half)} * radius;
        vec2 bend;
        vec3 cloth = vCan.rgb * clothTone(vec2(vInBook.x, across), most, bend);
        cloth *= 1.0 - 0.3 * smoothstep(1.2, 0.0, abs(toEnd - ${glsl(LIP_MM + 0.5)}));
        float isTape = smoothstep(-along, along, most - abs(across));
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.45 * smoothstep(1.5, 0.0, abs(across) - most)), cloth, isTape);
        foil *= 1.0 - isTape;
        dent = mix(dent, vec2(bend.x + dent.x * 0.5, bend.y), isTape);
        letter = isTape;
      }
    } else if (vPart < 3.0) {
      vec2 at = fromAxis;
      float ring = away / radius;
      vec2 pressed = vec2(ring - ${glsl(RINGS[0])}, ring - ${glsl(RINGS[1])}) * radius;
      vec2 round = pressed * exp(-pressed * pressed / 1.1);
      dent = outward * (round.x + round.y) * 1.15;
      diffuseColor.rgb = tin * (1.0 - 0.16 * exp(-pow(abs(pressed.x) - 2.0, 2.0)) - 0.16 * exp(-pow(abs(pressed.y) - 2.0, 2.0)));
      foil = 1.0;
      if (vPart < 1.25) {
        float toRoll = radius - ${glsl(0.9 + 2.4)} - away;
        diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(${glsl(LID.recess * 2)}, 0.0, abs(toRoll));
        if (vShares.x > 0.0) {
          vec2 inLabel = abs(at.yx) - vec2(${glsl(POSTER.width / 2)}, ${glsl(POSTER.height / 2)}) + ${glsl(POSTER.corner)};
          float toCut = ${glsl(POSTER.corner)} - length(max(inLabel, 0.0)) - min(max(inLabel.x, inLabel.y), 0.0);
          vec2 onPoster = vec2(0.5 - at.y / ${glsl(POSTER.width)}, 0.5 - at.x / ${glsl(POSTER.height)});
          vec4 image = coverAt(clamp(onPoster, 0.0, 1.0));
          float soft = max(0.04, fwidth(toCut) * 0.75);
          float isPoster = smoothstep(-soft, soft, toCut) * image.a;
          vec3 color = toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0));
          color *= 0.93 + 0.08 * fineGrain(at * vec2(2.0, 5.0)) + 0.06 * fineGrain(at * 0.8);
          color = mix(color, color * 0.5 + vec3(0.34, 0.31, 0.25), 0.75 * smoothstep(0.55, 0.25, toCut));
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.5 * image.a * smoothstep(-2.2, 0.0, toCut + 0.35 * (outward.x - outward.y))) * (1.0 - 0.6 * image.a * smoothstep(-0.8, -0.1, toCut)), color, isPoster);
          foil = 1.0 - isPoster;
          print = isPoster;
          dent *= 1.0 - isPoster;
          dent += vec2(sign(at.x) * step(inLabel.x, inLabel.y), sign(at.y) * step(inLabel.y, inLabel.x)) * 0.3 * isPoster * smoothstep(0.45, 0.1, toCut);
        }
        if (vCan.r >= 0.0) {
          const vec2 WAY = vec2(${glsl(Math.sin(TAPE.angle))}, ${glsl(Math.cos(TAPE.angle))});
          float along = radius - dot(at, WAY);
          float across = dot(at, vec2(WAY.y, -WAY.x));
          float most = ${glsl(TAPE.half)} * radius;
          float toEnd = ${glsl(TAPE_ON_LID_MM)} - along - abs(fract(across / 2.4) - 0.5) * 2.0;
          float inside = min(most - abs(across), toEnd);
          float soft = max(0.04, fwidth(across) * 0.75);
          float isTape = smoothstep(-soft, soft, inside) * step(0.0, dot(at, WAY));
          vec2 bend;
          vec3 cloth = vCan.rgb * clothTone(vec2(-along, across), most, bend);
          diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.5 * smoothstep(-1.6, 0.0, inside) * step(0.0, dot(at, WAY))), cloth * (1.0 - 0.25 * smoothstep(3.6, 2.4, along)), isTape);
          foil *= 1.0 - isTape;
          print *= 1.0 - isTape;
          dent = mix(dent, dent * 0.6 + WAY * bend.x + vec2(WAY.y, -WAY.x) * bend.y, isTape);
          letter = isTape;
        }
      }
    } else {
      diffuseColor.rgb = vec3(0.60, 0.42, 0.18);
      foil = 1.0;
      bare = 1.0;
    }`
