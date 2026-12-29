import { t } from '../../../texts/keeperTexts.ts'
import { CRANK, knobAt, LAMPS, LETTER, LEVER, LEVER_MODES, placeOfLamp, WORD_BELOW } from './boxPlan.ts'
import type { FaceLine, FaceWord } from './facePicture.ts'
import { checkName, CHECKS, modeName } from './boxWords.ts'
import { knownTongue, rulesLabel } from './listWords.ts'

/** The words on the brass face. */
export function faceWords(): FaceWord[] {
  const positions = LEVER_MODES.map((mode, index): FaceWord => ({ text: modeName(mode), x: LEVER.words, y: knobAt(index), size: LETTER * 1.15, width: LAMPS.first - LAMPS.step / 2 - LEVER.words - 2, isCentered: false }))
  const lamps = CHECKS.map((check, index): FaceWord => {
    const { x, y } = placeOfLamp(index)
    return { text: checkName(check), x, y: y - WORD_BELOW, size: LETTER, width: LAMPS.step - 1.4, isCentered: true }
  })
  return [...positions, ...lamps, { text: t('keeper.box.crank'), x: CRANK.x, y: CRANK.word, size: LETTER * 1.15, width: 2 * CRANK.disc + 6, isCentered: true }]
}

/** A short line leads from each position of the lever to its word. */
export const faceLines = (): FaceLine[] => LEVER_MODES.map((_, index) => [LEVER.x + LEVER.slot.width / 2 + 3, LEVER.y + (index - 1) * 21, LEVER.words - 1.6, knobAt(index)])

export const tagWords = (): string => t('keeper.box.tag')
/** The words on the two papers that always hang out of the box. */
export const listTongues = () => ({ RULES: rulesLabel(), KNOWN: knownTongue() })
export const noticeWords = (): string => t('keeper.box.notice')
