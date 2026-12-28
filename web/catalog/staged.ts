/**
 * The elements whose pictures differ only because the catalog shows them in another way: with another thing around them, in another place of the picture, or
 * in another state of the demo. The build can't see this by itself. So a person or an agent compares the old and the new pictures, and writes it down here.
 * The element then keeps the marks of the reader, and the page shows the reason in its notes.
 *
 * An entry is only for the comparison with the pictures of `since`, so it does nothing after the next change of the element.
 */
export interface Staged {
  id: string
  /** The stamp of the element before the change. */
  since: string
  /** The states and motions with another staging. */
  of: readonly string[]
  /** What the catalog shows in another way. */
  why: string
}

/**
 * The reading wheel (b41a5e07) and the lift (ce930471) changed the room around these elements. A shoot of the same code with the old lamp, the old width of the
 * room, and the old depths of the open things proved it: almost all of these states were as before. The rest was seen in the pictures. These are the bookcase
 * with the lift around the boards, the opening of the lift in the floor before the wall, the letters of the drawer on two cards, and the ways of an open book.
 */
const ROOM = 'The room is wider for the reading wheel. So the lamp hangs at another place, and the reader stands farther away'
const NEARER = 'An open thing comes nearer to the reader and to the lamp, because the reading wheel stands far in front. Its way there is a little longer'
const DRAWERS = 'The lift has the place of two drawers. So the same drawer has other letters, and fewer drawers are beside it'

export const STAGED: readonly Staged[] = [
  {
    id: 'books-drawers', since: '6b823f79, 2026-12-27 05:18 UTC', of: ['Under the pointer', 'A drawer shuts'],
    why: 'The pointer stays on the drawer now. In the old pictures it was gone, so the drawer lost its cards.',
  },
  {
    id: 'shutter-slats', since: '6b823f79, 2026-12-27 05:26 UTC', of: ['While the library loads', 'Rolls up'],
    why: 'The library stops at another part of its load, so the progress has another place.',
  },
  {
    id: 'shutter-curtain', since: '6b823f79, 2026-12-27 05:26 UTC', of: ['While the library loads', 'Goes up'],
    why: 'The library stops at another part of its load, so more footlights are on.',
  },
  {
    id: 'paper-ribbon', since: 'aacceb3e, 2026-12-27 01:33 UTC', of: ['Read'],
    why: 'The wall behind the ribbon has no shadow of the book now. The ribbon is the same.',
  },
  {
    id: 'paper-crossed-line', since: '4be872d9, 2026-12-27 22:14 UTC', of: ['The pen crosses a line out'],
    why: 'The motion goes on until the lines are at their places. The old recording stopped before that.',
  },
  {
    id: 'friends-letter', since: 'f82380f5, 2026-12-27 20:58 UTC', of: ['Torn'],
    why: 'The letter tears as soon as the pencil line is complete. In the old recording the tear came a moment later.',
  },
  { id: 'books-boards', since: 'f82380f5, 2026-12-27 20:45 UTC', of: ['At rest', 'The shelves travel'], why: ROOM },
  { id: 'books-doors', since: 'f82380f5, 2026-12-27 20:45 UTC', of: ['Shut'], why: ROOM },
  { id: 'books-label', since: '4556abb7, 2026-12-27 11:27 UTC', of: ['With a name', 'Under the pointer'], why: ROOM },
  { id: 'books-lever', since: 'f82380f5, 2026-12-27 20:46 UTC', of: ['At rest', 'Under the pointer', 'Pulled down and let go'], why: ROOM },
  { id: 'books-bell', since: '4556abb7, 2026-12-27 11:28 UTC', of: ['At rest', 'With the felt hood: no sound', 'Swings, and gets its hood', 'Rings, and the hood goes away'], why: ROOM },
  { id: 'books-note', since: 'f82380f5, 2026-12-27 20:47 UTC', of: ['With a problem', 'Comes'], why: ROOM },
  { id: 'books-spare-label', since: 'f82380f5, 2026-12-27 20:47 UTC', of: ['On the nail', 'Under the pointer', 'One goes to the reader'], why: ROOM },
  { id: 'books-crate', since: '4be872d9, 2026-12-27 22:09 UTC', of: ['Empty', 'Full', 'With an open floor', 'The floor opens', 'The books fall'], why: ROOM },
  { id: 'books-chair', since: 'f82380f5, 2026-12-27 20:47 UTC', of: ['At rest'], why: ROOM },
  { id: 'books-column', since: 'f82380f5, 2026-12-27 20:48 UTC', of: ['At rest'], why: ROOM },
  { id: 'books-wall', since: 'f82380f5, 2026-12-27 20:48 UTC', of: ['At rest'], why: ROOM },
  { id: 'book-standing', since: 'f82380f5, 2026-12-27 20:49 UTC', of: ['Paperback', 'Cloth', 'Leather', 'With emoji in its title', 'Under the pointer', 'Turns on its board', 'Pushes the last books to the next board', 'Dropped into the crate'], why: ROOM },
  { id: 'book-row', since: 'f82380f5, 2026-12-27 20:48 UTC', of: ['At rest', 'The heads of the spines'], why: ROOM },
  { id: 'book-lying', since: 'f82380f5, 2026-12-27 20:49 UTC', of: ['At rest', 'The feet of the books', 'A book joins a book that lies', 'The stack goes to the next board', 'A book leaves the stack'], why: ROOM },
  { id: 'paper-targets', since: '4556abb7, 2026-12-27 11:41 UTC', of: ['Where the books go'], why: ROOM },
  { id: 'paper-label-editor', since: 'f82380f5, 2026-12-27 20:54 UTC', of: ['With its name', 'A new shelf', 'Comes to the reader', 'Goes back with a new name'], why: ROOM },
  { id: 'paper-problem-slip', since: '4556abb7, 2026-12-27 11:41 UTC', of: ['A change that failed', 'Comes'], why: ROOM },
  { id: 'desk-bell', since: 'f82380f5, 2026-12-27 20:56 UTC', of: ['At rest', 'Under the pointer'], why: ROOM },
  { id: 'friends-rack', since: 'f82380f5, 2026-12-27 20:56 UTC', of: ['With the chute'], why: ROOM },
  { id: 'friends-letters', since: 'f82380f5, 2026-12-27 20:57 UTC', of: ['Nine letters', 'A letter that the reader opened', 'A letter falls down the chute'], why: ROOM },
  { id: 'book-front', since: 'f82380f5, 2026-12-27 20:49 UTC', of: ['With a picture', 'Cloth without a picture', 'With emoji in its title', 'Turns from its side to the front', 'Stands again', 'Comes from its front and opens'], why: NEARER },
  { id: 'book-open', since: 'f82380f5, 2026-12-27 20:49 UTC', of: ['With two reads', 'In the crate, only to read', 'Comes out and opens', 'Shuts and goes back'], why: NEARER },
  { id: 'friends-address-book', since: 'f82380f5, 2026-12-27 20:57 UTC', of: ['Shut', 'Comes and opens', 'Goes back'], why: NEARER },
  { id: 'paper-find-card', since: '4be872d9, 2026-12-27 22:15 UTC', of: ['Empty', 'With found cards', 'Comes out of the drawer'], why: DRAWERS },
  { id: 'paper-hand-card', since: '4be872d9, 2026-12-27 22:16 UTC', of: ['Front side'], why: DRAWERS },
  { id: 'can-front', since: '4be872d9, 2026-12-27 22:12 UTC', of: ['Comes out and opens'], why: NEARER },
  { id: 'can-open', since: '4be872d9, 2026-12-27 22:13 UTC', of: ['A film with two reads', 'In the crate, only to read', 'Comes out and opens', 'Shuts and goes back'], why: NEARER },
  { id: 'can-lid', since: '4be872d9, 2026-12-27 22:12 UTC', of: ['Open'], why: NEARER },
  { id: 'can-reel', since: '4be872d9, 2026-12-27 22:12 UTC', of: ['Open'], why: NEARER },
  { id: 'can-leader', since: '4be872d9, 2026-12-27 22:13 UTC', of: ['Not watched', 'Watched', 'Pulled, and the card with the statuses comes'], why: NEARER },
  { id: 'case-open', since: '4be872d9, 2026-12-27 22:14 UTC', of: ['Five seasons', 'Twenty seasons', 'Comes out with its front to the room', 'Shuts and goes back'], why: NEARER },
  { id: 'paper-ribbon', since: 'f82380f5, 2026-12-27 20:54 UTC', of: ['On the spines', 'Falls into the fold'], why: ROOM },
  {
    id: 'desk-reader-card', since: 'f82380f5, 2026-12-27 20:56 UTC', of: ['The card goes into the slot'],
    why: 'After the card is in the slot, the desk leaves the view a moment earlier or later. The way of the card is the same',
  },
]
