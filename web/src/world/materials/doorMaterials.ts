import { Color, ShaderChunk, Vector3, type IUniform, type MeshStandardMaterial } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { setUniforms, uniformsOf } from '../picture/reach.ts'

/** From the upper left of the reader. */
const DIRECTION = new Vector3(-0.52, 0.62, 0.72).normalize()
/** The brightness of the light on the door, with the lamp and in the night. */
const POWER = { lamp: 2.5, moon: 0.85 }

export interface DoorLight {
  uDoorLight: IUniform<Color>
  /** @param lamp the color and the strength of the lamp. @param night from 0 in the light of the lamp to 1 in the night */
  set: (lamp: Color, strength: number, night: number) => void
}

export function createDoorLight(tokens: Tokens): DoorLight {
  const moon = new Color(tokens['color.moon'])
  const uDoorLight = { value: new Color() }
  return {
    uDoorLight,
    set: (lamp, strength, night) => {
      const { value } = uDoorLight
      const [r, g, b] = (['r', 'g', 'b'] as const).map((part) => lamp[part] * strength * POWER.lamp + moon[part] * night * POWER.moon)
      value.setRGB(r ?? 0, g ?? 0, b ?? 0)
    },
  }
}

const LAMPS = /#if \( NUM_POINT_LIGHTS > 0 \) &&[^]*?(?=#if defined\( RE_IndirectDiffuse \))/

/**
 * A material for the things right in front of the reader, such as the sliding door. The lamp and the moon are behind these things, so
 * they have one light from the side of the reader. The light is a part of the shader and not a light of the scene. So the other materials
 * stay as they are, and a door over the whole window costs less than the room behind it.
 */
export function inDoorLight<M extends MeshStandardMaterial>(material: M, { uDoorLight }: DoorLight): M {
  const compile = material.onBeforeCompile.bind(material)
  const key = material.customProgramCacheKey.bind(material)
  setUniforms(material, { ...uniformsOf(material), uDoorLight })
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    shader.uniforms['uDoorLight'] = uDoorLight
    const { x, y, z } = DIRECTION
    const light = /* glsl */ `
      IncidentLight doorLight;
      doorLight.color = uDoorLight;
      doorLight.direction = vec3( ${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)} );
      doorLight.visible = true;
      RE_Direct( doorLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      `
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uDoorLight;')
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace(LAMPS, light))
  }
  material.customProgramCacheKey = () => `${key()}-door`
  return material
}
