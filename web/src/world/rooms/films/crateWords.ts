import { t } from '../../../texts/texts.ts'
import type { CrateWords } from '../../objects/crateWords.ts'

/** A case holds the seasons of one series, and it is one thing. Four cans fill the crate, and a few more can be there when they are pressed together. */
export const canWords: CrateWords = {
  kind: { wing: 'VIDEO' },
  most: 6,
  hasCases: true,
  wordOf: (isCase) => ({ thing: isCase ? 'case' : 'can' }),
  things: (count, cases) => {
    const [cans, inCases] = [t('crate.things.cans', { count: count - cases }), t('crate.things.cases', { count: cases })]
    return cases === 0 ? cans : cases === count ? inCases : t('crate.things.both', { cans, cases: inCases })
  },
}
