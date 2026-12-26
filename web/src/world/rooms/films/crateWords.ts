import { t } from '../../../texts/texts.ts'
import type { CrateWords } from '../../objects/crateWords.ts'

export const canWords: CrateWords = { kind: { wing: 'VIDEO' }, things: (count) => t('crate.things.cans', { count }) }
