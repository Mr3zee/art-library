import type { BufferAttribute, BufferGeometry } from 'three'

/**
 * The boards of all shelves are one geometry, and the reader sees only the ones in the opening. The shader hides the other ones, but the graphics
 * card still computes each of their corners, in the picture and in each shadow. So this class gives it only the triangles near the opening, in their
 * order.
 */
export class VisibleRows {
  private readonly index: BufferAttribute
  private readonly geometry: BufferGeometry
  private readonly row: number
  /** The corners of all triangles, and the lowest and the highest point of each triangle. */
  private readonly all: ArrayLike<number>
  private readonly spans: Float32Array
  private shown = { bottom: Infinity, top: -Infinity }

  /** @param geometry with an index. Its Y axis goes up. @param row the height of one shelf */
  constructor(geometry: BufferGeometry, row: number) {
    const index = geometry.getIndex()
    if (!index) throw new Error('The boards have no index.')
    this.geometry = geometry
    this.index = index
    this.row = row
    this.all = index.array.slice()
    const position = geometry.getAttribute('position')
    this.spans = new Float32Array((index.count / 3) * 2)
    for (let at = 0; at < index.count; at += 3) {
      const heights = [0, 1, 2].map((corner) => position.getY(index.getX(at + corner)))
      this.spans.set([Math.min(...heights), Math.max(...heights)], (at / 3) * 2)
    }
  }

  /** Shows the triangles between two heights, and the ones of one more shelf on each side, so a short way changes nothing. */
  show(bottom: number, top: number) {
    const { shown, row, all, spans, index } = this
    if (bottom >= shown.bottom && top <= shown.top) return
    this.shown = { bottom: bottom - row, top: top + row }
    let count = 0
    for (let triangle = 0; triangle * 2 < spans.length; triangle++) {
      if ((spans[triangle * 2 + 1] ?? 0) < this.shown.bottom || (spans[triangle * 2] ?? 0) > this.shown.top) continue
      for (let corner = 0; corner < 3; corner++) index.array[count++] = all[triangle * 3 + corner] ?? 0
    }
    this.geometry.setDrawRange(0, count)
    // For the graphics card, an empty range is the complete buffer.
    index.clearUpdateRanges()
    if (count > 0) index.addUpdateRange(0, count)
    index.needsUpdate = true
  }
}
