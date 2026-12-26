import { Color, DoubleSide, MeshPhysicalMaterial, ShaderChunk, type IUniform, type Material } from 'three'
import { tokens } from '../../../design/design.ts'
import colors from '../../../design/games.colors.json' with { type: 'json' }
import type { SharedMaterials } from '../../materials/materials.ts'
import { setUniforms } from '../../picture/reach.ts'

/** The matt paint below the coat. */
const PAINT = { roughness: 0.62, shine: 0.16 }
/** The hard clear coat. */
const COAT_ROUGHNESS = 0.07

const glsl = (value: number) => value.toFixed(4)
const height = (aboveFloor: number) => glsl(tokens['size.floor'] + aboveFloor)

/**
 * What the coat reflects: the part of the room that the reader never sees. A picture of the surroundings would give a soft light that runs over a
 * complete door, and the steel would look like soap. This room has only a few things with clear edges, so a flat door is even:
 *
 * - A window in the wall behind the reader, with panes. It is the one small shape on the doors.
 * - The lit foot of the same wall, as one long line low on the doors.
 * - The lit edges of the ceiling and of the side walls. They are the thin lines of light on the folds. A flat face can look there too, when the reader sees it
 *   from the side. Then a glow would run over it, so only a sheet that bends shows them.
 *
 * All lengths are millimeters in the room, and all lights are parts of the light around the furniture.
 */
const reflectedRoom = /* glsl */ `
  const float WALL_AT = 3300.0;
  const vec2 WINDOW_AT = vec2(1330.0, ${height(330)});
  const vec2 WINDOW_HALF = vec2(72.0, 100.0);
  const vec2 BARS = vec2(4.5, 4.5);
  const float FOOT_AT = ${height(100)};
  const float FOOT_HALF = 12.0;
  /** The bumps in the coat, and the grains of the matt paint. */
  const float SKIN_MM = 3.4;
  const float GRAIN_MM = 0.55;

  float inside(float distance, float soft) { return smoothstep(-soft, soft, distance); }

  /** A bright line, for example the edge of the ceiling. A pixel that is wider than the line gets its part of the light, so the line never breaks. */
  float line(float at, float middle, float halfWidth) {
    float pixel = fwidth(at) * 0.6;
    return inside(halfWidth - abs(at - middle), max(halfWidth * 0.6, pixel)) * halfWidth / max(halfWidth, pixel);
  }

  /**
   * @param from a point of the coat
   * @param to where it looks
   * @param bend how much the sheet turns in one millimeter: 0.7 on a fold, 0.1 on the hood of a vent, and 0 on a flat face
   * @param turn how much it turns in one pixel
   */
  vec3 lookIntoRoom(vec3 from, vec3 to, vec3 around, float bend, float turn) {
    float light = mix(0.3, 0.75, smoothstep(0.16, 0.7, to.y));
    light = mix(light, 0.45, smoothstep(0.1, 0.5, -to.y));
    // The white wall behind the cabinet is near and lit.
    light = mix(max(light, 0.42), light, smoothstep(-0.45, 0.1, to.z));
    float sharp = CEILING_LINE * min(1.0, bend * 5.0) * line(to.y, 0.66, 0.05) + SIDE_LINE * min(1.0, bend * 2.0) * line(abs(to.x), 0.8, 0.07);
    // From far away, a fold is thinner than a pixel. The pixel can't find the line on it, so the complete fold has its middle light.
    light += LINE_LIGHT * mix(sharp, FAR_LINE * min(1.0, bend * 2.0), smoothstep(0.25, 0.7, turn));
    vec3 seen = around * light;
    if (to.z > 0.2) {
      vec2 at = (from + to * (WALL_AT - from.z) / to.z).xy;
      // An edge is never sharper than a pixel.
      vec2 soft = max(vec2(4.0), fwidth(at) * 0.7);
      seen += around * FOOT_LIGHT * inside(FOOT_HALF - abs(at.y - FOOT_AT), max(9.0, soft.y));
      vec2 pane = abs(at - WINDOW_AT);
      float glass = inside(WINDOW_HALF.x - pane.x, soft.x) * inside(WINDOW_HALF.y - pane.y, soft.y);
      glass *= inside(pane.x - BARS.x, soft.x) * inside(pane.y - BARS.y, soft.y);
      // The sky is brighter at its upper part.
      seen += WINDOW_LIGHT * glass * mix(0.5, 1.0, smoothstep(-1.0, 1.0, (at.y - WINDOW_AT.y) / WINDOW_HALF.y));
    }
    return seen;
  }

  float speck(ivec3 cell) {
    uint value = uint(cell.x) * 668265261u ^ uint(cell.y) * 374761393u ^ uint(cell.z) * 2654435761u;
    value = (value ^ (value >> 15)) * 2246822507u;
    return float((value ^ (value >> 13)) & 0xffffu) / 65535.0;
  }

  /** Soft bumps of about one unit, from -1 to 1, and their slope. */
  vec4 bumps(vec3 at) {
    ivec3 cell = ivec3(floor(at));
    vec3 inner = fract(at);
    vec3 share = inner * inner * (3.0 - 2.0 * inner);
    vec3 rise = 6.0 * inner * (1.0 - inner);
    vec4 low = vec4(speck(cell), speck(cell + ivec3(1, 0, 0)), speck(cell + ivec3(0, 1, 0)), speck(cell + ivec3(1, 1, 0)));
    vec4 high = vec4(speck(cell + ivec3(0, 0, 1)), speck(cell + ivec3(1, 0, 1)), speck(cell + ivec3(0, 1, 1)), speck(cell + ivec3(1, 1, 1)));
    vec4 mixed = mix(low, high, share.z);
    vec2 along = mix(mixed.xz, mixed.yw, share.x);
    vec2 deep = mix((high - low).xz, (high - low).yw, share.x);
    vec3 slope = rise * vec3(mix(mixed.y - mixed.x, mixed.w - mixed.z, share.y), along.y - along.x, mix(deep.x, deep.y, share.y));
    return vec4(slope * 2.0, mix(along.x, along.y, share.y) * 2.0 - 1.0);
  }

  /** The long shallow waves that the press leaves. A sheet is never quite flat, so a reflection bends. */
  vec3 waves(vec3 at) {
    return vec3(
      0.0021 * sin(at.x * 0.0093 + at.y * 0.0061 + 0.4) + 0.0011 * sin(at.y * 0.021 + at.x * 0.004),
      0.0026 * sin(at.x * 0.0117 + 0.9) + 0.0013 * sin(at.x * 0.0261 + at.y * 0.013) + 0.0007 * sin(at.y * 0.017),
      0.0017 * sin(at.x * 0.0081 + at.z * 0.0123));
  }`

const PARTS = {
  own: 'getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )',
  coat: 'getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness )',
}

/** The matt paint gets the light around it as one even value, and the coat looks into the room. */
function readLights(): string {
  const { lights_fragment_maps: chunk } = ShaderChunk
  if (!chunk.includes(PARTS.own) || !chunk.includes(PARTS.coat)) throw new Error('three.js has another way to read the light around a thing.')
  return chunk
    .replace(PARTS.own, 'lightAround')
    .replace(PARTS.coat, 'lookIntoRoom(vInRoom, transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), lightAround, sheetBend, pixelTurn)')
}

/** The window and the foot of the wall, by the lamp and by night. The lamp is brighter than the window, so the eye sees less of it. */
const WINDOW = { lamp: new Color(colors.window).multiplyScalar(4.2), night: new Color(tokens['color.moon']).multiplyScalar(1.6) }
const FOOT = { lamp: 1.1, night: 1.1 }

const LINES = { ceiling: 8, side: 7, far: 4, night: 2 }

/** Red sheet steel: a matt paint below a hard clear coat. `tint` of the geometry is the part of the light that comes to a point, see `SteelBuilder`. */
export const createLacquer = (color: string) => ({ night }: SharedMaterials): Material => {
  const material = new MeshPhysicalMaterial({
    color, roughness: PAINT.roughness, specularIntensity: PAINT.shine, clearcoat: 1, clearcoatRoughness: COAT_ROUGHNESS,
    // The skin of a vent has no thickness.
    shadowSide: DoubleSide,
  })
  const uniforms: Record<string, IUniform> = { uNight: night.uNight }
  setUniforms(material, uniforms)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nvarying float vLight;\nvarying vec3 vInRoom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = tint;\nvInRoom = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vLight;
        varying vec3 vInRoom;
        uniform float uNight;
        #define FOOT_LIGHT mix(${glsl(FOOT.lamp)}, ${glsl(FOOT.night)}, uNight)
        #define WINDOW_LIGHT mix(${vector(WINDOW.lamp)}, ${vector(WINDOW.night)}, uNight)
        #define LINE_LIGHT mix(1.0, ${glsl(LINES.night)}, uNight)
        #define CEILING_LINE ${glsl(LINES.ceiling)}
        #define SIDE_LINE ${glsl(LINES.side)}
        #define FAR_LINE ${glsl(LINES.far)}
        ${reflectedRoom}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>
        // The skin of the hard paint is visible only from near.
        float skinPixel = length(fwidth(vInRoom));
        float pixelTurn = length(fwidth(vNormal));
        float sheetBend = pixelTurn / skinPixel;
        vec4 skin = bumps(vInRoom / SKIN_MM) * (1.0 - smoothstep(0.08, 0.3, skinPixel / SKIN_MM));
        vec4 grain = bumps(vInRoom / GRAIN_MM) * (1.0 - smoothstep(0.3, 0.9, skinPixel / GRAIN_MM));
        clearcoatNormal = normalize(clearcoatNormal + mat3(viewMatrix) * (waves(vInRoom) + skin.xyz * 0.00035));
        normal = normalize(normal + mat3(viewMatrix) * grain.xyz * 0.035);
        diffuseColor.rgb *= 1.0 + grain.w * 0.035 + skin.w * 0.012;`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
        vec3 lightAround = textureLod(envMap, envMapRotation * vec3(0.0, 0.0, 1.0), ENVMAP_MAX_LOD).rgb * envMapIntensity;`)
      .replace('#include <lights_fragment_maps>', readLights())
      .replace('#include <opaque_fragment>', 'outgoingLight *= vLight;\n#include <opaque_fragment>')
  }
  material.customProgramCacheKey = () => 'lacquer'
  return material
}

const vector = ({ r, g, b }: Color) => `vec3(${[r, g, b].map(glsl).join(', ')})`
