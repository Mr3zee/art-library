import type { BookView } from 'art-library-client'
import { Box2, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'
import { clearSpine, paintSpine } from './paintSpine.ts'

export interface Cell {
  /** The place in the texture: the left upper corner and the size, from 0 to 1. */
  rect: [number, number, number, number]
  isPainted: boolean
}

interface Slot extends Cell {
  book: BookView
  x: number
  width: number
  strip: number
  usedAt: number
}

/** The space around a text, so the small versions of the texture don't mix two spines. */
const GUTTER = 6
const MAX_SIDE = 4096
/** One text needs about 0.3 ms, so a scroll stays smooth. */
const TEXTS_PER_FRAME = 10

/**
 * The texts of the spines near the view in one texture. The number of pixels depends only on the pixel density of the
 * screen, so a new size of the window draws nothing again. The small versions of the texture keep a distant text smooth. A book that isn't near the view keeps its text until another one needs the space.
 */
export class SpineAtlas {
  private readonly renderer: WebGLRenderer
  private readonly slots = new Map<BookView, Slot>()
  private readonly queue = new Set<Slot>()
  private strips: Slot[][] = []
  private target: WebGLRenderTarget | null = null
  private readonly canvas = document.createElement('canvas')
  private readonly source = new CanvasTexture(this.canvas)
  private readonly context = this.canvas.getContext('2d', { willReadFrequently: true })
  private readonly region = new Box2()
  private readonly place = new Vector2()
  private density = 0
  private stripHeight = 0
  private clock = 0
  /** The number of texts that this atlas drew. */
  painted = 0

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
  }

  get texture(): Texture | null {
    return this.target?.texture ?? null
  }

  get size(): { width: number; height: number } {
    return { width: this.target?.width ?? 0, height: this.target?.height ?? 0 }
  }

  /**
   * Prepares a texture for the visible books. A new density or a larger number of books starts a new one, and all texts
   * are drawn again. Returns `true` in this case.
   *
   * @param density device pixels for one millimeter
   * @param totalMm the sum of the thickness of all books near the view
   */
  prepare(density: number, tallestMm: number, totalMm: number): boolean {
    const limit = Math.min(MAX_SIDE, this.renderer.capabilities.maxTextureSize)
    const stripsFor = (value: number) => Math.ceil(((totalMm * 1.35 + 160) * value) / limit)
    let fit = density
    while (stripsFor(fit) * (Math.ceil(tallestMm * fit) + GUTTER) > limit) fit *= 0.92
    const stripHeight = Math.ceil(tallestMm * fit) + GUTTER
    const needed = Math.min(limit, stripsFor(fit) * stripHeight)
    const height = needed <= limit / 4 ? limit / 4 : needed <= limit / 2 ? limit / 2 : limit
    if (this.target && this.density === fit && this.stripHeight === stripHeight && this.target.height >= height) return false
    this.target?.dispose()
    this.density = fit
    this.stripHeight = stripHeight
    this.target = new WebGLRenderTarget(limit, height, {
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    this.target.texture.anisotropy = 4
    // The filter mixes a letter with its transparent surroundings, so the colors must have the opacity in them.
    this.target.texture.premultiplyAlpha = true
    const before = this.renderer.getRenderTarget()
    this.renderer.initRenderTarget(this.target)
    this.renderer.setRenderTarget(this.target)
    this.renderer.clear()
    this.renderer.setRenderTarget(before)
    this.strips = Array.from({ length: Math.floor(height / stripHeight) }, () => [])
    this.canvas.width = Math.ceil(82 * fit) + GUTTER
    this.canvas.height = stripHeight
    this.slots.clear()
    this.queue.clear()
    return true
  }

  /** Marks the start of a new set of visible books. */
  nextSet() {
    this.clock++
  }

  /** The place for the text of a book. `null` when the texture is full. */
  request(book: BookView): Cell | null {
    const known = this.slots.get(book)
    if (known) {
      known.usedAt = this.clock
      return known
    }
    if (!this.target) return null
    const width = Math.ceil(book.thicknessMm * this.density) + GUTTER
    for (;;) {
      const slot = this.insert(book, width)
      if (slot) return slot
      if (!this.removeOldest()) return null
    }
  }

  private insert(book: BookView, width: number): Slot | null {
    const { target } = this
    if (!target) return null
    for (const [strip, slots] of this.strips.entries()) {
      let x = 0
      let index = 0
      for (; index < slots.length; index++) {
        const next = slots[index]
        if (!next || next.x - x >= width) break
        x = next.x + next.width
      }
      if (x + width > target.width) continue
      const slot: Slot = {
        book,
        x,
        width,
        strip,
        usedAt: this.clock,
        isPainted: false,
        rect: [
          (x + GUTTER / 2) / target.width,
          (strip * this.stripHeight + GUTTER / 2) / target.height,
          (book.thicknessMm * this.density) / target.width,
          (book.heightMm * this.density) / target.height,
        ],
      }
      slots.splice(index, 0, slot)
      this.slots.set(book, slot)
      this.queue.add(slot)
      return slot
    }
    return null
  }

  /** Makes space. The books of the current set stay. */
  private removeOldest(): boolean {
    let oldest = this.clock
    for (const slot of this.slots.values()) oldest = Math.min(oldest, slot.usedAt)
    if (oldest === this.clock) return false
    for (const slot of [...this.slots.values()]) {
      if (slot.usedAt > oldest) continue
      this.slots.delete(slot.book)
      this.queue.delete(slot)
      const strip = this.strips[slot.strip]
      strip?.splice(strip.indexOf(slot), 1)
    }
    return true
  }

  /** The fonts changed, so all texts are out of date. */
  repaint() {
    for (const slot of this.slots.values()) this.queue.add(slot)
  }

  get hasWork(): boolean {
    return this.queue.size > 0
  }

  /** Draws the next texts. Returns `true` when at least one text is new. */
  paint(limit = TEXTS_PER_FRAME): boolean {
    const { target, context } = this
    if (!target || !context || this.queue.size === 0) return false
    let count = 0
    const last = Math.min(limit, this.queue.size) - 1
    // The visible books come first.
    for (const slot of this.queue) {
      if (count === limit) break
      this.queue.delete(slot)
      clearSpine(context)
      context.save()
      context.translate(GUTTER / 2, GUTTER / 2)
      context.scale(this.density, this.density)
      paintSpine(context, slot.book)
      context.restore()
      this.region.min.set(0, 0)
      this.region.max.set(slot.width, this.stripHeight)
      this.place.set(slot.x, slot.strip * this.stripHeight)
      // The small versions of the texture are computed one time for all texts of a frame.
      target.texture.generateMipmaps = count === last
      this.renderer.copyTextureToTexture(this.source, target.texture, this.region, this.place)
      slot.isPainted = true
      this.painted++
      count++
    }
    target.texture.generateMipmaps = true
    return count > 0
  }

  dispose() {
    this.target?.dispose()
    this.source.dispose()
  }
}
