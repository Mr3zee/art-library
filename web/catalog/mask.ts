/** Which pixels of a picture show the element itself. The other ones show the ground, a shadow on it, or a thing that carries the element. */
export interface Mask {
  width: number
  height: number
  /** One bit for each pixel, from the upper left. */
  bits: Uint8Array
}

/** If the mask has the pixel of a picture with another size. */
export function isInMask({ width, height, bits }: Mask, x: number, y: number, picture: { width: number; height: number }): boolean {
  const at = Math.min(height - 1, Math.floor((y * height) / picture.height)) * width + Math.min(width - 1, Math.floor((x * width) / picture.width))
  return ((bits[at >> 3] ?? 0) & (1 << (at & 7))) !== 0
}

/** The noise of the graphics card between two pictures of the same thing. */
const SAME = 6

/**
 * Finds the pixels with the same color in all pictures of each group.
 *
 * @param groups pictures of the same view with other things around the element, four bytes for each pixel, from the lowest row. Each group has its own light.
 */
export function maskOf(groups: readonly (readonly Uint8Array[])[], width: number, height: number): Mask {
  const bits = new Uint8Array(Math.ceil((width * height) / 8))
  for (let at = 0; at < width * height; at++) {
    const from = ((height - 1 - Math.floor(at / width)) * width + (at % width)) * 4
    const isSame = (channel: number) => groups.every(([first, ...others]) => others.every((other) => Math.abs((other[from + channel] ?? 0) - (first?.[from + channel] ?? 0)) <= SAME))
    if (isSame(0) && isSame(1) && isSame(2)) bits[at >> 3] = (bits[at >> 3] ?? 0) | (1 << (at & 7))
  }
  return { width, height, bits }
}
