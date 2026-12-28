interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** A picture with papers, see `TextSheet`. */
interface Guest {
  count: number
  rectOf: (index: number) => readonly [left: number, bottom: number, width: number, height: number]
  canvas: { width: number; height: number }
}

/** One paper of a guest, in pixels: the part of its own picture, the place in the other picture, and the paper itself in this part. */
export interface GuestPlace {
  from: Box
  to: { x: number; y: number }
  paper: Box
}

/** The ground of a paper goes over its edge by so many pixels, so the small versions of the picture mix no other color into it. */
const AROUND = 2

/**
 * Puts the papers of a guest in rows, one beside the other. Each paper starts at a complete pixel as in its own picture, so its letters stay sharp.
 *
 * @param least the width of the other picture. It gets wider for a wide paper
 */
export function placeGuests(guest: Guest | null, least: number): { places: GuestPlace[]; width: number; height: number } {
  if (!guest) return { places: [], width: least, height: 0 }
  const { canvas } = guest
  const parts = Array.from({ length: guest.count }, (_, index) => {
    const [left, bottom, wide, tall] = guest.rectOf(index)
    const paper = { x: left * canvas.width, y: (1 - bottom - tall) * canvas.height, width: wide * canvas.width, height: tall * canvas.height }
    const [fromX, fromY] = [Math.max(0, Math.floor(paper.x) - AROUND), Math.max(0, Math.floor(paper.y) - AROUND)]
    const from = { x: fromX, y: fromY, width: Math.min(canvas.width, Math.ceil(paper.x + paper.width) + AROUND) - fromX, height: Math.min(canvas.height, Math.ceil(paper.y + paper.height) + AROUND) - fromY }
    return { from, paper: { ...paper, x: paper.x - fromX, y: paper.y - fromY } }
  })
  const width = Math.max(least, ...parts.map(({ from }) => from.width))
  let [x, y, high] = [0, 0, 0]
  const places = parts.map(({ from, paper }) => {
    if (x + from.width > width) [x, y, high] = [0, y + high, 0]
    const to = { x, y }
    x += from.width
    high = Math.max(high, from.height)
    return { from, to, paper }
  })
  return { places, width, height: y + high }
}
