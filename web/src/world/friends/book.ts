import { addressBook } from '../objects/AddressBook.ts'
import { bookForm } from '../objects/bookForm.ts'
import { friendsRack, letterRack } from '../objects/FriendsRack.ts'
import { letters } from '../objects/Letters.ts'
import { bookScript } from './bookScript.ts'
import type { FriendsDescription } from './FriendsDescription.ts'
import { OpenBook } from './OpenBook.ts'

const book = {
  formOf: ({ friendsRack, addressBook, letters }) => {
    if (!friendsRack || !addressBook) throw new Error('The address book needs its rack.')
    return bookForm(friendsRack, addressBook, letters ?? null)
  },
  Papers: OpenBook,
  papers: bookScript,
} satisfies Omit<FriendsDescription, 'objects'>

/** The address book in a rack. The letters wait in the room that has them, so this rack has no chute. */
export const addressBookOnly: FriendsDescription = { ...book, objects: { friendsRack, addressBook } }
/** The address book in a rack with the letters of the reader. */
export const addressBookWithLetters: FriendsDescription = { ...book, objects: { friendsRack: letterRack, addressBook, letters } }
