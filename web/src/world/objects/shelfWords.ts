/** The words of a room for its shelves and for what is on them. */
export interface ShelfWords {
  /** An old label on the ring with the number of the things that come back with it. */
  readonly label: (name: string, count: number) => string
  readonly comesBack: (name: string, count: number) => string
  readonly isBack: (name: string) => string
  /** The question before a label is torn. */
  readonly isLost: (name: string, count: number) => string
  /** The question before a shelf goes away. */
  readonly where: (count: number) => string
  readonly whereSpoken: () => string
}
