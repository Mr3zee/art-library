import type { FriendsForm } from '../../objects/FriendsForm.ts'
import type { Public } from '../../objects/RoomObject.ts'
import type { FriendsSet } from './FriendsSet.ts'

/** The friends as a television set with a rack of cartridges. The camera goes to it, so the room stays as bright as it is. */
export function setForm(set: Public<FriendsSet>): FriendsForm {
  let nearShare = () => 0
  return {
    nearness: 0,
    get isHome() { return set.isHome && nearShare() === 0 },
    neighbor: null,
    host: set,
    connect: (links) => { ({ nearShare } = links) },
    place: () => { set.place(nearShare()) },
    setSlip: () => undefined,
    // Its cards are sheets of a case, and they cut their own words.
    cover: () => undefined,
    coverWithRubber: (outline) => { set.coverWithRubber(outline) },
    settle: () => undefined,
  }
}
