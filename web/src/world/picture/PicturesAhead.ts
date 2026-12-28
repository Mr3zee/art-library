import { CanvasTexture, Mesh, type Material, type Object3D, type Texture, type WebGLRenderer } from 'three'

/**
 * Sends the words on the things outside the window to the graphics card while the room is at rest. Without this, the first way of the camera on a phone sent the
 * labels of the drawers and the ones of the shelves in one frame.
 */
export class PicturesAhead {
  private readonly renderer: WebGLRenderer
  private readonly known = new WeakSet<Texture>()

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
  }

  /**
   * Sends one picture. A hidden thing keeps its picture for itself, because the graphics card has a limited number of them.
   *
   * @returns `false` when the graphics card has the pictures of all visible things
   */
  sendOne(room: Object3D): boolean {
    const { renderer, known } = this
    const { memory } = renderer.info
    let hasSent = false
    room.traverseVisible((part) => {
      if (hasSent || !(part instanceof Mesh)) return
      const { map } = part.material as Material & { map?: Texture | null }
      if (!map || !(map instanceof CanvasTexture) || known.has(map as Texture)) return
      known.add(map as Texture)
      const before = memory.textures
      renderer.initTexture(map as Texture)
      hasSent = memory.textures > before
    })
    return hasSent
  }
}
