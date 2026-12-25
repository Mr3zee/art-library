import type { BookView } from 'art-library-client'
import { Color } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { chance, ribbonColor } from '../books/bookStyle.ts'
import { tapeNumber } from './canShader.ts'

const color = new Color()

/** The number of the tape for the shader. A film on the trolley has no status, so the cloth of its tape has no dye (P-175). */
export const tapeOf = (film: BookView): number => tapeNumber(ribbonColor(film, color) ?? color.set(colors.undyed))

/** The thickest can is as heavy as a usual book. */
const HEAVY_MM = 48
export const weightOf = ({ thicknessMm }: Pick<BookView, 'thicknessMm'>) => thicknessMm / HEAVY_MM

/** The middle of the groove is 98 mm behind the front of the board. A can has 0.7 mm of air there on each side. */
const GROOVE_MIDDLE_MM = 98
export const restOf = (film: BookView) => GROOVE_MIDDLE_MM - film.heightMm / 2 + (chance(film, 6) - 0.5) * 0.8
