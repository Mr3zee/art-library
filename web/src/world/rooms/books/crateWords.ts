import { t } from '../../../texts/texts.ts'
import type { CrateWords } from '../../objects/crateWords.ts'

export const bookWords: CrateWords = { kind: { wing: 'other' }, things: (count) => t('crate.things.books', { count }) }
