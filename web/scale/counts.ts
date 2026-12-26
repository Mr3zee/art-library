/**
 * The tests that count the draw calls and the triangles of a frame. The numbers are the same on each computer. `pnpm test:budgets` runs only these
 * ones in WebKit, so a branch sees before its merge that it makes a frame too expensive. Chromium often doesn't draw the most expensive frame of the
 * way between the rooms: it counted 185 draw calls where WebKit and Firefox counted 246.
 *
 * An entry is the title of a test or its start. An entry that fits no test fails `pnpm test:names`.
 */
export const COUNTS = [
  'the scene stays in its budgets',
  'no motion goes over the budgets of a frame',
  'the film room keeps its budgets',
  'the frames of the way are complete',
] as const
