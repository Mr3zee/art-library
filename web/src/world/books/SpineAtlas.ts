import type { BookView } from 'art-library-client'
import { Box2, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'
import { countDrawing } from '../picture/reach.ts'
import type { EdgeFace } from './itemKind.ts'
import { limitVersions, MIXED_PX } from './smallVersions.ts'

export interface Cell {
  /** The place in the texture: the left upper corner and the size, from 0 to 1. */
  rect: [number, number, number, number]
  /** The text is in the texture and in its small versions, so it can be on a book. */
  isPainted: boolean
}

interface Slot extends Cell {
  /** A book with this print. A change of the library makes a new object for a book, and two copies of a book can have the same print. */
  book: BookView
  x: number
  width: number
  strip: number
  usedAt: number
  /** The book is visible, so its text comes before the other ones. */
  isUrgent: boolean
  /** The part from the left that is in the texture. A print that is wider than the picture goes there in more than one part. */
  sent: number
}

/**
 * Everything that the print of an item shows, for each kind of items. The place, the position, and the notes of an item aren't in it: a move or a
 * turn keeps the print. `spines.spec.ts` checks that no kind reads more.
 */
export const PRINTED = [
  'title', 'authors', 'isPlaceholder', 'thicknessMm', 'heightMm', 'spineColor', 'textColor', 'binding', 'ornament', 'typeface', 'authorFirst', 'variation',
  'year', 'runtimeMinutes', 'ribbon', 'shelfRating', 'case',
] as const satisfies readonly (keyof BookView)[]

const keyOf = (book: BookView) => JSON.stringify(PRINTED.map((name) => {
  if (name === 'ribbon') return book.ribbon && [book.ribbon.status, book.ribbon.name, book.ribbon.color]
  if (name === 'shelfRating') return book.shelfRating?.quarters
  if (name === 'case') return book.case && [book.case.count, book.case.seasons, book.case.firstSeason, book.case.lastSeason, book.case.cans.map(({ state }) => state)]
  return book[name]
}))

/** The space around a text, so the small versions of the texture don't mix two spines. */
const GUTTER = MIXED_PX
const MAX_SIDE = 4096
/** The space of a new texture, in parts of the space of the books. The gaps between the texts need some of it. */
const SPARE = 1.35
/** With less space than this, the texts need a new texture. */
const LEAST_SPARE = 1.25
/** The time for the texts in a frame of a motion. It doesn't grow with a late frame, because then the texts would make the next frame late too. */
const PAINT_MS = 5
/**
 * Without a graphics card, a frame has this time or more. There, the texts take a part of the frame. Otherwise they would come minutes later.
 */
const CRAWL_SECONDS = 0.1
const PAINT_SHARE = 0.3
/**
 * Some texts are side by side in a picture, and they go to the graphics card together. The picture has at least this width, and space for the
 * thickest item. A wide one costs the same time for few texts as for many: 4 ms with 1024 pixels on a slow computer, and 0.5 ms with 256.
 */
const DESK_PX = 256
/** A frame of a motion sends at most this width of texts, also on a fast computer. */
const FRAME_PX = 1024

/**
 * The texts of the spines near the view in one texture. The number of pixels depends only on the pixel density of the
 * screen, so a new size of the window draws nothing again. The small versions of the texture keep a distant text smooth. A book that isn't near the view keeps its text until another one needs the space.
 */
export class SpineAtlas {
  private readonly renderer: WebGLRenderer
  private readonly face: EdgeFace
  /** The slots by their prints, see `PRINTED`. */
  private readonly slots = new Map<string, Slot>()
  private readonly keys = new WeakMap<BookView, string>()
  /** The last print that each item showed, by the ID of the item. An item with a new print keeps the old one until the new one is in the texture. */
  private readonly shown = new Map<string, Slot>()
  private readonly queue = new Set<Slot>()
  private strips: Slot[][] = []
  private target: WebGLRenderTarget | null = null
  private readonly canvas = document.createElement('canvas')
  private readonly source = new CanvasTexture(this.canvas)
  /** The picture of the canvas on the graphics card. */
  private desk: WebGLRenderTarget | null = null
  /** The texts that are in the texture, but not in its small versions. */
  private readonly fresh = new Set<Slot>()
  private readonly context = this.canvas.getContext('2d', { willReadFrequently: true })
  private readonly region = new Box2()
  private readonly place = new Vector2()
  private density = 0
  /** The density that the screen asks for. A full texture has fewer pixels. */
  private wantedDensity = 0
  private stripHeight = 0
  /** The texture has no text of this library, so it can change its size. */
  private isBlank = false
  /** The usual time for one text, in milliseconds. */
  private textMs = 1
  private clock = 0
  /** The number of texts that this atlas drew. */
  painted = 0

  constructor(renderer: WebGLRenderer, face: EdgeFace) {
    this.renderer = renderer
    this.face = face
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
    const stripsFor = (value: number, spare = SPARE) => Math.ceil(((totalMm * spare + 160) * value) / limit)
    // A change of the library must not draw all texts again only because the fullest boards have a little more or less.
    if (this.target && !this.isBlank && this.wantedDensity === density && this.stripHeight === Math.ceil(tallestMm * this.density) + GUTTER && stripsFor(this.density, LEAST_SPARE) <= this.strips.length) return false
    let fit = density
    while (stripsFor(fit) * (Math.ceil(tallestMm * fit) + GUTTER) > limit) fit *= 0.92
    const stripHeight = Math.ceil(tallestMm * fit) + GUTTER
    const needed = Math.min(limit, stripsFor(fit) * stripHeight)
    const height = needed <= limit / 4 ? limit / 4 : needed <= limit / 2 ? limit / 2 : limit
    const isSame = this.target?.height === height && this.density === fit && this.wantedDensity === density && this.stripHeight === stripHeight
    this.isBlank = false
    if (isSame) return false
    this.target?.dispose()
    this.density = fit
    this.wantedDensity = density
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
    this.renderer.initRenderTarget(this.target)
    limitVersions(this.renderer, this.target.texture)
    this.clear(this.target)
    this.strips = Array.from({ length: Math.floor(height / stripHeight) }, () => [])
    this.canvas.width = Math.max(DESK_PX, Math.ceil(this.face.widest * fit) + GUTTER)
    this.canvas.height = stripHeight
    this.desk?.dispose()
    this.desk = new WebGLRenderTarget(this.canvas.width, stripHeight, { depthBuffer: false })
    this.desk.texture.premultiplyAlpha = true
    this.renderer.initRenderTarget(this.desk)
    this.slots.clear()
    this.shown.clear()
    this.queue.clear()
    this.fresh.clear()
    return true
  }

  /**
   * Asks for the texts of the books near the view. The texts that aren't drawn yet and that nobody needs now are forgotten.
   *
   * @param passing the books on their way. They keep the texts that they have, and get no new ones.
   */
  request(visible: readonly BookView[], hidden: readonly BookView[], passing: readonly BookView[] = []) {
    this.clock++
    // A text without its small versions waits for the end of its group, and this is a new group.
    for (const slot of this.fresh) this.queue.add(slot)
    this.fresh.clear()
    for (const book of [...passing, ...visible, ...hidden]) {
      const slot = this.slots.get(this.keyOf(book))
      if (slot) slot.usedAt = this.clock
      const shown = this.shown.get(book.itemId)
      if (shown && !slot?.isPainted) shown.usedAt = this.clock
    }
    const urgent = new Set<Slot>()
    for (const books of [visible, hidden]) {
      for (const book of books) {
        const slot = this.slotOf(book)
        // Two copies of a book can have one print, and the visible one counts.
        if (!slot || urgent.has(slot)) continue
        slot.isUrgent = books === visible
        if (slot.isUrgent) urgent.add(slot)
        // The order of the queue is the order of the last request.
        if (this.queue.delete(slot)) this.queue.add(slot)
      }
    }
    for (const slot of this.queue) if (slot.usedAt < this.clock && !slot.isPainted) this.remove(slot)
  }

  /**
   * The text of a book when it has a place already. A book that only passes the view doesn't get a new one. A book whose print changed has its old text
   * until the new one is painted, so no spine is ever empty between them.
   */
  find(book: BookView): Cell | null {
    const slot = this.slots.get(this.keyOf(book))
    if (slot?.isPainted) {
      this.shown.set(book.itemId, slot)
      return slot
    }
    return this.shown.get(book.itemId) ?? slot ?? null
  }

  private keyOf(book: BookView): string {
    let key = this.keys.get(book)
    if (key === undefined) this.keys.set(book, (key = keyOf(book)))
    return key
  }

  /** The place for the text of a book. `null` when the texture is full. */
  private slotOf(book: BookView): Slot | null {
    const known = this.slots.get(this.keyOf(book))
    if (known) {
      known.usedAt = this.clock
      return known
    }
    if (!this.target) return null
    const size = this.face.sizeOf(book)
    for (;;) {
      const slot = this.insert(book, size)
      if (slot) return slot
      if (!this.removeOldest()) return null
    }
  }

  private insert(book: BookView, size: { width: number; height: number }): Slot | null {
    const { target } = this
    const width = Math.ceil(size.width * this.density) + GUTTER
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
        isUrgent: false,
        sent: 0,
        isPainted: false,
        rect: [
          (x + GUTTER / 2) / target.width,
          (strip * this.stripHeight + GUTTER / 2) / target.height,
          (size.width * this.density) / target.width,
          (size.height * this.density) / target.height,
        ],
      }
      slots.splice(index, 0, slot)
      this.slots.set(this.keyOf(book), slot)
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
      if (slot.usedAt <= oldest) this.remove(slot)
    }
    return true
  }

  private remove(slot: Slot) {
    this.slots.delete(this.keyOf(slot.book))
    for (const [itemId, shown] of this.shown) if (shown === slot) this.shown.delete(itemId)
    this.queue.delete(slot)
    this.fresh.delete(slot)
    const strip = this.strips[slot.strip]
    strip?.splice(strip.indexOf(slot), 1)
  }

  /** Another library comes into the room. Nothing of the last one stays in the texture, and the next one gets the size that it needs. */
  forget() {
    this.isBlank = true
    this.slots.clear()
    this.shown.clear()
    this.queue.clear()
    this.fresh.clear()
    this.strips = this.strips.map(() => [])
    for (const target of [this.target, this.desk]) this.clear(target)
    this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height)
  }

  private clear(target: WebGLRenderTarget | null) {
    if (!target) return
    const before = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(target)
    this.renderer.clear()
    countDrawing(target.texture)
    this.renderer.setRenderTarget(before)
  }

  /** The books with a text in the texture, for the tests. */
  get books(): BookView[] {
    return [...this.slots.values()].map(({ book }) => book)
  }

  /** Letters came, so some texts are out of date. They stay on their books until the new ones are painted. */
  repaint(isOutOfDate: (book: BookView) => boolean = () => true) {
    const slots = [...this.slots.values()].filter(({ book }) => isOutOfDate(book))
    for (const slot of slots) slot.sent = 0
    for (const slot of [...slots.filter((each) => each.isUrgent), ...slots.filter((each) => !each.isUrgent)]) this.queue.add(slot)
  }

  /** A text of a hidden board counts too. */
  get hasWork(): boolean {
    return this.queue.size > 0
  }

  /** A text that the reader can see is missing. These texts are the first in the queue. */
  get hasUrgentWork(): boolean {
    return this.queue.values().next().value?.isUrgent === true
  }

  /**
   * Draws the next texts, and sends them to the graphics card in one picture. The small versions of the whole texture are
   * slow, so they are computed only after the last visible text, and after the last text. Returns `true` when new texts
   * can be on their books. The texts of hidden boards wait for `paintHidden`, except with `Infinity`.
   *
   * To find the lines of a new text is most of its work. So a frame of a motion finds lines, or it draws texts whose lines are known.
   *
   * @param seconds the time of the motion. With `Infinity`, it draws all texts now.
   */
  paint(seconds: number): boolean {
    const isComplete = seconds === Infinity
    const end = performance.now() + (seconds < CRAWL_SECONDS ? PAINT_MS : seconds * 1000 * PAINT_SHARE)
    if (seconds < CRAWL_SECONDS && this.findLines(end)) return false
    let hasNew = false
    let sent = 0
    do {
      hasNew = this.paintDesk(end) || hasNew
      sent += this.canvas.width
    } while (isComplete ? this.queue.size > 0 : this.hasUrgentWork && sent + this.canvas.width <= FRAME_PX && performance.now() + this.textMs < end)
    return hasNew
  }

  /**
   * Draws some texts of hidden boards while the room is at rest. It needs no frame, because nobody sees them.
   *
   * @param end the time when the work must stop. The last text can go over it.
   * @returns `true` when new texts can be on their books
   */
  paintHidden(end: number): boolean {
    return !this.findLines(end) && this.paintDesk(end)
  }

  /** Finds the lines of the texts for the next picture. Returns `true` when the time of this frame is used. */
  private findLines(end: number): boolean {
    const { context, queue } = this
    if (!context) return false
    let used = 0
    let hasFound = false
    const isUrgent = [...queue][0]?.isUrgent
    for (const slot of queue) {
      if ((used > 0 && used + slot.width > this.canvas.width) || slot.isUrgent !== isUrgent) break
      used += slot.width
      if (!this.face.plan(context, slot.book)) continue
      hasFound = true
      if (performance.now() >= end) break
    }
    return hasFound
  }

  private paintDesk(end: number): boolean {
    const { target, desk, context } = this
    if (!target || !desk || !context) {
      this.queue.clear()
      return false
    }
    const group: { slot: Slot; x: number; from: number; width: number }[] = []
    let used = 0
    const start = performance.now()
    this.face.clear(context)
    // The books at the front of the queue come first.
    for (const slot of this.queue) {
      const isWide = slot.width > this.canvas.width
      const width = Math.min(slot.width - slot.sent, isWide ? this.canvas.width - used : Infinity)
      if (used + width > this.canvas.width || (isWide && used > 0) || (group.length > 0 && (performance.now() + this.textMs >= end || slot.isUrgent !== group[0]?.slot.isUrgent))) break
      const from = slot.sent
      slot.sent += width
      if (slot.sent === slot.width) {
        this.queue.delete(slot)
        slot.sent = 0
      }
      context.save()
      context.beginPath()
      context.rect(used, 0, width, this.stripHeight)
      context.clip()
      context.translate(used - from + GUTTER / 2, GUTTER / 2)
      context.scale(this.density, this.density)
      this.face.paint(context, slot.book)
      context.restore()
      group.push({ slot, x: used, from, width })
      used += width
    }
    const [next] = this.queue
    const isLast = !next || (!next.isUrgent && group[0]?.slot.isUrgent === true)
    this.copy(this.source, desk.texture, 0, used, 0, 0)
    // The browser draws the letters only when the picture leaves the canvas.
    if (group.length > 0) this.textMs += ((performance.now() - start) / group.length - this.textMs) * 0.3
    group.forEach(({ slot, x, from, width }, index) => {
      target.texture.generateMipmaps = isLast && index === group.length - 1
      this.copy(desk.texture, target.texture, x, width, slot.x + from, slot.strip * this.stripHeight)
      // Its book shows the old text already. A new text comes with a change of its book.
      if (slot.isPainted) countDrawing(target.texture)
      if (this.queue.has(slot)) return
      this.fresh.add(slot)
      this.painted++
    })
    target.texture.generateMipmaps = true
    if (!isLast) return false
    for (const slot of this.fresh) slot.isPainted = true
    this.fresh.clear()
    return true
  }

  private copy(from: Texture, to: Texture, fromX: number, width: number, x: number, y: number) {
    this.region.min.set(fromX, 0)
    this.region.max.set(fromX + width, this.stripHeight)
    this.place.set(x, y)
    this.renderer.copyTextureToTexture(from, to, this.region, this.place)
  }

  dispose() {
    this.target?.dispose()
    this.desk?.dispose()
    this.source.dispose()
  }
}
