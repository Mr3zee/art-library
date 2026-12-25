import { t } from '../../texts/texts.ts'
import type { PlatePlace } from '../books/plateShape.ts'
import type { PlatePrint } from '../papers/platePrint.ts'
import { FilmPicture } from './FilmPicture.tsx'

/** The label for friends in the upper right corner of the inspection card, in the units of the card. `film.css` keeps the printed head left of it. */
export const LABEL_PLACE: PlatePlace = { shape: 'tall', sheet: { left: 94.8, top: 2.4, width: 30.7, height: 31.6 } }

export const FILM_PRINT: PlatePrint = {
  Picture: FilmPicture,
  shown: () => t('film.label.shown'),
  hidden: () => t('film.label.hidden'),
  hide: () => t('film.label.hide.spoken'),
  show: () => t('film.label.show.spoken'),
  shownInCrate: () => t('film.label.shown.crated.spoken'),
  hiddenInCrate: () => t('film.label.hidden.crated.spoken'),
}
