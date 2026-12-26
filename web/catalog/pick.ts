/** An item as it stands in the room now. The lengths are in millimeters of the room. */
export interface ShownItem {
  id: string
  title: string
  kind: 'BOOK' | 'FILM' | 'SERIES'
  binding: string
  /** The board that has it, for example `bookcase 1, part 2` or `cart 1`, or `crate`. Two items with the same value stand on the same wood. */
  board: string
  position: 'standing' | 'lying' | 'face-out'
  left: number
  right: number
  bottom: number
  top: number
  thickness: number
  hasRating: boolean
  hasRibbon: boolean
  /** 0 for a book and for a film. */
  seasons: number
  /** Its case is folded, because the shelf or the crate is narrower than the case. */
  isFolded: boolean
}

/**
 * Finds the items of an element among the items that the reader sees now, which come from the upper left to the lower right. It fails with a text for
 * a person when the room doesn't have them, so a change of the demo data never makes a wrong picture without a word.
 */
export type Pick = (items: readonly ShownItem[]) => readonly ShownItem[]

/** Two items side by side have less space than this between them. */
const TOUCH_MM = 3
/** Two items of a stack have less space than this between them. */
const LIE_MM = 0.5

const nameOf = ({ title, board }: ShownItem) => `"${title}" (${board})`
const listOf = (items: readonly ShownItem[]) => (items.length === 0 ? 'nothing' : items.map(nameOf).join(', '))

/** Guarantees one item for each title, in the order of the titles, and that the reader sees no title two times. */
export const titled = (...titles: string[]): Pick => (items) => titles.map((title) => {
  const [found, ...others] = items.filter((item) => item.title === title)
  if (!found) throw new Error(`The reader sees no item "${title}".`)
  if (others.length > 0) throw new Error(`The reader sees ${String(others.length + 1)} items "${title}": ${listOf([found, ...others])}.`)
  return found
})

/** Guarantees one item with this property, the first one that the reader sees. @param what the property in words, for the error */
export const oneWith = (what: string, has: (item: ShownItem) => boolean): Pick => (items) => {
  const found = items.find(has)
  if (!found) throw new Error(`The reader sees no ${what}. The items: ${listOf(items)}.`)
  return [found]
}

/**
 * Guarantees `count` items that stand side by side on one board, from the left to the right, with nothing between them. It takes the first ones that
 * fulfill the condition together.
 *
 * @param what the condition in words, for the error
 */
export const neighbors = (count: number, what: string, fulfill: (row: readonly ShownItem[]) => boolean): Pick => (items) => {
  for (let at = 0; at + count <= items.length; at++) {
    const row = items.slice(at, at + count)
    const isRow = row.every((item, index) => {
      const before = row[index - 1]
      return item.position === 'standing' && item.board !== 'crate' && (!before || (before.board === item.board && Math.abs(item.left - before.right) < TOUCH_MM))
    })
    if (isRow && fulfill(row)) return row
  }
  throw new Error(`The reader sees no ${String(count)} neighbors on a board: ${what}. The items: ${listOf(items)}.`)
}

/**
 * Guarantees a complete stack of one kind with at least `count` items. The lowest item comes first, and each other one lies on the one before it without
 * air between them. It takes the highest stack.
 */
export const stackOf = (kind: ShownItem['kind'], count: number): Pick => (items) => {
  const stacks = new Map<string, ShownItem[]>()
  for (const item of items.filter(({ position }) => position === 'lying')) {
    const place = `${item.board} ${item.left.toFixed(0)}`
    stacks.set(place, [...(stacks.get(place) ?? []), item].sort((a, b) => a.bottom - b.bottom))
  }
  const [stack] = [...stacks.values()].filter((each) => each.length >= count && each.every((item) => item.kind === kind)).sort((a, b) => b.length - a.length)
  if (!stack) throw new Error(`The reader sees no stack of ${String(count)} lying items of the kind ${kind}. The stacks: ${[...stacks.values()].map(listOf).join('; ') || 'none'}.`)
  for (const [index, item] of stack.entries()) {
    const below = stack[index - 1]
    if (below && Math.abs(item.bottom - below.top) > LIE_MM) throw new Error(`${nameOf(item)} doesn't lie on ${nameOf(below)}: ${(item.bottom - below.top).toFixed(1)} mm are between them.`)
  }
  return stack
}

/** Guarantees that these are all items in the crate, and that they are `count` items. */
export const inCrate = (count: number): Pick => (items) => {
  const crated = items.filter(({ board }) => board === 'crate')
  if (crated.length !== count) throw new Error(`The crate has ${String(crated.length)} items and not ${String(count)}: ${listOf(crated)}.`)
  return crated
}

/**
 * Finds the items of a picture, and guarantees that they belong together: all are on one board, or all are in the crate. Without the furniture, an item of
 * another board hangs in the air.
 */
export function pickTogether(pick: Pick, items: readonly ShownItem[]): readonly ShownItem[] {
  const found = pick(items)
  if (new Set(found.map(({ board }) => board)).size > 1) throw new Error(`The items aren't together, so some of them hang in the air: ${listOf(found)}.`)
  return found
}
