import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'

export interface Environment {
  day: Texture
  night: Texture
  dispose: () => void
}

/** The light of the room with the lamp, and the light of the night through a window at the left. */
export function createEnvironment(renderer: WebGLRenderer, tokens: Tokens): Environment {
  const day = drawRoom(renderer, (add) => {
    lightRoom(add, tokens)
  })
  const night = drawRoom(renderer, (add) => {
    lightNight(add, tokens)
  })
  return {
    day: day.texture,
    night: night.texture,
    dispose: () => {
      day.dispose()
      night.dispose()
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

function drawRoom(renderer: WebGLRenderer, light: (add: Add) => void) {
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
