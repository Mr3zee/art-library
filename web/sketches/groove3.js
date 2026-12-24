// Sketch code, not product code. A shelf board for cans: all things in a row stand at one level.
/** The groove is in the middle of the depth of a can. A can sinks into it and can't roll. Cases, stacks, and separators are deeper than the groove, so they stand on the board. */
export const GROOVE = { deep: 3, from: -122, to: -74 }
export function grooved(b, { x, top, width, plank, back, front, seed }) {
  const { deep, from, to } = GROOVE
  b.block({ x, y: top - plank, z: to, width, height: plank, depth: front - to, bevel: 3, grain: 'x', seed, tint: 1.05 }); b.block({ x, y: top - plank, z: from - 2, width, height: plank - deep, depth: to - from + 4, bevel: 0.4, grain: 'x', seed: seed + 3, tint: 0.92 }); b.block({ x, y: top - plank, z: back, width, height: plank, depth: from - back, bevel: 2, grain: 'x', seed: seed + 6, tint: 1.03 })
}
