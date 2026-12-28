import { tokens } from '../../design/design.ts'
import { widthOfText } from '../letters.ts'

/** The size of the letters of a label, as `TextSheet` prints them: a long name has smaller letters. */
export function fitLabel(text: string, width: number, size: number): number {
  const wide = widthOfText({ family: `"${tokens['font.label']}"`, weight: 600 }, text)
  const room = width - size * 0.8
  let used = size
  while (used > size * 0.66 && wide * used > room) used *= 0.94
  return used
}
