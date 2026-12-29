/**
 * The tests that count the draw calls and the triangles of a frame. The numbers are the same on each computer. `pnpm test:budgets` runs only these
 * ones in WebKit, so a branch sees before its merge that it makes a frame too expensive. With the clock of the tests, only WebKit draws the most
 * expensive frame of the way between the rooms: it has 60 draw calls more than the most expensive one in Firefox or Chromium.
 * With `BUDGET_LOG=1`, the tests print their counts.
 *
 * An entry is the title of a test or its start. An entry that fits no test fails `pnpm test:names`.
 */
export const COUNTS = [
  'the scene stays in its budgets',
  'no motion goes over the budgets of a frame',
  'the film room keeps its budgets',
  'the frames of the way are complete',
  'the lift keeps the budgets of a frame',
  'the wheel keeps the budgets of a frame',
  'the open can keeps the budgets of its room',
  'the open case keeps the budgets of its room',
  'the light table keeps the budgets of its room',
  'the lamp that changes while',
  'the desk leaves no picture behind',
  'the figures of the rooms keep the budgets of a frame',
  'the porter\'s trolley keeps the budgets of its room',
  'what a window shows for the first time',
  'an open book keeps its limit of pictures',
] as const
