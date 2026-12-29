import type { BookView } from 'art-library-client'
import { countDrawing } from '../picture/reach.ts'
import type { PicturePart } from '../films/posterPicture.ts'
import type { FrontFace } from './itemKind.ts'
import { loadImage } from './loadImage.ts'
import { textsOf } from './textFit.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import { INSET_PX, limitVersions, WHOLE_PX } from './smallVersions.ts'
import { Box2, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'

export interface CoverCell {
  /** The place in the texture: the left upper corner and the size, from 0 to 1. */
  rect: readonly [number, number, number, number]
  image: HTMLImageElement | null
}

interface Entry extends CoverCell {
  key: string
  /** The address of the picture. It is empty for a drawn title. */
  url: string
  /** The part of the picture that its reader chose, or `null` for the middle. */
  part: PicturePart | null
  /** The book of a drawn title, or `null` for the picture of an edition. */
  title: BookView | null
  /** The number of its cell, or `NO_CELL`. The large cells have their own numbers. */
  index: number
  isLarge: boolean
  usedAt: number
  /** A motion waits for this picture, so it loads also while something moves. */
  isAwaited: boolean
  state: 'waiting' | 'loading' | 'ready' | 'missing'
}

/** The picture is missing, and the title of its book has the cell. The entry stays, and the picture isn't requested again. */
const NO_CELL = -1
const SIDE = 2048
/** The picture of an item that shows its front to the reader has this many times the pixels on each side. */
const LARGE = 2
/** A view has space for about 12 of these items, and the boards beside the view need some too. */
const LARGE_ROWS = 2
const MAX_REQUESTS = 6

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
  /** The drawn titles without the letters that came later, in the order of `renewTitles`. */
  private readonly oldTitles = new Set<Entry>()
  private readonly face: FrontFace
  /** The number of the pictures beside each other in the texture. */
  private readonly columns: number
  /** The rows of the small pictures. The large ones are below them. */
  private readonly rows: number
  private readonly height: number
  private readonly free: { small: number[]; large: number[] }
  private readonly target: WebGLRenderTarget
  private readonly brushes: { small: Brush; large: Brush }
  private readonly renderer: WebGLRenderer
  private readonly place = new Vector2()
  /** The medium image of the book in the hand. */
  private inHand: { url: string; image: HTMLImageElement | null } | null = null
  private requests = 0
  private isWaiting = false
  private clock = 0
  private isDisposed = false
  /** The end of the keys of an item whose reader chose a part of the picture. Two items can show different parts of one picture. */
  private readonly partKeys = new WeakMap<BookView, string>()
  /** Called when an image arrives: a small one for the texture, or the medium one for the hand. */
  onReady: () => void = () => undefined

  constructor(renderer: WebGLRenderer, face: FrontFace) {
    if (face.width % WHOLE_PX > 0 || face.height % WHOLE_PX > 0) throw new Error(`The sides of a front picture must be multiples of ${String(WHOLE_PX)} pixels.`)
    this.renderer = renderer
    this.face = face
    this.columns = Math.floor(SIDE / face.width)
    this.rows = Math.floor(SIDE / face.height)
    this.height = (this.rows + LARGE_ROWS * LARGE) * face.height
    const numbers = (count: number) => Array.from({ length: count }, (_, index) => count - 1 - index)
    this.free = { small: numbers(this.columns * this.rows), large: numbers(Math.floor(this.columns / LARGE) * LARGE_ROWS) }
    this.brushes = { small: createBrush(face.width, face.height), large: createBrush(LARGE * face.width, LARGE * face.height) }
    this.target = new WebGLRenderTarget(SIDE, this.height, {
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    this.target.texture.anisotropy = 4
    // The copy takes this value from its goal, and not from the canvas.
    this.target.texture.premultiplyAlpha = true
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
   * @param isFront the reader sees the front of the book on its board, so it needs a sharper picture too
   */
  request(book: BookView, isAwaited = false, isFront = false) {
    const { small, large } = this.keysOf(book)
    const pictures = [[book.smallCoverUrl, small, false], ...(isFront ? [[book.mediumCoverUrl, large, true] as const] : [])] as const
    for (const [url, key, isLarge] of pictures) {
      if (!url || !key) continue
      if (!this.entries.has(key)) {
        const entry = this.create(key, url, null, isLarge, this.face.partOf?.(book) ?? null)
        if (entry) this.queue.add(entry)
      }
      const own = this.entries.get(key)
      if (own && isAwaited) own.isAwaited = true
      if (own && this.queue.has(own)) this.load()
    }
    for (const key of [small, titleKey(book), frontOf(titleKey(book)), large]) {
      const known = key ? this.entries.get(key) : undefined
      if (known) known.usedAt = this.clock
    }
  }

  /** The keys of the pictures of an item. */
  private keysOf(book: BookView): { small: string | null; large: string | null } {
    const { smallCoverUrl: small, mediumCoverUrl: medium } = book
    if (!small && !medium) return { small: null, large: null }
    let end = this.partKeys.get(book)
    if (end === undefined) {
      const part = this.face.partOf?.(book)
      end = part ? ` ${[part.left, part.top, part.width, part.height].map((share) => share.toFixed(4)).join(' ')}` : ''
      this.partKeys.set(book, end)
    }
    return { small: small ? small + end : null, large: medium ? frontOf(medium) + end : null }
  }

  /** The cell that is in the texture, or `null`. */
  cell(key: string): CoverCell | null {
    const entry = this.entries.get(key)
    return entry?.state === 'ready' ? entry : null
  }

  /** The best cover in the texture for a side of the book: the picture, the drawn title, or `null` for the plain cloth. */
  coverOf(book: BookView, isFront = false): string | null {
    const { small, large } = this.keysOf(book)
    if (isFront && large && this.cell(large)) return large
    return small && this.cell(small) ? small : this.titleOf(book, isFront)
  }

  /** The drawn title of the book in the texture, or `null`. */
  titleOf(book: BookView, isFront = false): string | null {
    const key = titleKey(book)
    if (isFront && this.cell(frontOf(key))) return frontOf(key)
    return this.cell(key) ? key : null
  }

  /** The picture is one of the edition, and not a drawn title. */
  isPicture(key: string | null): boolean {
    const entry = key === null ? undefined : this.entries.get(key)
    return entry?.state === 'ready' && entry.title === null
  }

  /** The picture has the pixels for the front of an item on its board. */
  isLarge(key: string | null): boolean {
    return key !== null && this.entries.get(key)?.isLarge === true
  }

  /** Draws the title on the cloth of a book that has no picture. */
  drawTitle(book: BookView, isFront = false) {
    const cover = this.coverOf(book, isFront)
    if (cover !== null && (!isFront || this.isPicture(cover) || this.isLarge(cover))) return
    const key = titleKey(book)
    const entry = this.create(isFront ? frontOf(key) : key, '', book, isFront)
    if (entry) this.paintEntry(entry, true)
  }

  /** Draws the small titles of some books in one group. The small versions of the texture are computed one time, after the last title. */
  drawTitles(books: readonly BookView[]) {
    const missing = books.flatMap((book) => (this.cell(titleKey(book)) ? [] : (this.create(titleKey(book), '', book) ?? [])))
    missing.forEach((entry, index) => {
      this.paintEntry(entry, index === missing.length - 1)
    })
  }

  /** The image of the picture didn't arrive yet. */
  isLoading(book: BookView, isFront = false): boolean {
    return this.picturesOf(book, isFront).some((entry) => !entry.image && (entry.state === 'waiting' || entry.state === 'loading'))
  }

  private picturesOf(book: BookView, isFront: boolean): Entry[] {
    const { small, large } = this.keysOf(book)
    return [small, isFront ? large : null].flatMap((key) => (key ? (this.entries.get(key) ?? []) : []))
  }

  /** Draws the picture of this book now, when its image arrived and it isn't in the texture yet. */
  paintNow(book: BookView, isFront = false) {
    for (const entry of this.picturesOf(book, isFront)) {
      const at = this.painted.indexOf(entry)
      if (at < 0) continue
      this.painted.splice(at, 1)
      this.paintEntry(entry, true)
    }
  }

  private create(key: string, url: string, title: BookView | null, isLarge = false, part: PicturePart | null = null): Entry | null {
    const index = this.cellOfMissing(title, isLarge) ?? this.free[isLarge ? 'large' : 'small'].pop() ?? this.removeOldest(isLarge)
    if (index === null) return null
    const { x, y, width, height } = this.placeOf({ index, isLarge })
    const entry: Entry = {
      key,
      url,
      part,
      title,
      index,
      isLarge,
      usedAt: this.clock,
      isAwaited: false,
      state: 'waiting',
      image: null,
      rect: [(x + INSET_PX) / SIDE, (y + INSET_PX) / this.height, (width - 2 * INSET_PX) / SIDE, (height - 2 * INSET_PX) / this.height],
    }
    this.entries.set(key, entry)
    return entry
  }

  /** The title takes the cell of the missing picture of its book. So the order in which the answers arrive changes no place in the texture. */
  private cellOfMissing(title: BookView | null, isLarge: boolean): number | null {
    const key = title && this.keysOf(title)[isLarge ? 'large' : 'small']
    const missing = key ? this.entries.get(key) : undefined
    if (missing?.state !== 'missing' || missing.index === NO_CELL) return null
    const { index } = missing
    missing.index = NO_CELL
    return index
  }

  /** The place of a cell in the texture, in pixels. */
  private placeOf({ index, isLarge }: Pick<Entry, 'index' | 'isLarge'>) {
    const { columns, rows, face } = this
    const times = isLarge ? LARGE : 1
    const inRow = Math.floor(columns / times)
    const [width, height] = [times * face.width, times * face.height]
    return { x: (index % inRow) * width, y: (isLarge ? rows * face.height : 0) + Math.floor(index / inRow) * height, width, height }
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
    return this.picturesOf(book, true).findLast(({ image }) => image)?.image ?? null
  }

  /**
   * Drops the pictures of a friend's books after the visit, and all drawn titles. A drawn title of an own book comes back when the reader sees it.
   */
  drop(urls: Iterable<string>) {
    const old = new Set(urls)
    const dropped = [...this.entries.values()].filter(({ url, title }) => title !== null || old.has(url))
    const painted: Entry[] = []
    dropped.forEach((entry) => {
      this.entries.delete(entry.key)
      this.queue.delete(entry)
      const wasPainted = entry.state === 'ready'
      entry.image = null
      entry.title = null
      if (wasPainted) painted.push({ ...entry })
      this.freeCell(entry)
    })
    this.clear(painted)
    this.inHand = null
  }

  private freeCell(entry: Entry) {
    if (entry.index !== NO_CELL) this.free[entry.isLarge ? 'large' : 'small'].push(entry.index)
    entry.index = NO_CELL
  }

  /** The graphics card empties the cells, so no empty picture goes to it for each of them. */
  private clear(entries: readonly Entry[]) {
    const last = entries.at(-1)
    if (!last) return
    const { renderer, target } = this
    const before = renderer.getRenderTarget()
    target.scissorTest = true
    for (const entry of entries) {
      const { x, y, width, height } = this.placeOf(entry)
      target.scissor.set(x, y, width, height)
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

  private removeOldest(isLarge: boolean): number | null {
    let oldest: Entry | null = null
    for (const entry of this.entries.values()) {
      if (entry.isLarge === isLarge && entry.index !== NO_CELL && entry.usedAt < this.clock && (!oldest || entry.usedAt < oldest.usedAt)) oldest = entry
    }
    if (!oldest) return null
    const { index } = oldest
    if (oldest.state === 'missing') oldest.index = NO_CELL
    else this.entries.delete(oldest.key)
    this.queue.delete(oldest)
    return index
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
        if (image && this.entries.get(entry.key) === entry) {
          entry.image = image
          this.painted.push(entry)
          this.onReady()
        } else if (this.entries.get(entry.key) === entry) {
          // The title of the book gets the cell, see `cellOfMissing`.
          entry.state = 'missing'
        }
        this.load()
      })
    }
  }

  /** The drawn titles with these letters get them in `renewTitles`, the ones near the view first. */
  lettersChanged(hasNew: HasNewLetter) {
    const titles = [...this.entries.values()].filter(({ title, state }) => title !== null && state === 'ready' && hasNew(...textsOf(title)))
    for (const entry of titles.sort((one, other) => other.usedAt - one.usedAt)) this.oldTitles.add(entry)
  }

  get hasOldTitles(): boolean {
    return this.oldTitles.size > 0
  }

  /** Draws some titles again with the letters that are there now. */
  renewTitles(limit = 4) {
    const next = [...this.oldTitles].slice(0, limit)
    for (const entry of next) this.oldTitles.delete(entry)
    const left = next.filter((entry) => this.entries.get(entry.key) === entry)
    left.forEach((entry, index) => {
      this.paintEntry(entry, index === left.length - 1)
    })
  }

  /** Draws the covers that arrived. Returns `true` when there is a new one. */
  paint(limit = 4): boolean {
    if (this.painted.length === 0) return false
    const next = this.painted.splice(0, limit).filter((entry) => this.entries.get(entry.key) === entry)
    // The small versions of the texture are computed one time for the group.
    next.forEach((entry, index) => {
      this.paintEntry(entry, index === next.length - 1)
    })
    return true
  }

  private paintEntry(entry: Entry, hasMipmaps: boolean) {
    const { context, source, region } = this.brushes[entry.isLarge ? 'large' : 'small']
    if (!context) return
    const { x, y, width, height } = this.placeOf(entry)
    context.clearRect(0, 0, width, height)
    if (entry.image && entry.part) drawPart(context, entry.image, entry.part, width, height)
    else if (entry.image) drawCover(context, entry.image, width, height)
    else if (entry.title) this.face.drawTitle(context, entry.title, width, height)
    this.place.set(x, y)
    this.target.texture.generateMipmaps = hasMipmaps
    this.renderer.copyTextureToTexture(source, this.target.texture, region, this.place)
    this.target.texture.generateMipmaps = true
    // Its item shows the old picture already.
    if (entry.state === 'ready') countDrawing(this.target.texture)
    entry.state = 'ready'
  }

  get hasWork(): boolean {
    return this.painted.length > 0
  }

  dispose() {
    this.isDisposed = true
    this.target.dispose()
    for (const { source } of Object.values(this.brushes)) source.dispose()
  }
}

/** The canvas that draws a picture for a cell of one size. */
interface Brush {
  context: CanvasRenderingContext2D | null
  source: CanvasTexture
  region: Box2
}

function createBrush(width: number, height: number): Brush {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const source = new CanvasTexture(canvas)
  // A drawn title lets the cloth through.
  source.premultiplyAlpha = true
  return { context: canvas.getContext('2d', { willReadFrequently: true }), source, region: new Box2(new Vector2(0, 0), new Vector2(width, height)) }
}

const titleKey = (book: BookView) => `title ${book.itemId}`
/** The key of the large picture. */
const frontOf = (key: string) => `front ${key}`

/** The part of the image fills the area. */
function drawPart(context: CanvasRenderingContext2D, image: HTMLImageElement, { left, top, width: wide, height: high }: PicturePart, width: number, height: number) {
  const [w, h] = [width / wide, height / high]
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, -left * w, -top * h, w, h)
}

/** The image fills the area. Its longer side loses a little at both ends. */
export function drawCover(context: CanvasRenderingContext2D, image: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
}
