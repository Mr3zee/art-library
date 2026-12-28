import type { FriendsDescription } from '../../friends/FriendsDescription.ts'
import { setScript } from './set/setScript.ts'
import { NearSet } from './set/NearSet.ts'
import { friendsSet } from './FriendsSetObject.ts'
import { setForm } from './setForm.ts'

/** The friends in the film room: a television set, and a cartridge of film for each friend. */
export const setAndCartridges: FriendsDescription = {
  objects: { friendsSet },
  formOf: ({ friendsSet }) => {
    if (!friendsSet) throw new Error('The film room needs its television set.')
    return setForm(friendsSet)
  },
  Papers: NearSet,
  papers: setScript,
}
