import { CanvasTexture, LinearFilter, type IUniform, type Texture } from 'three'
import type { Rect } from '../papers/rect.ts'
import { paintInk } from './inkPainter.ts'

/** The text of a page as a picture for the 3D scene. It keeps its canvas and its texture while the page has the same size. */
export class InkPicture {
  private readonly uniform: IUniform<Texture | null>
  private canvas: HTMLCanvasElement | null = null
  private texture: CanvasTexture | null = null
  /** The place of the picture on the window, and the size of the window. */
  place: { rect: Rect; width: number; height: number } | null = null

  constructor(uniform: IUniform<Texture | null>) {
    this.uniform = uniform
  }

  /** @param scale pixels of the picture for one CSS pixel */
  paint(root: HTMLElement, scale: number) {
    this.canvas ??= document.createElement('canvas')
    const { width, height } = this.canvas
    this.place = { rect: paintInk(root, this.canvas, scale), width: window.innerWidth, height: window.innerHeight }
    // The texture of the graphics card can't change its size.
    if (this.canvas.width !== width || this.canvas.height !== height) this.disposeTexture()
    if (!this.texture) {
      this.texture = new CanvasTexture(this.canvas)
      this.texture.premultiplyAlpha = true
      this.texture.generateMipmaps = false
      this.texture.minFilter = LinearFilter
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
