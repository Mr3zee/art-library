import { t } from '../../texts/texts.ts'

/** The copies that a user can own, with the word on their stamp. */
export const COPIES = [
  ['VHS', () => t('film.copies.vhs')],
  ['DVD', () => t('film.copies.dvd')],
  ['BLU_RAY', () => t('film.copies.blu-ray')],
  ['UHD_BLU_RAY', () => t('film.copies.uhd')],
  ['DIGITAL', () => t('film.copies.digital')],
] as const

export const copyNames = (media: readonly string[]) => COPIES.filter(([value]) => media.includes(value)).map(([, name]) => name())
