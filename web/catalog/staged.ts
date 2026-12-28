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
    id: 'paper-crossed-line', since: '4be872d9, 2026-12-27 22:14 UTC', of: ['The pen crosses a line out', 'The rubber rubs a line out'],
    why: 'The motions go on until the lines are at their places. The old recordings stopped before that.',
  },
  {
    id: 'friends-letter', since: 'f82380f5, 2026-12-27 20:58 UTC', of: ['Torn'],
    why: 'The letter tears as soon as the pencil line is complete. In the old recording the tear came a moment later.',
  },
]
