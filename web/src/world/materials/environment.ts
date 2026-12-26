import {
  BackSide,
  BoxGeometry,
  Color,
  FrontSide,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  type Camera,
  type Material,
  type Object3D,
  type Texture,
  type WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three'
import type { Tokens } from '../../design/schema.ts'
import { countDrawing } from '../picture/reach.ts'
import type { PatientCompiler } from './patience.ts'

export interface Environment {
  /** The light with the lamp, or `null` before `finish`. */
  readonly day: Texture | null
  /** The light around the furniture now. */
  now: Texture
  /** Adds the light of the lamp to the light of the night. @param even the part of the lamp's light that comes from all sides, from white walls */
  mix: (lamp: Color, night: number, even: number) => void
  /** Draws all pictures of the light. The shaders must be ready. */
  finish: () => void
  dispose: () => void
}

/** The direction of a point of each face, from its place on the face. The graphics card has this order. */
const FACES = ['1.0, -at.y, -at.x', '-1.0, -at.y, at.x', 'at.x, 1.0, at.y', 'at.x, -1.0, -at.y', 'at.x, -at.y, 1.0', '-at.x, -at.y, -1.0']

/**
 * The light of the room with the lamp, and the light of the night through a window at the left. The sum of both is a third
 * picture. The graphics card draws it only while the light changes, so a frame reads one picture, as with one light.
 */
export function createEnvironment(renderer: WebGLRenderer, tokens: Tokens, compiler: PatientCompiler): Environment {
  let isStarting = true
  // The generator has its materials for itself. In the first run, it compiles each of them, and it draws nothing.
  const generator = new PMREMGenerator(
    new Proxy(renderer, {
      get: (target, name) =>
        name === 'render' && isStarting
          ? (object: Object3D, camera: Camera) => { compiler.add(object, camera, { material: object instanceof Mesh ? (object.material as Material) : null, target: renderer.getRenderTarget() }) }
          : (Reflect.get(target, name) as unknown),
    }),
  )
  const rooms = [
    buildRoom((add) => {
      lightRoom(add, tokens)
    }),
    buildRoom((add) => {
      lightNight(add, tokens)
    }),
  ] as const
  // The first run gives an empty picture with the right form.
  const now = filterRoom(generator, rooms[0].scene)
  // A shader compiles later for this picture. If the picture were gone, the compile would make it again, and nothing would release it.
  const spare = filterRoom(generator, rooms[1].scene)
  isStarting = false
  let pictures: WebGLCubeRenderTarget[] = []
  const uniforms = {
    uDay: { value: null as Texture | null },
    uNight: { value: null as Texture | null },
    uLamp: { value: new Color(-1, -1, -1) },
    uMoon: { value: 0 },
    uEven: { value: 0 },
    /** The picture of the lit room has the color of the light already, so only the change of the lamp counts. */
    uWhite: { value: (({ r, g, b }) => new Color(1 / r, 1 / g, 1 / b))(new Color(tokens['color.light'])) },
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
      uniform float uEven;
      uniform vec3 uWhite;
      uniform int uFace;
      uniform float uLevel;
      void main() {
        vec3 to = ${FACES.map((direction, face) => (face < 5 ? `uFace == ${String(face)} ? vec3(${direction}) : ` : `vec3(${direction})`)).join('')};
        gl_FragColor = vec4((textureLod(uDay, to, uLevel).rgb * uWhite + uEven) * uLamp + textureLod(uNight, to, uLevel).rgb * uMoon, 1.0);
      }`,
  })
  const quad = new Mesh(new PlaneGeometry(2, 2), sum)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  compiler.add(quad, camera, { target: now })
  /** Each level is the light for one roughness of a material. */
  const levels = now.texture.mipmaps.length
  const draw = () => {
    if (pictures.length === 0) return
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
    countDrawing(now.texture)
    now.viewport.set(0, 0, now.width, now.height)
    renderer.setRenderTarget(before)
    renderer.shadowMap.needsUpdate = needsUpdate
  }
  const forgetRooms = () => {
    generator.dispose()
    spare.dispose()
    for (const room of rooms) room.dispose()
  }
  return {
    get day() {
      return uniforms.uDay.value
    },
    now: now.texture,
    mix: (lamp, moon, even) => {
      if (uniforms.uLamp.value.equals(lamp) && uniforms.uMoon.value === moon && uniforms.uEven.value === even) return
      uniforms.uEven.value = even
      uniforms.uLamp.value.copy(lamp)
      uniforms.uMoon.value = moon
      draw()
    },
    finish: () => {
      const [day, night] = [filterRoom(generator, rooms[0].scene), filterRoom(generator, rooms[1].scene)]
      uniforms.uDay.value = day.texture
      uniforms.uNight.value = night.texture
      pictures = [day, night]
      forgetRooms()
      draw()
    },
    dispose: () => {
      forgetRooms()
      for (const target of [...pictures, now]) target.dispose()
      sum.dispose()
      quad.geometry.dispose()
    },
  }
}

const filterRoom = (generator: PMREMGenerator, scene: Scene) => generator.fromScene(scene, 0.03)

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

function buildRoom(light: (add: Add) => void) {
  const scene = new Scene()
  const box = new BoxGeometry(1, 1, 1)
  const materials: ShaderMaterial[] = []
  light((color, power, size, at, isRoom = false) => {
    // A basic material would need the large shader for all its options.
    const material = new ShaderMaterial({
      side: isRoom ? BackSide : FrontSide,
      uniforms: { uColor: { value: new Color(color).multiplyScalar(power) } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.0); }',
    })
    materials.push(material)
    const mesh = new Mesh(box, material)
    mesh.scale.set(...size)
    mesh.position.set(...at)
    scene.add(mesh)
  })
  return {
    scene,
    dispose: () => {
      box.dispose()
      for (const material of materials) material.dispose()
    },
  }
}
