import type { FigureForm } from '../figures/figureForms.ts'
import type { FigureName } from '../figures/figurePlan.ts'
import { buildFigure as buildBooks } from './books/figure.ts'
import { buildFigure as buildFilms } from './films/figure.ts'

const FORMS: Readonly<Record<FigureName, () => FigureForm>> = { books: buildBooks, films: buildFilms }

/** The figure of a room for the front desk. The desk shows the figures of all rooms, so they don't come with the script of one room. */
export const buildFigure = (name: FigureName): FigureForm => FORMS[name]()
