/** A label that waits beside the wheel or the crate is so far away from it. The depth for the wheel begins at the same place, so a label never rests between the two. */
export const BESIDE_MM = 2

/**
 * Where a label from the hand waits until it is far enough out to go in front of the wheel.
 *
 * @param cart the sides of the wheel
 * @param half the half of the width of the label
 * @param from the middle of the label now
 * @param to where the hand wants it
 * @returns the place on its side of the wheel, or `null` when the label doesn't go to the wheel or is already in front of it
 */
export function stopBeside(cart: { left: number; right: number }, half: number, from: number, to: number): number | null {
  const [left, right] = [cart.left - BESIDE_MM - half, cart.right + BESIDE_MM + half]
  if (from <= left && to > left) return left
  return from >= right && to < right ? right : null
}
