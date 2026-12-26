import type { ComponentType } from 'react'
import { t } from '../../texts/texts.ts'
import { BookPicture } from './BookPicture.tsx'

/** What the two sides of a plate show, and what a screen reader says. Each kind of item has its own words and its own picture. */
export interface PlatePrint {
  Picture: ComponentType<{ isHidden: boolean }>
  /** The words on the side for friends, and on the side of a hidden item. */
  shown: () => string
  hidden: () => string
  /** The name of the button: the print that is up, and what a press does. */
  hide: () => string
  show: () => string
  /** The name of the plate in the crate, where it can't turn. */
  shownInCrate: () => string
  hiddenInCrate: () => string
}

export const BOOK_PRINT: PlatePrint = {
  Picture: BookPicture,
  shown: () => t('bookplate.shown'),
  hidden: () => t('bookplate.hidden'),
  hide: () => t('bookplate.hide.spoken'),
  show: () => t('bookplate.show.spoken'),
  shownInCrate: () => t('bookplate.shown.crated.spoken'),
  hiddenInCrate: () => t('bookplate.hidden.crated.spoken'),
}
