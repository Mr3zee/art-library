import { Color } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { BUCKLE, BUCKLE_SHARE, CORNER_MM, FRONT_WALL_MM, HINGE, PANEL, PICTURE, PLATE_ROUND_MM, SIDE_POSTER, STRAP } from './travelCaseForm.ts'

/** The number of the travel case among the parts of an item, see `bookMaterial.ts`. */
export const CASE_KIND = 4

/** The number of a corner has the parts of its place after the point: 1/8 for the right side, and 2/8 for the upper one. The left buckle has 1/8, and the right one 2/8. */
export const CASE_PART = { panel: 0, leather: 1, corner: 2, strap: 3, buckle: 4, poster: 5, lining: 6, hinge: 7 } as const

const glsl = (value: number) => value.toFixed(4)
const [STRAP_MIDDLE, STRAP_HALF] = [glsl((STRAP.from + STRAP.to) / 2), glsl((STRAP.to - STRAP.from) / 2)] as const
const LINING = `vec3(${new Color(colors.case.lining).toArray().map(glsl).join()})`

/** `vCan` has the color of the strap and the height on a plate, and `vAcross` is the way across it. Both go from 0 to 1. */
export const caseVertex = /* glsl */ `
    if (part.x > 4.05 && part.x < 4.5) inBook.x += (part.x > 4.2 ? 1.0 : -1.0) * ${glsl(BUCKLE_SHARE)} * mod(traits.y, 2.0) * bookSize.x;
    vCan = vec4(floor(traits.z / 65536.0), mod(floor(traits.z / 256.0), 256.0), mod(traits.z, 256.0), 0.0) / 255.0;
    vCan.rgb *= vCan.rgb;
    vCan.w = part.z;
    vAcross = part.y;
    vec3 side = abs(normal);
    vec2 onCase = side.z > 0.5 ? inBook.xy : side.x > 0.5 ? inBook.zy : inBook.xz;
    vNormalMapUv = onCase / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17)) + side.x * 0.37;`

/**
 * Metal, paper, and cloth have their own grain here, because the texture of the case is the one of leather. The comments are outside of the shaders,
 * because their text goes to each browser.
 *
 * - `fineGrain` gives the grain, or its mean when a pixel is larger than a grain.
 * - `coverAt` reads the picture of an item. A picture that is larger than its pixels shows steps at its round lines with the usual filter, so four reads
 *   make a smooth curve between the pixels there. On the round side of a can, the ways to the pixels beside have a longest length, see `readCell`.
 *   Otherwise the side shows a little of the pictures of other items, and it changes when one of them arrives.
 * - `bendAt` is the bend of a pressed rim: 1 at the edge, and 0 where the metal is flat.
 */
export const casePars = /* glsl */ `
  float grainAt(vec2 at) {
    vec2 cell = floor(at);
    vec2 on = fract(at);
    on *= on * (3.0 - 2.0 * on);
    vec4 all = fract(sin(vec4(cell.x + cell.y * 57.0) + vec4(0.0, 1.0, 57.0, 58.0)) * 43758.5453);
    return mix(mix(all.x, all.y, on.x), mix(all.z, all.w, on.x), on.y);
  }
  float fineGrain(vec2 at) {
    return mix(grainAt(at), 0.5, smoothstep(0.4, 0.9, max(fwidth(at.x), fwidth(at.y))));
  }
  vec4 coverAt(vec2 share) {
    vec2 size = vec2(textureSize(uCover, 0));
    vec2 ends = vec2(0.5) / size;
    vec2 low = min(vCover.xy, vCover.xy + vCover.zw) + ends;
    vec2 high = max(vCover.xy, vCover.xy + vCover.zw) - ends;
    vec2 at = clamp(vCover.xy + share * vCover.zw, low, high);
    vec2 pixel = at * size - 0.5;
    vec2 toRight = dFdx(at);
    vec2 toTop = dFdy(at);
    prepareCell(uCover, vec4(low, high - low), true, at, toRight, toTop);
    vec4 usual = textureGrad(uCover, at, toRight, toTop);
    if (max(fwidth(pixel.x), fwidth(pixel.y)) > 0.8) return usual;
    vec2 cell = floor(pixel);
    vec2 on = pixel - cell;
    vec2 off = 1.0 - on;
    vec2 first = off * off * off / 6.0 + (4.0 - 3.0 * on * on * (2.0 - on)) / 6.0;
    vec2 last = 1.0 - first;
    vec2 from = cell - 0.5 + (4.0 - 3.0 * on * on * (2.0 - on)) / 6.0 / first;
    vec2 to = cell + 1.5 + on * on * on / 6.0 / last;
    from = clamp(from / size, low, high);
    to = clamp(to / size, low, high);
    return first.y * (first.x * textureLod(uCover, from, 0.0) + last.x * textureLod(uCover, vec2(to.x, from.y), 0.0))
      + last.y * (first.x * textureLod(uCover, vec2(from.x, to.y), 0.0) + last.x * textureLod(uCover, to, 0.0));
  }
  float bendAt(float distance, float width) {
    return pow(clamp(1.0 - distance / width, 0.0, 1.0), 1.5);
  }`

/**
 * The color of a travel case, part by part (`CASE_PART`). `bare` is the part without the relief of the leather, and `dent` bends the light.
 *
 * - The metal has fine lines of the brush and cloudy tarnish. At the end, `detail.r` has these lines and no more the grain of the leather, because the
 *   reflection of the metal reads it, see `metalReflection` in `bookMaterial.ts`.
 * - `toRight` and `toTop` are the ways in the atlas to the pixels beside. They come before the branches, see `readCell`.
 * - `printed` is the width of the paper with the print. The cell in the atlas has its proportions. A case that folds is less wide than its paper. Then
 *   all words are smaller by the same share (`small`), and the poster gets a narrower strip. So the edge of the panel cuts no word. Below a picture, the
 *   words stay at the lower edge.
 * - Panel: the poster is 2 wide and 3 high. A folded case shows all of it, with the paper of the panel around it. The other cases show as much of it as fits, and more of its upper part. It is a paper of its own: its cut edge is pale and
 *   throws a soft shadow, so the picture ends also on a paper of the same color. The frame
 *   is a thin round wire.
 * - Leather: the seam where the front wall opens, a round waxed thread beside the edges of the front, and worn edges. One of the three distances is the
 *   one to the face itself, and the next one (`toNext`) is to its nearest edge.
 * - Corner: a plate of metal. Its round form is in `addCorners`. `inward` is the way from the edges of the case to the middle of the plate. The plate
 *   bends over these edges, its free rim is round, and the head of the rivet is a dome.
 * - Strap: woven cloth in the color of the status, as the tape of a can (`clothTone` in `canShader.ts`).
 * - Buckle: a wire with round corners and a bar in its middle. The strap goes through it, and the wire throws a soft shadow on it.
 * - Lining: red cloth with a fine weave.
 * - Hinge: a barrel of brass. Dark lines are between its knuckles.
 */
export const caseColor = /* glsl */ `
    vec3 leather = uBand[0] * (0.62 + 0.76 * detail.r);
    vec2 onSurface = abs(vInBook.z) < 2.0 || abs(vInBook.z + vBookSize.z) < 2.0 ? vInBook.xy : vec2(vInBook.z, vInBook.y);
    float tarnish = grainAt(onSurface * 0.45 + vTraits.x * 91.0);
    float brush = fineGrain(onSurface * vec2(0.5, 9.0));
    vec3 metal = uBand[1] * (0.9 + 0.1 * brush + 0.06 * tarnish);
    float fibers = 0.96 + 0.05 * fineGrain(onSurface * vec2(2.2, 6.0)) + 0.03 * fineGrain(onSurface * 7.0);
    vec2 atlasSize = vec2(textureSize(uAtlas, 0));
    float panelWidth = vBookSize.x - ${glsl(2 * PANEL.side)};
    float printed = vAtlas.w == 0.0 ? panelWidth : abs(vAtlas.z * atlasSize.x / (vAtlas.w * atlasSize.y)) * ${glsl(PANEL.to - PANEL.from)};
    printed = abs(printed - panelWidth) < 0.5 ? panelWidth : printed;
    float small = min(1.0, panelWidth / printed);
    vec2 perMm = vAtlas.zw / vec2(printed, ${glsl(PANEL.from - PANEL.to)}) / small;
    vec2 toRight = dFdx(vInBook.xy) * perMm;
    vec2 toTop = dFdy(vInBook.xy) * perMm;
    bare = 1.0;
    diffuseColor.rgb = leather;
    if (vPart < 0.5) {
      vec2 whole = vec2(panelWidth, ${glsl(PANEL.to - PANEL.from)});
      vec2 at = vec2(vInBook.x - ${glsl(PANEL.side)}, ${glsl(PANEL.to)} - vInBook.y);
      vec3 paper = vColor.rgb * fibers;
      float isOnPrint = step(at.x, printed);
      bool isWide = printed >= ${glsl(PICTURE.middle.below)};
      if (vShares.x > 1.5) {
        bool isWhole = vTraits.y > 1.5 && printed < ${glsl(PICTURE.folded.below)};
        vec2 place = isWhole ? vec2(${glsl(PICTURE.folded.width)}, ${glsl(PICTURE.folded.height)}) : isWide ? vec2(printed * small * ${glsl(PICTURE.wide.share)}, whole.y) : vec2(printed * small, printed < ${glsl(PICTURE.narrow.below)} ? ${glsl(PICTURE.narrow.height)} : ${glsl(PICTURE.middle.height)});
        vec2 onPicture = isWhole ? at - vec2(0.5 * (printed - place.x), ${glsl(PICTURE.folded.top)}) : at;
        float across = min(1.0, place.x / place.y * 1.5);
        float down = min(1.0, place.y / place.x / 1.5);
        vec2 on = vec2(0.5 + (onPicture.x / place.x - 0.5) * across, (1.0 - down) * 0.3 + onPicture.y / place.y * down);
        vec4 image = coverAt(clamp(on, 0.0, 1.0));
        vec2 toEnds = min(onPicture, place - onPicture);
        float toCut = isWhole ? min(toEnds.x, toEnds.y) : isWide ? place.x - at.x : place.y - at.y;
        float line = max(0.05, fwidth(toCut) * 0.75);
        float isPicture = smoothstep(-line, line, toCut) * isOnPrint;
        float cut = image.a * isOnPrint;
        paper *= 1.0 - 0.42 * cut * exp(min(toCut, 0.0) * 0.9);
        paper = mix(paper, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)), isPicture * image.a);
        paper = mix(paper, vec3(0.74, 0.69, 0.58), 0.7 * cut * isPicture * (1.0 - smoothstep(0.35, 0.35 + line, toCut)));
      }
      float still = isWide ? 0.5 * whole.y : whole.y;
      vec2 onText = vec2(at.x / small, still + (at.y - still) / small);
      vec2 inAtlas = vAtlas.xy + clamp(onText / vec2(printed, whole.y), 0.0, 1.0) * vAtlas.zw;
      vec4 text = readCell(uAtlas, inAtlas, toRight, toTop, prepareCell(uAtlas, vAtlas, fwidth(vPart) > 0.001, inAtlas, toRight, toTop));
      paper = mix(paper, toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0)), text.a * vShares.y * isOnPrint);
      float toFrame = min(min(at.x, whole.x - at.x), min(at.y, whole.y - at.y));
      float soft = max(0.05, fwidth(toFrame) * 0.75);
      float isFrame = 1.0 - smoothstep(${glsl(PANEL.frame)} - soft, ${glsl(PANEL.frame)} + soft, toFrame);
      paper *= 0.6 + 0.4 * smoothstep(${glsl(PANEL.frame)}, ${glsl(PANEL.frame + 1.2)}, toFrame);
      diffuseColor.rgb = mix(paper, metal, isFrame);
      foil = isFrame;
      print = 1.0 - isFrame;
      vec2 toSides = vec2(at.x < whole.x * 0.5 ? -1.0 : 1.0, at.y < whole.y * 0.5 ? 1.0 : -1.0);
      bool isAtSide = min(at.x, whole.x - at.x) < min(at.y, whole.y - at.y);
      dent = isFrame * (toFrame / ${glsl(PANEL.frame / 2)} - 1.0) * -0.9 * (isAtSide ? vec2(toSides.x, 0.0) : vec2(0.0, toSides.y));
    } else if (vPart < 1.5) {
      bare = 0.0;
      float seam = 1.0 - smoothstep(0.3, 0.3 + max(0.3, fwidth(vInBook.z)), abs(vInBook.z + ${glsl(FRONT_WALL_MM)}));
      diffuseColor.rgb *= 1.0 - 0.75 * seam;
      vec2 toEdge = min(vInBook.xy, vBookSize.xy - vInBook.xy);
      if (vInBook.z > -2.0) {
        float across = min(toEdge.x, toEdge.y) - 4.6;
        float line = abs(across);
        float along = toEdge.x < toEdge.y ? vInBook.y : vInBook.x;
        float fine = 1.0 - smoothstep(0.8, 1.6, fwidth(along));
        float thread = (1.0 - smoothstep(0.2, 0.2 + max(0.3, fwidth(line)), line)) * mix(0.6, step(0.3, fract(along / 3.2)), fine);
        float onStitch = abs(fract(along / 3.2) - 0.65) / 0.35;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.28, 0.15) * mix(1.0, smoothstep(1.0, 0.7, onStitch), fine), thread * 0.8);
        vec2 outward = toEdge.x < toEdge.y ? vec2(vInBook.x < vBookSize.x * 0.5 ? 1.0 : -1.0, 0.0) : vec2(0.0, vInBook.y < vBookSize.y * 0.5 ? 1.0 : -1.0);
        dent = outward * across * 2.2 * thread * fine;
        bare = thread * fine;
      }
      float toEnd = min(-vInBook.z, vBookSize.z + vInBook.z);
      float toNext = max(min(toEdge.x, toEdge.y), min(max(toEdge.x, toEdge.y), toEnd));
      float worn = smoothstep(5.0, 1.5, toNext) * smoothstep(0.45, 0.8, detail.b);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.125, 0.07), worn * 0.5);
    } else if (vPart < 2.9) {
      float place = floor(fract(vPart) * 8.0 + 0.5);
      vec2 from = vec2(mod(place, 2.0) > 0.5 ? 1.0 - vAcross : vAcross, place > 1.5 ? 1.0 - vCan.w : vCan.w);
      float toEnd = min(-vInBook.z, vBookSize.z + vInBook.z) / ${glsl(CORNER_MM)};
      float toFront = -vInBook.z < vBookSize.z * 0.5 ? -1.0 : 1.0;
      vec2 inward = vec2(mod(place, 2.0) > 0.5 ? -1.0 : 1.0, place > 1.5 ? -1.0 : 1.0);
      if (vInBook.x < 0.05 || vInBook.x > vBookSize.x - 0.05) {
        from.x = toEnd;
        inward.x = toFront;
      } else if (vInBook.y < 0.05 || vInBook.y > vBookSize.y - 0.05) {
        from = vec2(mod(place, 2.0) > 0.5 ? vBookSize.x - vInBook.x : vInBook.x, 0.0) / ${glsl(CORNER_MM)};
        from.y = toEnd;
        inward.y = toFront;
      }
      vec2 mm = from * ${glsl(CORNER_MM)};
      vec2 toRim = max(mm - ${glsl(CORNER_MM - PLATE_ROUND_MM)}, 0.001);
      float inside = ${glsl(PLATE_ROUND_MM)} - length(toRim);
      vec2 toRivet = mm - ${glsl(CORNER_MM * 0.52)};
      float rivet = length(toRivet);
      float edge = max(0.12, fwidth(rivet) * 0.75);
      float isRivet = 1.0 - smoothstep(2.0 - edge, 2.0 + edge, rivet);
      vec2 tilt = vec2(-bendAt(mm.x, 2.4), -bendAt(mm.y, 2.4)) + normalize(toRim) * bendAt(max(inside, 0.0), 1.1) * 1.1;
      tilt = mix(tilt, toRivet * 0.42, isRivet);
      dent = tilt * inward;
      float groove = smoothstep(1.7, 2.1, rivet) * (1.0 - smoothstep(2.1, 3.0, rivet));
      diffuseColor.rgb = metal * (1.0 - 0.55 * groove);
      foil = 1.0;
    } else if (vPart < 3.5) {
      float along = abs(vInBook.x) < 1.0 || vInBook.x > vBookSize.x - 1.0 ? vInBook.z : vInBook.x;
      diffuseColor.rgb = vCan.rgb * clothTone(vec2(along, vInBook.y - ${STRAP_MIDDLE}), ${STRAP_HALF}, dent);
      letter = 1.0;
    } else if (vPart < 4.5) {
      vec2 mm = (vec2(vAcross, vCan.w) - 0.5) * vec2(${glsl(BUCKLE.width)}, ${glsl(BUCKLE.height)});
      vec2 reach = vec2(${glsl(BUCKLE.width / 2)}, ${glsl(BUCKLE.height / 2)});
      vec2 toRound = abs(mm) - reach + 3.0;
      float toOuter = 3.0 - length(max(toRound, 0.0)) - min(max(toRound.x, toRound.y), 0.0);
      float soft = max(0.05, fwidth(mm.x) * 0.75);
      float isFrame = smoothstep(-soft, soft, toOuter) * (1.0 - smoothstep(2.4 - soft, 2.4 + soft, toOuter));
      float isBar = (1.0 - smoothstep(0.9 - soft, 0.9 + soft, abs(mm.x))) * step(2.0, toOuter);
      float isMetal = max(isFrame, isBar);
      bool isOnFront = vInBook.z > -${glsl(BUCKLE.front + 0.05)};
      vec2 outward = min(toRound.x, toRound.y) > 0.0 ? normalize(toRound) * sign(mm) : toRound.x > toRound.y ? vec2(sign(mm.x), 0.0) : vec2(0.0, sign(mm.y));
      float shade = mix(0.35, 0.85, smoothstep(0.0, 2.2, min(toOuter - 2.4, abs(mm.x) - 0.9))) * (mm.y > 0.0 ? 0.9 : 1.0);
      vec2 bend;
      float weave = clothTone(vec2(vInBook.x, mm.y), ${STRAP_HALF}, bend);
      vec3 below = (abs(mm.y) < ${STRAP_HALF} ? vCan.rgb * weave : leather) * (toOuter < 0.0 ? 0.5 : shade);
      diffuseColor.rgb = isOnFront ? mix(below, metal, isMetal) : metal;
      foil = isOnFront ? isMetal : 1.0;
      dent = !isOnFront ? vec2(0.0) : isBar > isFrame ? vec2(mm.x * 0.9, 0.0) * isBar : outward * (1.0 - toOuter / 1.2) * 0.85 * isFrame;
    } else if (vPart > 6.5) {
      float knuckle = abs(fract((vInBook.x - 0.5 * vBookSize.x) / ${glsl(HINGE.knuckle)}) - 0.5) * ${glsl(HINGE.knuckle)};
      diffuseColor.rgb = metal * mix(0.25, 1.0, smoothstep(0.15, 0.15 + max(0.25, fwidth(vInBook.x)), knuckle));
      foil = 1.0;
    } else if (vPart > 5.5) {
      vec2 onCloth = (abs(vInBook.x - vBookSize.x * 0.5) > vBookSize.x * 0.5 - 8.0 ? vInBook.zy : vInBook.y < 8.0 || vInBook.y > vBookSize.y - 8.0 ? vInBook.xz : vInBook.xy) / 0.8;
      float isNear = 1.0 - smoothstep(0.25, 0.6, max(fwidth(onCloth.x), fwidth(onCloth.y)));
      diffuseColor.rgb = ${LINING} * (0.9 + 0.2 * fineGrain(onCloth * 2.0) + 0.22 * sin(onCloth.x * 6.2832) * sin(onCloth.y * 6.2832) * isNear);
      letter = 1.0;
    } else {
      vec2 on = clamp(vec2((-vInBook.z - 0.5 * vBookSize.z) / ${glsl(SIDE_POSTER.width)} + 0.5, (${glsl(SIDE_POSTER.to)} - vInBook.y) / ${glsl(SIDE_POSTER.to - SIDE_POSTER.from)}), 0.0, 1.0);
      vec4 image = coverAt(on);
      float isPoster = image.a * min(1.0, vShares.x);
      diffuseColor.rgb = mix(vColor.rgb * fibers, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)), isPoster);
      print = 1.0;
    }
    detail.r = 0.4 + 0.2 * brush;`
