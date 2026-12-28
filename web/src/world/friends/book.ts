import { addressBook } from '../objects/AddressBook.ts'
import { bookForm } from '../objects/bookForm.ts'
import { friendsRack } from '../objects/FriendsRack.ts'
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

/** Without WebGL, each room has the friends on the plain pages of the book. */
export const plainFriends = { Papers: OpenBook, papers: bookScript }
/** The address book in a rack with the letters of the reader. */
export const addressBookWithLetters: FriendsDescription = { ...book, objects: { friendsRack, addressBook, letters } }
