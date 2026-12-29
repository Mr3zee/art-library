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
   * Sends the next picture, and more of them up to a limit. A hidden thing keeps its picture for itself, because the graphics card has a limited number of them.
   *
   * @param most the bytes of all pictures of this call together
   * @returns `false` when the graphics card has the pictures of all visible things
   */
  send(room: Object3D, most = 0): boolean {
    const { renderer, known } = this
    const { memory } = renderer.info
    let sent = 0
    let isFull = false
    room.traverseVisible((part) => {
      if (isFull || !(part instanceof Mesh)) return
      const { map } = part.material as Material & { map?: Texture | null }
      if (!map || !(map instanceof CanvasTexture) || known.has(map as Texture)) return
      const { width, height } = map.image as HTMLCanvasElement
      const bytes = width * height * 4
      isFull = sent > 0 && sent + bytes > most
      if (isFull) return
      known.add(map as Texture)
      const before = memory.textures
      renderer.initTexture(map as Texture)
      if (memory.textures > before) sent += bytes
    })
    return sent > 0
  }
}
