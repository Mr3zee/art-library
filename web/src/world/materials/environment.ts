import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, type Texture, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'

/**
 * The light that comes from the rest of the room: a dark warm ceiling, a floor with the bounce of the wood, the
 * lamp at the upper right, and a pale window behind the reader. Metal and foil reflect it.
 */
export function createEnvironment(renderer: WebGLRenderer, tokens: Tokens): { texture: Texture; dispose: () => void } {
  const scene = new Scene()
  const box = new BoxGeometry(1, 1, 1)
  const materials: MeshBasicMaterial[] = []
  const add = (color: string, power: number, size: readonly [number, number, number], at: readonly [number, number, number], isRoom = false) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) })
    if (isRoom) material.side = BackSide
    materials.push(material)
    const mesh = new Mesh(box, material)
    mesh.scale.set(...size)
    mesh.position.set(...at)
    scene.add(mesh)
  }
  add(tokens['color.dusk'], 0.75, [10, 6, 10], [0, 0, 0], true)
  add(tokens['color.bounce'], 0.6 + tokens['light.bounce'] * 3, [10, 0.1, 10], [0, -2.9, 0])
  add(tokens['color.light'], 14, [1.6, 1, 0.2], [2.4, 2.2, 3.2])
  add(tokens['color.light'], 3.5, [0.5, 3.2, 0.2], [-3.6, 0.8, 3.4])
  // The part of the room behind the reader. Flat brass that faces the reader shows it.
  add(tokens['color.light'], 0.9, [7, 3, 0.2], [0.6, 1, 4.8])
  add(tokens['color.light'], 2.2, [2.6, 1, 0.2], [1, 1.5, 4.6])
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.03)
  generator.dispose()
  box.dispose()
  for (const material of materials) material.dispose()
  return {
    texture: target.texture,
    dispose: () => {
      target.dispose()
    },
  }
}
