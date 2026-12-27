import { t } from '../../../texts/texts.ts'
import type { ShelfWords } from '../../objects/shelfWords.ts'

/** A shelf of this room has films and series, so its things are titles, as on its list for a screen reader. */
export const filmShelfWords: ShelfWords = {
  label: (name, count) => t('ring.films.label.spoken', { name, count }),
  comesBack: (name, count) => t('ring.films.hang-up.note', { name, count }),
  isBack: (name) => t('ring.films.hang-up.done', { name }),
  isLost: (name, count) => t('ring.films.throw.lost', { name, count }),
  where: (count) => t('shelf.away.films.where', { count }),
  whereSpoken: () => t('shelf.away.films.where.spoken'),
}
