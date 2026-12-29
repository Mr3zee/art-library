import { t } from '../../texts/texts.ts'
import type { Hotspot, RoomItem, RoomState } from '../objects/RoomObject.ts'

/** The button for the front letter. Without a letter, there is nothing to press. */
export const letterButton = ({ waiting, isOpen, open }: RoomState['letters'], hotspot: () => Hotspot | null): RoomItem[] =>
  waiting.length === 0 ? [] : [{ role: 'button', name: 'letters', label: t('friends.letters.spoken'), isExpanded: isOpen, hotspot, use: open }]
