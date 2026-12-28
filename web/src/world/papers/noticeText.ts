import type { KeptThingsView } from 'art-library-client'
import { say, t } from '../../texts/texts.ts'

/** Why the last step with an old label or a cut ribbon changed nothing. */
export function noticeText(notice: KeptThingsView['notice'], kind: 'ring' | 'ribbon'): string | null {
  if (!notice) return null
  if (notice.problem) return say(notice.problem.message)
  if (notice.kind === 'NO_SPACE_FOR_RETURN') return t('ribbon.cut.no-space')
  return kind === 'ring' ? t('ring.changed') : t('ribbon.cut.changed')
}
