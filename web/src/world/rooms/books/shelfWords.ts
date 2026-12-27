import { t } from '../../../texts/texts.ts'
import type { ShelfWords } from '../../objects/shelfWords.ts'

export const bookShelfWords: ShelfWords = {
  label: (name, count) => t('ring.label.spoken', { name, count }),
  comesBack: (name, count) => t('ring.hang-up.note', { name, count }),
  isBack: (name) => t('ring.hang-up.done', { name }),
  isLost: (name, count) => t('ring.throw.lost', { name, count }),
  where: (count) => t('shelf.away.where', { count }),
  whereSpoken: () => t('shelf.away.where.spoken'),
}
