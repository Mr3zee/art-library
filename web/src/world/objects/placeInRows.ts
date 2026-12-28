interface Size { width: number; height: number }

/**
 * Places papers of several sizes in one picture: side by side in their order, and in a new row at the edge. A row is as high as its highest paper, so
 * one large paper doesn't make the space of all others larger.
 *
 * @param most the widest picture
 */
export function placeInRows(papers: readonly Size[], most: number): Size & { places: (Size & { left: number; top: number })[] } {
  let [left, top, row, across] = [0, 0, 0, 0]
  const places = papers.map(({ width, height }) => {
    if (left > 0 && left + width > most) [left, top, row] = [0, top + row, 0]
    const place = { left, top, width, height }
    left += width
    row = Math.max(row, height)
    across = Math.max(across, left)
    return place
  })
  return { places, width: across, height: top + row }
}
