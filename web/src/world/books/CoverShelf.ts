import type { BookView } from 'art-library-client'
import { Box2, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'

export interface CoverCell {
  /** The place in the texture: the left upper corner and the size, from 0 to 1. */
  rect: readonly [number, number, number, number]
  image: HTMLImageElement | null
}

interface Entry extends CoverCell {
  url: string
  index: number
  usedAt: number
  state: 'waiting' | 'loading' | 'ready' | 'missing'
}

const SIDE = 2048
const CELL = { width: 112, height: 168 }
const COLUMNS = Math.floor(SIDE / CELL.width)
const CELLS = COLUMNS * Math.floor(SIDE / CELL.height)
const MAX_REQUESTS = 6
/** Open Library sends an image of one pixel for a missing cover. */
const MIN_IMAGE_PX = 20

/**
 * The covers of the books near the view. The small images are in one texture for the sides of the books on the boards, and
 * they stay in the memory for the book that the reader pulls out. So a cover is there from the first frame, and the
 * medium image replaces it. The covers that nobody saw for the longest time make space for new ones.
 */
export class CoverShelf {
  private readonly entries = new Map<string, Entry>()
  private readonly queue = new Set<Entry>()
  private readonly painted: Entry[] = []
  private readonly free = Array.from({ length: CELLS }, (_, index) => CELLS - 1 - index)
  private readonly target: WebGLRenderTarget
  private readonly canvas = document.createElement('canvas')
  private readonly source = new CanvasTexture(this.canvas)
  private readonly context: CanvasRenderingContext2D | null
  private readonly renderer: WebGLRenderer
  private readonly region = new Box2(new Vector2(0, 0), new Vector2(CELL.width, CELL.height))
  private readonly place = new Vector2()
  /** The medium image of the book in the hand. */
  private inHand: { url: string; image: HTMLImageElement | null } | null = null
  private requests = 0
  private clock = 0
  private isDisposed = false
  /** Called when an image arrives: a small one for the texture, or the medium one for the hand. */
  onReady: () => void = () => undefined

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
    this.canvas.width = CELL.width
    this.canvas.height = CELL.height
    this.context = this.canvas.getContext('2d', { willReadFrequently: true })
    this.target = new WebGLRenderTarget(SIDE, SIDE, {
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    this.target.texture.anisotropy = 4
    renderer.initRenderTarget(this.target)
  }

  get texture(): Texture {
    return this.target.texture
  }

  nextSet() {
    this.clock++
  }

  /** The cover of a book near the view. The first call starts to load it. */
  request(book: BookView): Entry | null {
    const url = book.smallCoverUrl
    if (!url) return null
    const known = this.entries.get(url)
    if (known) {
      known.usedAt = this.clock
      return known
    }
    const index = this.free.pop() ?? this.removeOldest()
    if (index === null) return null
    const entry: Entry = {
      url,
      index,
      usedAt: this.clock,
      state: 'waiting',
      image: null,
      rect: [
        ((index % COLUMNS) * CELL.width + 0.5) / SIDE,
        (Math.floor(index / COLUMNS) * CELL.height + 0.5) / SIDE,
        (CELL.width - 1) / SIDE,
        (CELL.height - 1) / SIDE,
      ],
    }
    this.entries.set(url, entry)
    this.queue.add(entry)
    this.load()
    return entry
  }

  isReady(book: BookView): boolean {
    return !!book.smallCoverUrl && this.entries.get(book.smallCoverUrl)?.state === 'ready'
  }

  /** Starts to load the medium image of the book in the hand. `null` is the empty hand. */
  hold(book: BookView | null) {
    const url = book?.mediumCoverUrl
    if (this.inHand?.url === url) return
    this.inHand = null
    if (!url || url === book.smallCoverUrl) return
    const inHand: { url: string; image: HTMLImageElement | null } = { url, image: null }
    this.inHand = inHand
    loadImage(url, (image) => {
      if (!image || this.isDisposed || this.inHand !== inHand) return
      inHand.image = image
      this.onReady()
    })
  }

  /** The best image that is there now, or `null`. */
  imageOf(book: BookView): HTMLImageElement | null {
    if (this.inHand?.image && this.inHand.url === book.mediumCoverUrl) return this.inHand.image
    return (book.smallCoverUrl && this.entries.get(book.smallCoverUrl)?.image) || null
  }

  private removeOldest(): number | null {
    let oldest: Entry | null = null
    for (const entry of this.entries.values()) {
      if (entry.usedAt < this.clock && (!oldest || entry.usedAt < oldest.usedAt)) oldest = entry
    }
    if (!oldest) return null
    this.entries.delete(oldest.url)
    this.queue.delete(oldest)
    return oldest.index
  }

  private load() {
    for (const entry of this.queue) {
      if (this.requests >= MAX_REQUESTS) return
      this.queue.delete(entry)
      this.requests++
      entry.state = 'loading'
      loadImage(entry.url, (image) => {
        this.requests--
        if (this.isDisposed) return
        if (image && this.entries.get(entry.url) === entry) {
          entry.image = image
          this.painted.push(entry)
          this.onReady()
        } else entry.state = 'missing'
        this.load()
      })
    }
  }

  /** Draws the covers that arrived. Returns `true` when there is a new one. */
  paint(limit = 4): boolean {
    const { context } = this
    if (!context || this.painted.length === 0) return false
    const next = this.painted.splice(0, limit)
    next.forEach((entry, index) => {
      if (!entry.image || this.entries.get(entry.url) !== entry) return
      drawCover(context, entry.image, CELL.width, CELL.height)
      this.place.set((entry.index % COLUMNS) * CELL.width, Math.floor(entry.index / COLUMNS) * CELL.height)
      // The small versions of the texture are computed one time for the group.
      this.target.texture.generateMipmaps = index === next.length - 1
      this.renderer.copyTextureToTexture(this.source, this.target.texture, this.region, this.place)
      entry.state = 'ready'
    })
    this.target.texture.generateMipmaps = true
    return true
  }

  get hasWork(): boolean {
    return this.painted.length > 0
  }

  dispose() {
    this.isDisposed = true
    this.target.dispose()
    this.source.dispose()
  }
}

/** Calls `onEnd` with the image, or with `null` when there is no cover. */
function loadImage(url: string, onEnd: (image: HTMLImageElement | null) => void) {
  const image = new Image()
  // Without the permission of the server, the image can't be a texture. The book then keeps its cloth cover.
  image.crossOrigin = 'anonymous'
  image.onload = () => {
    onEnd(image.naturalWidth > MIN_IMAGE_PX ? image : null)
  }
  image.onerror = () => {
    onEnd(null)
  }
  image.src = url
}

/** The image fills the area. Its longer side loses a little at both ends. */
export function drawCover(context: CanvasRenderingContext2D, image: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
}
