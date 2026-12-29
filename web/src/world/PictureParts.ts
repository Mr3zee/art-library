import { CanvasTexture, Vector2, type Texture, type WebGLRenderer } from 'three'

/** One frame sends at most so many bytes, half of the limit for all pictures of a frame. */
export const PART_BYTES = 2_000_000

/** A part of a canvas, in pixels from its upper left corner. */
export interface Region { left: number; top: number; width: number; height: number }

/** The number of rows in one part of a picture. */
export const rowsOfPart = (width: number, most = PART_BYTES): number => Math.max(1, Math.floor(most / (width * 4)))

/**
 * Sends large pictures to the graphics card before the reader sees them, one part in each frame. With two pixels for one, the pictures of the keeper's
 * side have 24 MB, and a frame that needs all of them is late.
 *
 * Invariant: the room draws no picture of `waiting`. The caller keeps the things with these pictures out of the view until `areThere`.
 */
export class PictureParts {
  private readonly renderer: WebGLRenderer
  /** The next row of each picture that is on its way. */
  private readonly next = new Map<Texture, number>()
  private readonly strip = new CanvasTexture(document.createElement('canvas'))

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
  }

  areThere(pictures: readonly Texture[]): boolean {
    return pictures.every((picture) => this.isThere(picture))
  }

  private isThere(picture: Texture): boolean {
    return this.versionOf(picture) === picture.version && !this.next.has(picture)
  }

  /** @returns `undefined` when the graphics card has no space for the picture, also after a new size */
  private versionOf(picture: Texture): number | undefined {
    return (this.renderer.properties.get(picture) as { __version?: number }).__version
  }

  /**
   * Sends one more part of the first picture that isn't complete.
   *
   * @param most the bytes of the part, for a frame that has other work too
   */
  sendNext(pictures: readonly Texture[], most = PART_BYTES) {
    // A new print replaced its picture on the way.
    for (const old of this.next.keys()) if (!pictures.includes(old)) this.next.delete(old)
    const picture = pictures.find((each) => !this.isThere(each))
    if (!picture) return
    const { width, height } = picture.image as HTMLCanvasElement
    const top = (this.versionOf(picture) === undefined ? undefined : this.next.get(picture)) ?? this.makeSpace(picture)
    const rows = Math.min(height - top, rowsOfPart(width, most))
    const isLast = top + rows >= height
    if (isLast) this.next.delete(picture)
    else this.next.set(picture, top + rows)
    this.copy(picture, { left: 0, top, width, height: rows }, isLast)
  }

  /** The things come into the view now, so the rest goes at once. */
  finish(pictures: readonly Texture[]) {
    while (!this.areThere(pictures)) this.sendNext(pictures)
  }

  /** The canvas of a picture changed in one place. A picture that isn't there yet, or that is on its way, goes with the change from its start. */
  change(picture: Texture, region: Region) {
    if (this.isThere(picture)) this.copy(picture, region, true)
    else if (this.next.has(picture)) this.next.set(picture, 0)
  }

  /** The pictures left the graphics card, so nothing is on its way any more. */
  startAgain() {
    this.next.clear()
  }

  /** The graphics card gets the size of the picture without its content. */
  private makeSpace(picture: Texture): number {
    picture.source.dataReady = false
    this.renderer.initTexture(picture)
    // After the graphics card lost everything, three.js sends the complete picture.
    picture.source.dataReady = true
    return 0
  }

  private copy(picture: Texture, { left, top, width, height }: Region, isLast: boolean) {
    const whole = picture.image as HTMLCanvasElement
    const canvas = this.strip.image
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')?.drawImage(whole, left, top, width, height, 0, 0, width, height)
    const { generateMipmaps } = picture
    // The small versions of the picture come from the complete one.
    picture.generateMipmaps = generateMipmaps && isLast
    // A canvas starts at its upper edge, and a picture of the graphics card at its lower one, if it isn't turned (`flipY`).
    this.renderer.copyTextureToTexture(this.strip, picture, null, new Vector2(left, picture.flipY ? whole.height - top - height : top))
    picture.generateMipmaps = generateMipmaps
  }

  dispose() {
    this.strip.dispose()
    this.next.clear()
  }
}
