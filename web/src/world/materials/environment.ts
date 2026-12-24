import {
  BackSide,
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  type Texture,
  type WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three'
import type { Tokens } from '../../design/schema.ts'

export interface Environment {
  day: Texture
  /** The light around the furniture now. */
  now: Texture
  /** Adds the light of the lamp to the light of the night. */
  mix: (lamp: Color, night: number) => void
  dispose: () => void
}

/** The direction of a point of each face, from its place on the face. The graphics card has this order. */
const FACES = ['1.0, -at.y, -at.x', '-1.0, -at.y, at.x', 'at.x, 1.0, at.y', 'at.x, -1.0, -at.y', 'at.x, -at.y, 1.0', '-at.x, -at.y, -1.0']

/**
 * The light of the room with the lamp, and the light of the night through a window at the left. The sum of both is a third
 * picture. The graphics card draws it only while the light changes, so a frame reads one picture, as with one light.
 */
export function createEnvironment(renderer: WebGLRenderer, tokens: Tokens): Environment {
  const day = drawRoom(renderer, (add) => {
    lightRoom(add, tokens)
  })
  const night = drawRoom(renderer, (add) => {
    lightNight(add, tokens)
  })
  const now = drawRoom(renderer, () => undefined)
  const uniforms = {
    uDay: { value: day.texture },
    uNight: { value: night.texture },
    uLamp: { value: new Color(-1, -1, -1) },
    uMoon: { value: 0 },
    uFace: { value: 0 },
    uLevel: { value: 0 },
  }
  const sum = new ShaderMaterial({
    uniforms,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 at; void main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 at;
      uniform samplerCube uDay;
      uniform samplerCube uNight;
      uniform vec3 uLamp;
      uniform float uMoon;
      uniform int uFace;
      uniform float uLevel;
      void main() {
        vec3 to = ${FACES.map((direction, face) => (face < 5 ? `uFace == ${String(face)} ? vec3(${direction}) : ` : `vec3(${direction})`)).join('')};
        gl_FragColor = vec4(textureLod(uDay, to, uLevel).rgb * uLamp + textureLod(uNight, to, uLevel).rgb * uMoon, 1.0);
      }`,
  })
  const quad = new Mesh(new PlaneGeometry(2, 2), sum)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  /** Each level is the light for one roughness of a material. */
  const levels = now.texture.mipmaps.length
  return {
    day: day.texture,
    now: now.texture,
    mix: (lamp, moon) => {
      if (uniforms.uLamp.value.equals(lamp) && uniforms.uMoon.value === moon) return
      uniforms.uLamp.value.copy(lamp)
      uniforms.uMoon.value = moon
      const before = renderer.getRenderTarget()
      const { needsUpdate } = renderer.shadowMap
      renderer.shadowMap.needsUpdate = false
      for (let level = 0; level < levels; level++) {
        // The renderer doesn't make the view smaller for a smaller level.
        now.viewport.set(0, 0, now.width >> level, now.height >> level)
        for (let face = 0; face < FACES.length; face++) {
          uniforms.uFace.value = face
          uniforms.uLevel.value = level
          renderer.setRenderTarget(now, face, level)
          renderer.render(quad, camera)
        }
      }
      now.viewport.set(0, 0, now.width, now.height)
      renderer.setRenderTarget(before)
      renderer.shadowMap.needsUpdate = needsUpdate
    },
    dispose: () => {
      for (const target of [day, night, now]) target.dispose()
      sum.dispose()
      quad.geometry.dispose()
    },
  }
}

type Vector = readonly [number, number, number]
type Add = (color: string, power: number, size: Vector, at: Vector, isRoom?: boolean) => void

/**
 * The light that comes from the rest of the room: a dark warm ceiling, a floor with the bounce of the wood, the
 * lamp at the upper right, and a pale window behind the reader. Metal and foil reflect it.
 */
function lightRoom(add: Add, tokens: Tokens) {
  add(tokens['color.dusk'], 0.5, [10, 6, 10], [0, 0, 0], true)
  add(tokens['color.bounce'], 0.4 + tokens['light.bounce'] * 2, [10, 0.1, 10], [0, -2.9, 0])
  add(tokens['color.light'], 14, [1.6, 1, 0.2], [2.4, 2.2, 3.2])
  add(tokens['color.moon'], 2.6, [0.5, 3.2, 0.2], [-3.6, 0.8, 3.4])
  // The part of the room behind the reader. Flat brass that faces the reader shows it.
  add(tokens['color.light'], 0.8, [7, 3, 0.2], [0.6, 1, 4.8])
  add(tokens['color.light'], 2.2, [2.6, 1, 0.2], [1, 1.5, 4.6])
}

function lightNight(add: Add, tokens: Tokens) {
  add(tokens['color.night'], 0.8, [10, 6, 10], [0, 0, 0], true)
  add(tokens['color.moon'], 9, [0.4, 3.4, 2.4], [-4.4, 1.2, 2.2])
  add(tokens['color.moon'], 0.7, [7, 3, 0.2], [-0.6, 1, 4.8])
}

function drawRoom(renderer: WebGLRenderer, light: (add: Add) => void): WebGLCubeRenderTarget {
  const scene = new Scene()
  const box = new BoxGeometry(1, 1, 1)
  const materials: MeshBasicMaterial[] = []
  light((color, power, size, at, isRoom = false) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) })
    if (isRoom) material.side = BackSide
    materials.push(material)
    const mesh = new Mesh(box, material)
    mesh.scale.set(...size)
    mesh.position.set(...at)
    scene.add(mesh)
  })
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.03)
  generator.dispose()
  box.dispose()
  for (const material of materials) material.dispose()
  return target
}
