import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type IUniform, type Texture } from 'three'
import type { Rect } from '../papers/rect.ts'
import { paintInk } from './inkPainter.ts'

/** The text of a page as a picture for the 3D scene. It keeps its canvas and its texture while the page has the same size. */
export class InkPicture {
  private readonly uniform: IUniform<Texture | null>
  private readonly getsSmall: boolean
  private canvas: HTMLCanvasElement | null = null
  private texture: CanvasTexture | null = null
  /** The place of the picture on the window, and the size of the window. With two sides, it is the place of each one. */
  place: { rect: Rect; width: number; height: number } | null = null

  /** @param getsSmall the page gets much smaller on its way, as the card of a can. Without smaller copies of the picture, its thin lines blink then. */
  constructor(uniform: IUniform<Texture | null>, getsSmall = false) {
    this.uniform = uniform
    this.getsSmall = getsSmall
  }

  /**
   * @param scale pixels of the picture for one CSS pixel
   * @param below the other side of a card, see `paintInk` in `inkPainter.ts`
   */
  paint(root: HTMLElement, scale: number, below: readonly HTMLElement[] = []) {
    this.canvas ??= document.createElement('canvas')
    const { width, height } = this.canvas
    this.place = { rect: paintInk(root, this.canvas, scale, below), width: window.innerWidth, height: window.innerHeight }
    // The texture of the graphics card can't change its size.
    if (this.canvas.width !== width || this.canvas.height !== height) this.disposeTexture()
    if (!this.texture) {
      this.texture = new CanvasTexture(this.canvas)
      this.texture.premultiplyAlpha = true
      this.texture.generateMipmaps = this.getsSmall
      this.texture.minFilter = this.getsSmall ? LinearMipmapLinearFilter : LinearFilter
      this.texture.anisotropy = 4
    }
    this.texture.needsUpdate = true
    this.uniform.value = this.texture
  }

  get isPainted(): boolean {
    return this.texture !== null
  }

  /** The picture can have a private text, so it goes away with the book. */
  forget() {
    this.disposeTexture()
    this.canvas = null
    this.uniform.value = null
  }

  private disposeTexture() {
    this.texture?.dispose()
    this.texture = null
  }
}
