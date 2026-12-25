/** A rectangle of the picture in pixels. The origin is the lower left corner, as for the graphics card. */
export interface PixelArea {
  left: number
  bottom: number
  right: number
  top: number
}

export const isEmpty = ({ left, bottom, right, top }: PixelArea) => right <= left || top <= bottom
export const sizeOf = ({ left, bottom, right, top }: PixelArea) => Math.max(0, right - left) * Math.max(0, top - bottom)
export const isTouching = (a: PixelArea, b: PixelArea) => a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top
export const join = (a: PixelArea, b: PixelArea): PixelArea => ({ left: Math.min(a.left, b.left), bottom: Math.min(a.bottom, b.bottom), right: Math.max(a.right, b.right), top: Math.max(a.top, b.top) })

/** Each area draws the room again, so more of them cost more calls than they save pixels. */
const MOST = 3
/** Two areas become one when that adds less than this part to their pixels. */
const WASTE = 0.25

/**
 * The parts of the picture that change in a frame. It joins the areas of the things to a few rectangles that don't touch each other, so no
 * pixel is drawn two times.
 */
export class Areas {
  readonly list: PixelArea[] = []
  /** The complete picture changes. */
  isWhole = false
  private readonly size = { width: 0, height: 0 }

  start(width: number, height: number) {
    this.list.length = 0
    this.isWhole = false
    Object.assign(this.size, { width, height })
  }

  addAll() {
    const { width, height } = this.size
    this.isWhole = true
    this.list.splice(0, this.list.length, { left: 0, bottom: 0, right: width, top: height })
  }

  add(area: PixelArea) {
    if (this.isWhole) return
    const { width, height } = this.size
    const next = { left: Math.max(0, Math.floor(area.left)), bottom: Math.max(0, Math.floor(area.bottom)), right: Math.min(width, Math.ceil(area.right)), top: Math.min(height, Math.ceil(area.top)) }
    if (!isEmpty(next)) this.put(next)
  }

  addFrom(other: Areas) {
    if (other.isWhole) this.addAll()
    else for (const area of other.list) this.add(area)
  }

  private put(next: PixelArea) {
    const { list } = this
    let area = next
    for (let index = 0; index < list.length; index++) {
      const other = list[index]
      if (!other) continue
      const both = join(area, other)
      if (!isTouching(area, other) && sizeOf(both) > (sizeOf(area) + sizeOf(other)) * (1 + WASTE)) continue
      // The larger area can touch the ones before it now.
      area = both
      list.splice(index, 1)
      index = -1
    }
    list.push(area)
    if (list.length > MOST) this.joinNearest()
  }

  private joinNearest() {
    const { list } = this
    let best = { waste: Infinity, first: 0, second: 1 }
    list.forEach((a, first) => {
      for (let second = first + 1; second < list.length; second++) {
        const b = list[second]
        if (!b) continue
        const waste = sizeOf(join(a, b)) - sizeOf(a) - sizeOf(b)
        if (waste < best.waste) best = { waste, first, second }
      }
    })
    const [b] = list.splice(best.second, 1)
    const [a] = list.splice(best.first, 1)
    if (a && b) this.put(join(a, b))
  }

  get pixels(): number {
    return this.list.reduce((sum, area) => sum + sizeOf(area), 0)
  }
}
