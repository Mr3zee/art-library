/**
 * The size of an item on a board, in millimeters. In each kind, X goes from the back to the front, Y goes up, and the edge that looks to the
 * reader in a row is at Z = 0. The item is behind it, so it ends at Z = -depth.
 */
export interface ItemSize {
  thickness: number
  height: number
  depth: number
}

/** A box in the coordinates of an item: its lowest and its highest corner. */
export type ItemBox = readonly [low: readonly [number, number, number], high: readonly [number, number, number]]
