import type { BookView } from 'art-library-client'
import { Color } from 'three'
import { chance, ribbonColor } from '../books/bookStyle.ts'
import { tapeNumber } from './canShader.ts'

const color = new Color()

/** The number of the tape for the shader. A film on the trolley has no status, so its can has no tape. */
export function tapeOf(film: BookView): number {
  const tape = ribbonColor(film, color)
  return tape ? tapeNumber(tape) : 0
}

/** The thickest can is as heavy as a usual book. */
const HEAVY_MM = 48
export const weightOf = ({ thicknessMm }: Pick<BookView, 'thicknessMm'>) => thicknessMm / HEAVY_MM

/** The middle of the groove is 98 mm behind the front of the board. A can has 0.7 mm of air there on each side. */
const GROOVE_MIDDLE_MM = 98
export const restOf = (film: BookView) => GROOVE_MIDDLE_MM - film.heightMm / 2 + (chance(film, 6) - 0.5) * 0.8
