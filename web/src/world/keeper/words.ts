import { t } from '../../texts/texts.ts'
import type { KeyTag } from './keyTag.ts'

/** The words on the tag of the brass key. */
export function tagText(tag: KeyTag): string {
  switch (tag) {
    case 'KEY_REFUSED': return t('keeper.tag.refused')
    case 'NO_KEY_COPY': return t('keeper.tag.no-copy')
    case 'PROXY_PROBLEM': return t('keeper.tag.proxy')
    case 'NOTHING': return t('keeper.tag')
  }
}

/** The name of the key for a screen reader: where it leads, and what needs attention. */
export function keyLabel(tag: KeyTag, isAtKeeper: boolean): string {
  if (tag === 'NOTHING') return isAtKeeper ? t('keeper.key.back.spoken') : t('keeper.key.spoken')
  const cause = tagText(tag)
  return isAtKeeper ? t('keeper.key.back.cause.spoken', { cause }) : t('keeper.key.cause.spoken', { cause })
}

export const sideLabel = (): string => t('keeper.side.spoken')
