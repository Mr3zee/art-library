/** Film of 35 mm, in parts of its width. The holes have the size of a print (KS), and one frame has four of them. */
const mm = (value: number) => value / 35

/** From one hole to the next one. */
export const PITCH = mm(4.75)
export const HOLES_PER_FRAME = 4
/** From one picture to the next one. */
export const FRAME = PITCH * HOLES_PER_FRAME
export const HOLE = { along: mm(1.98), across: mm(2.8), edge: mm(2.01), corner: mm(0.5) } as const
/** The picture between the two rows of holes. */
export const PICTURE = { along: mm(16.2), across: mm(21.95) } as const
/** Real film is thinner. This edge is still visible in front of the reader. */
export const THICKNESS = 0.011
/** The print on the leader has this length. No window shows more of it. */
export const PRINT_LENGTH = 26
