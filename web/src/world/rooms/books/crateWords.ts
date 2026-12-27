import { t } from '../../../texts/texts.ts'
import type { CrateWords } from '../../objects/crateWords.ts'

export const bookWords: CrateWords = { kind: { wing: 'other' }, most: 26, hasCases: false, things: (count) => t('crate.things.books', { count }), wordOf: () => ({ thing: 'other' }) }
