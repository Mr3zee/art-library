import { DoubleSide, FrontSide, type IUniform, type MeshPhysicalMaterial, type Texture } from 'three'
import type { Tokens } from '../../src/design/schema.ts'
import * as books from '../../src/world/materials/bookMaterial.ts'
import type { BookUniforms } from '../../src/world/materials/bookMaterial.ts'
import type { Surface } from '../../src/world/materials/surfaces.ts'
import type { Binding } from '../../src/world/books/caseGeometry.ts'
import { OPTIONS } from './options.ts'

export type { BookUniforms }
export { createBookShadow } from '../../src/world/materials/bookMaterial.ts'

const CAN = 3
/** The length of the band as an angle. It is as long as the can is high, so its cell in the atlas has the size of the can. */
export const BAND_ANGLE = 2.04

const canColor = /* glsl */ `
  if (uKind == ${String(CAN)}) {
    float radius = 0.5 * vBookSize.y;
    // Three tins, from warm to dark. The numbers are linear colors.
    float which = fract(vTraits.x * 13.7);
    vec3 tin = which < 0.45 ? vec3(0.42, 0.39, 0.33) : which < 0.8 ? vec3(0.27, 0.25, 0.21) : vec3(0.36, 0.30, 0.19);
    tin *= 0.8 + 0.4 * detail.r;
    if (vPart < 0.5) {
      float toEnd = min(vInBook.x, vBookSize.x - vInBook.x);
      float side = vInBook.x * 2.0 < vBookSize.x ? -1.0 : 1.0;
      float soft = max(0.05, fwidth(vInBook.x) * 0.75);
      float lip = 1.0 - smoothstep(1.55 - soft, 1.55 + soft, toEnd);
      // With one strip, the light bends on the lip as on a round wire of 1.6 mm.
      if (vPart < 0.1) dent.x = side * lip * clamp((0.8 - toEnd) / 0.5, -1.5, 2.5);
      float isBand = (1.0 - lip) * (1.0 - smoothstep(1.015, 1.025, abs(vAngle)));
      vec2 share = vec2(vInBook.x / vBookSize.x, 0.5 - vAngle / ${BAND_ANGLE.toFixed(2)});
      vec4 text = texture2D(uAtlas, vAtlas.xy + clamp(share, 0.0, 1.0) * vAtlas.zw);
      vec3 paper = mix(vColor.rgb, toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0)), text.a * vShares.y);
      paper *= 0.94 + 0.12 * detail.r;
      // The shadow of the lip on the band.
      paper *= 0.55 + 0.45 * smoothstep(1.55, 2.3, toEnd);
      foil = 1.0 - isBand;
      diffuseColor.rgb = mix(tin, paper, isBand);
      if (vTape.r >= 0.0) {
        float width = fwidth(vAngle) * 0.75;
        float isTape = 1.0 - smoothstep(0.1 - width, 0.1 + width, abs(vAngle - 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vTape * (0.75 + 0.5 * detail.r), isTape);
        foil *= 1.0 - isTape;
        dent.x *= 1.0 - 0.7 * isTape;
      }
    } else if (vPart < 3.5) {
      vec2 at = vec2(vInBook.y - radius, vInBook.z + radius) / radius;
      float ring = length(at);
      vec2 out2 = at / max(0.001, ring);
      // Two pressed rings near the edge.
      dent = -out2 * (smoothstep(0.93, 0.95, ring) - smoothstep(0.95, 0.97, ring) - smoothstep(0.80, 0.82, ring) + smoothstep(0.82, 0.84, ring)) * 0.6;
      diffuseColor.rgb = tin;
      foil = 1.0;
      if (vPart < 1.5 && vShares.x > 0.0) {
        vec2 onLabel = vec2(0.5 - at.y / 1.05, 0.5 - at.x / 1.575);
        vec4 image = texture2D(uCover, vCover.xy + clamp(onLabel, 0.0, 1.0) * vCover.zw);
        float isLabel = step(max(abs(onLabel.x - 0.5), abs(onLabel.y - 0.5)), 0.5) * image.a * vShares.x;
        diffuseColor.rgb = mix(tin, toLinear(image.a > 0.004 ? image.rgb / image.a : vec3(0.0)), isLabel);
        foil = 1.0 - isLabel;
      }
    } else if (vPart < 4.5) {
      // The separator is pale enamel.
      diffuseColor.rgb = vec3(0.80, 0.72, 0.52);
    } else if (vPart < 5.5) {
      vec2 onLabel = clamp(vec2((vInBook.x - 4.5) / (vBookSize.x - 9.0), 1.0 - (vInBook.y - 16.0) / 132.0), 0.0, 1.0);
      vec4 text = texture2D(uAtlas, vAtlas.xy + onLabel * vAtlas.zw);
      diffuseColor.rgb = mix(vColor.rgb, toLinear(text.a > 0.004 ? text.rgb / text.a : vec3(0.0)), text.a * vShares.y);
    } else {
      foil = step(6.5, vPart) * step(vPart, 7.5);
      diffuseColor.rgb = (vPart < 6.5 ? vec3(0.03, 0.022, 0.018) : foil > 0.5 ? vec3(0.48, 0.45, 0.36) : max(vTape, vec3(0.02))) * (0.6 + 0.8 * detail.r);
    }
  } else `

/** Adds the branch of the can to the shader of all parts of a book. So a can needs no program of its own. */
function addCan<T extends MeshPhysicalMaterial>(material: T, isCan: boolean): T {
  const patch = material.onBeforeCompile.bind(material)
  const isOwn = isCan && OPTIONS.program === 'own'
  material.onBeforeCompile = (shader, renderer) => {
    patch(shader, renderer)
    if (isCan) shader.uniforms['uKind'] = { value: CAN }
    const swap = (stage: 'vertexShader' | 'fragmentShader', from: string, to: string) => {
      if (!shader[stage].includes(from)) throw new Error(`The shader of the books changed: ${from}`)
      shader[stage] = shader[stage].replace(from, to)
    }
    swap('vertexShader', 'varying float vAcross;', 'varying float vAcross;\nvarying float vAngle;\nvarying vec3 vTape;')
    swap('vertexShader', 'if (uKind == 0) {', `vAngle = part.z;
      vTape = vec3(-1.0);
      if (uKind == ${String(CAN)}) {
        // The color of the tape is one number, because all sixteen attributes are in use. 0 is a can without a tape.
        if (traits.z > 0.5) {
          vTape = vec3(floor((traits.z - 1.0) / 65536.0), mod(floor((traits.z - 1.0) / 256.0), 256.0), mod(traits.z - 1.0, 256.0)) / 255.0;
          vTape *= vTape;
        }
        vec2 onCan = part.x < 0.5 || part.x > 3.5 ? vec2(inBook.x, part.z * 0.5 * bookSize.y) : inBook.yz;
        vNormalMapUv = onCan / uTile + vec2(fract(traits.x * 7.31), fract(traits.x * 3.17));
      } else if (uKind == 0) {`)
    swap('fragmentShader', 'varying float vAcross;', 'varying float vAcross;\nvarying float vAngle;\nvarying vec3 vTape;')
    swap('fragmentShader', 'if (uKind == 0) {\n    diffuseColor.rgb *= vColor.rgb;', `${canColor}if (uKind == 0) {\n    diffuseColor.rgb *= vColor.rgb;`)
    swap('fragmentShader', 'float roughnessFactor = roughness;', `float roughnessFactor = uKind == ${String(CAN)} ? mix(0.62, uFoil.y, foil) * (0.7 + 0.3 * detail.g) : roughness;`)
    swap('fragmentShader', 'if (uKind == 0 && vFocus > 0.5) {', `if ((uKind == 0 || uKind == ${String(CAN)}) && vFocus > 0.5) {`)
    swap('fragmentShader', 'bool isCover = uKind == 0;', `bool isCover = uKind == 0 || uKind == ${String(CAN)};`)
    if (!isOwn) return
    // The compiler removes all other branches.
    for (const stage of ['vertexShader', 'fragmentShader'] as const) swap(stage, 'uniform int uKind;', `const int uKind = ${String(CAN)};`)
    swap('fragmentShader', 'material.sheenColor *= 1.0 - letter;', '')
    Object.assign(shader, { sheen: false })
  }
  material.customProgramCacheKey = () => (isOwn ? 'can' : 'book')
  return material
}

const TIN = [0.85, 0.42]

export function createCoverMaterial(_: Binding, surface: Surface, uniforms: BookUniforms, tokens: Tokens, uCover: IUniform<Texture | null>): MeshPhysicalMaterial {
  // The can in the hand comes with its own picture, and its lips are geometry.
  const material = books.createCoverMaterial('PAPER', surface, uniforms, tokens, uCover)
  const patch = material.onBeforeCompile.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    patch(shader, renderer)
    shader.uniforms['uFoil'] = { value: TIN }
  }
  material.side = FrontSide
  material.shadowSide = DoubleSide
  // Tin and paper shine as usual things.
  material.specularIntensity = 1
  return addCan(material, true)
}

export const createPagesMaterial = (surface: Surface, uniforms: BookUniforms, tokens: Tokens) => addCan(books.createPagesMaterial(surface, uniforms, tokens), false)
export const createRibbonMaterial = (uniforms: BookUniforms, tokens: Tokens) => addCan(books.createRibbonMaterial(uniforms, tokens), false)
