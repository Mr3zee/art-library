import { t } from '../../texts/texts.ts'
import type { AddressBook } from './AddressBook.ts'
import type { FriendsForm } from './FriendsForm.ts'
import type { FriendsRack } from './FriendsRack.ts'
import type { Letters } from './Letters.ts'
import type { Public } from './RoomObject.ts'

/** The friends as an address book in its rack. The rack can hold the letters too. */
export function bookForm(friendsRack: Public<FriendsRack>, addressBook: Public<AddressBook>, letters: Public<Letters> | null): FriendsForm {
  return {
    get nearness() { return Math.max(addressBook.progress, letters?.nearness ?? 0) },
    get isHome() { return addressBook.isHome },
    host: null,
    neighbor: {
      text: () => ({ ...addressBook.labelText, text: t('friends.book.cover'), size: 17, font: 'font.print', lines: 2 }),
      onPrint: (rect) => { addressBook.setLabel(rect) },
    },
    connect: ({ view, project, canLeave, isCalm }) => {
      Object.assign(addressBook, { view, project, canLeave })
      if (letters) Object.assign(letters, { canLeave, isCalm })
      friendsRack.hotspot.onHover = (isHovered) => { addressBook.peek(isHovered) }
    },
    place: () => { addressBook.place() },
    setSlip: (outlines) => { addressBook.setSlip(outlines) },
    cover: (outlines) => { addressBook.setCovered(outlines) },
    coverWithRubber: (outline) => { addressBook.setRubber(outline) },
    settle: () => { letters?.settle() },
  }
}
