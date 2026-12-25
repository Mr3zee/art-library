import type { BookView } from 'art-library-client'
import { countDrawing } from '../picture/reach.ts'
import type { FrontFace } from './itemKind.ts'
import { INSET_PX, limitVersions, WHOLE_PX } from './smallVersions.ts'
import { Box2, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'

export interface CoverCell {
  /** The place in the texture: the left upper corner and the size, from 0 to 1. */
  rect: readonly [number, number, number, number]
  image: HTMLImageElement | null
}

interface Entry extends CoverCell {
  url: string
  /** The book of a drawn title, or `null` for the picture of an edition. */
  title: BookView | null
  /** The number of its cell. */
  index: number
  usedAt: number
  /** A motion waits for this picture, so it loads also while something moves. */
  isAwaited: boolean
  state: 'waiting' | 'loading' | 'ready' | 'missing'
}

const SIDE = 2048
const MAX_REQUESTS = 6
/** Open Library sends an image of one pixel for a missing cover. */
const MIN_IMAGE_PX = 20

/**
 * The covers of the books near the view. The small images are in one texture for the sides of the books on the boards, and
 * they stay in the memory for the book that the reader pulls out. So a cover is there from the first frame, and the
 * medium image replaces it. The covers that nobody saw for the longest time make space for new ones. The book field
 * chooses what a book shows: a late picture changes no book that the reader saw.
 */
export class CoverShelf {
  private readonly entries = new Map<string, Entry>()
  private readonly queue = new Set<Entry>()
  private readonly painted: Entry[] = []
  private readonly face: FrontFace
  /** The number of the pictures beside each other in the texture. */
  private readonly columns: number
  private readonly free: number[]
  private readonly target: WebGLRenderTarget
  private readonly canvas = document.createElement('canvas')
  private readonly source = new CanvasTexture(this.canvas)
  private readonly context: CanvasRenderingContext2D | null
  private readonly renderer: WebGLRenderer
  private readonly region: Box2
  private readonly place = new Vector2()
  /** The medium image of the book in the hand. */
  private inHand: { url: string; image: HTMLImageElement | null } | null = null
  private requests = 0
  private isWaiting = false
  private clock = 0
  private isDisposed = false
  /** Called when an image arrives: a small one for the texture, or the medium one for the hand. */
  onReady: () => void = () => undefined

  constructor(renderer: WebGLRenderer, face: FrontFace) {
    if (face.width % WHOLE_PX > 0 || face.height % WHOLE_PX > 0) throw new Error(`The sides of a front picture must be multiples of ${String(WHOLE_PX)} pixels.`)
    this.renderer = renderer
    this.face = face
    this.columns = Math.floor(SIDE / face.width)
    const count = this.columns * Math.floor(SIDE / face.height)
    this.free = Array.from({ length: count }, (_, index) => count - 1 - index)
    this.region = new Box2(new Vector2(0, 0), new Vector2(face.width, face.height))
    this.canvas.width = this.face.width
    this.canvas.height = this.face.height
    this.context = this.canvas.getContext('2d', { willReadFrequently: true })
    // A drawn title lets the cloth through.
    this.source.premultiplyAlpha = true
    this.target = new WebGLRenderTarget(SIDE, SIDE, {
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    this.target.texture.anisotropy = 4
    renderer.initRenderTarget(this.target)
    limitVersions(renderer, this.target.texture)
  }

  get texture(): Texture {
    return this.target.texture
  }

  nextSet() {
    this.clock++
  }

  /**
   * A book is near the view. The first call starts to load its cover.
   *
   * @param isAwaited a motion waits for the picture, for example a new book in the drawer
   */
  request(book: BookView, isAwaited = false) {
    const url = book.smallCoverUrl
    if (url && !this.entries.has(url)) {
      const entry = this.create(url, null)
      if (entry) this.queue.add(entry)
    }
    const own = url ? this.entries.get(url) : undefined
    if (own && isAwaited) own.isAwaited = true
    if (own && this.queue.has(own)) this.load()
    for (const key of [url, titleKey(book)]) {
      const known = key ? this.entries.get(key) : undefined
      if (known) known.usedAt = this.clock
    }
  }

  /** The cell that is in the texture, or `null`. */
  cell(key: string): CoverCell | null {
    const entry = this.entries.get(key)
    return entry?.state === 'ready' ? entry : null
  }

  /** The best cover in the texture for a side of the book: the picture, the drawn title, or `null` for the plain cloth. */
  coverOf(book: BookView): string | null {
    const url = book.smallCoverUrl
    return url && this.cell(url) ? url : this.titleOf(book)
  }

  /** The drawn title of the book in the texture, or `null`. */
  titleOf(book: BookView): string | null {
    const key = titleKey(book)
    return this.cell(key) ? key : null
  }

  /**
   * Draws the title on the cloth of a book whose cover the reader sees now, and which has no picture. The other books keep
   * a plain cover, because the reader sees only their spines.
   */
  drawTitle(book: BookView) {
    if (this.coverOf(book) !== null) return
    const entry = this.create(titleKey(book), book)
    if (entry) this.paintEntry(entry, true)
  }

  /** The image of the picture didn't arrive yet. */
  isLoading(book: BookView): boolean {
    const entry = book.smallCoverUrl ? this.entries.get(book.smallCoverUrl) : undefined
    return !!entry && !entry.image && (entry.state === 'waiting' || entry.state === 'loading')
  }

  /** Draws the picture of this book now, when its image arrived and it isn't in the texture yet. */
  paintNow(book: BookView) {
    const entry = book.smallCoverUrl ? this.entries.get(book.smallCoverUrl) : undefined
    const at = entry ? this.painted.indexOf(entry) : -1
    if (!entry || at < 0) return
    this.painted.splice(at, 1)
    this.paintEntry(entry, true)
  }

  private create(url: string, title: BookView | null): Entry | null {
    const index = this.free.pop() ?? this.removeOldest()
    if (index === null) return null
    const entry: Entry = {
      url,
      title,
      index,
      usedAt: this.clock,
      isAwaited: false,
      state: 'waiting',
      image: null,
      rect: [
        ((index % this.columns) * this.face.width + INSET_PX) / SIDE,
        (Math.floor(index / this.columns) * this.face.height + INSET_PX) / SIDE,
        (this.face.width - 2 * INSET_PX) / SIDE,
        (this.face.height - 2 * INSET_PX) / SIDE,
      ],
    }
    this.entries.set(url, entry)
    return entry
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

  /**
   * Drops the pictures of a friend's books after the visit, and all drawn titles. A drawn title of an own book comes back when the reader sees it.
   */
  drop(urls: Iterable<string>) {
    const titles = [...this.entries.values()].filter(({ title }) => title !== null).map(({ url }) => url)
    const dropped = [...new Set([...urls, ...titles])].flatMap((url) => this.entries.get(url) ?? [])
    const painted: Entry[] = []
    dropped.forEach((entry) => {
      this.entries.delete(entry.url)
      this.queue.delete(entry)
      const wasPainted = entry.state === 'ready'
      entry.image = null
      entry.title = null
      if (wasPainted) painted.push(entry)
      this.free.push(entry.index)
    })
    this.clear(painted)
    this.inHand = null
  }

  /** The graphics card empties the cells, so no empty picture goes to it for each of them. */
  private clear(entries: readonly Entry[]) {
    const last = entries.at(-1)
    if (!last) return
    const { renderer, target } = this
    const before = renderer.getRenderTarget()
    target.scissorTest = true
    for (const { index } of entries) {
      target.scissor.set((index % this.columns) * this.face.width, Math.floor(index / this.columns) * this.face.height, this.face.width, this.face.height)
      renderer.setRenderTarget(target)
      renderer.clear()
    }
    target.scissorTest = false
    renderer.setRenderTarget(before)
    countDrawing(target.texture)
    // One copy computes the small versions of the texture again.
    this.paintEntry(last, true)
  }

  /** For the tests: the addresses of the pictures in the memory. */
  get urls(): string[] {
    return [...this.entries.keys()]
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

  /**
   * While something moves, no new image starts to load. Each arrival takes time from the frames, a scroll passes many books that nobody pulls out,
   * and the room draws an image only at rest. A picture that the motion waits for still loads.
   */
  wait(isWaiting: boolean) {
    if (this.isWaiting === isWaiting) return
    this.isWaiting = isWaiting
    this.load()
  }

  private load() {
    for (const entry of this.queue) {
      if (this.isWaiting && !entry.isAwaited) continue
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
    if (this.painted.length === 0) return false
    const next = this.painted.splice(0, limit).filter((entry) => this.entries.get(entry.url) === entry)
    // The small versions of the texture are computed one time for the group.
    next.forEach((entry, index) => {
      this.paintEntry(entry, index === next.length - 1)
    })
    return true
  }

  private paintEntry(entry: Entry, hasMipmaps: boolean) {
    const { context } = this
    if (!context) return
    context.clearRect(0, 0, this.face.width, this.face.height)
    if (entry.image) drawCover(context, entry.image, this.face.width, this.face.height)
    else if (entry.title) this.face.drawTitle(context, entry.title, this.face.width, this.face.height)
    this.place.set((entry.index % this.columns) * this.face.width, Math.floor(entry.index / this.columns) * this.face.height)
    this.target.texture.generateMipmaps = hasMipmaps
    this.renderer.copyTextureToTexture(this.source, this.target.texture, this.region, this.place)
    this.target.texture.generateMipmaps = true
    entry.state = 'ready'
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

const titleKey = (book: BookView) => `title ${book.itemId}`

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
