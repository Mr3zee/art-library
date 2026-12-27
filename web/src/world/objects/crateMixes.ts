import type { CrateWords } from './crateWords.ts'

/** The words for each number of things up to `most`, with each number of cases in it. */
export const allThings = ({ most, hasCases, things }: CrateWords): string[] =>
  Array.from({ length: most }, (_, index) => Array.from({ length: hasCases ? index + 2 : 1 }, (_, cases) => things(index + 1, cases))).flat()
