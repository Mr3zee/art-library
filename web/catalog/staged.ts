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

export const STAGED: readonly Staged[] = []
