import { t } from '../../texts/texts.ts'
import type { PlatePrint } from '../papers/platePrint.ts'
import { FilmPicture } from './FilmPicture.tsx'

/** The print of the label for friends on the inspection card. */
export const FILM_PRINT: PlatePrint = {
  Picture: FilmPicture,
  shown: () => t('film.label.shown'),
  hidden: () => t('film.label.hidden'),
  hide: () => t('film.label.hide.spoken'),
  show: () => t('film.label.show.spoken'),
  shownInCrate: () => t('film.label.shown.crated.spoken'),
  hiddenInCrate: () => t('film.label.hidden.crated.spoken'),
}
