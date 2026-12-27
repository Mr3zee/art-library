/** Which pixels of a picture show the element itself. The other ones show the ground, a shadow on it, or a thing that carries the element. */
export interface Mask {
  width: number
  height: number
  /** One bit for each pixel, from the upper left. */
  bits: Uint8Array
  /** The pixels of the things around the element. They can hide a part of it, and that is no change of the element. */
  others: Uint8Array
}

/** If the pixel of a picture, which can have another size, shows the element or the things around it. */
export function isInMask({ width, height, ...planes }: Mask, x: number, y: number, picture: { width: number; height: number }, plane: 'bits' | 'others' = 'bits'): boolean {
  const at = Math.min(height - 1, Math.floor((y * height) / picture.height)) * width + Math.min(width - 1, Math.floor((x * width) / picture.width))
  return ((planes[plane][at >> 3] ?? 0) & (1 << (at & 7))) !== 0
}

/** The noise of the graphics card between two pictures of the same thing. */
const SAME = 6

/**
 * The element has the same color in all pictures of each group. The ground has another color in each picture of the first group.
 *
 * @param grounds the view with all things on two grounds, four bytes for each pixel, from the lowest row
 * @param groups the same view without the things around the element too. Each group has its own light.
 */
export function maskOf(grounds: readonly Uint8Array[], groups: readonly (readonly Uint8Array[])[], width: number, height: number): Mask {
  const [bits, others] = [new Uint8Array(Math.ceil((width * height) / 8)), new Uint8Array(Math.ceil((width * height) / 8))]
  const isSame = (pictures: readonly Uint8Array[], from: number) => [0, 1, 2].every((channel) => pictures.every((each) => Math.abs((each[from + channel] ?? 0) - (pictures[0]?.[from + channel] ?? 0)) <= SAME))
  for (let at = 0; at < width * height; at++) {
    const from = ((height - 1 - Math.floor(at / width)) * width + (at % width)) * 4
    if (!isSame(grounds, from)) continue
    const plane = groups.every((pictures) => isSame(pictures, from)) ? bits : others
    plane[at >> 3] = (plane[at >> 3] ?? 0) | (1 << (at & 7))
  }
  return { width, height, bits, others }
}
