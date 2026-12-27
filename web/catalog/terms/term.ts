/** One entry of the dictionary on the page of the catalog. Its reader knows the product and not the code. */
export interface Term {
  /** One name for one thing. No other entry has it, also not as another name. */
  name: string
  /** What the reports also call it. */
  also?: readonly string[]
  /** What the thing is, and then what the reader does with it. One or two short sentences, or three. */
  text: string
  /** The room and the place in it. A word of the work has none. */
  where?: string
  /** The IDs of the catalog elements that this entry is about. Each element is in the list of exactly one entry. */
  elements?: readonly string[]
  /** The IDs of the catalog elements that show it as a part of something, or in use. */
  shownIn?: readonly string[]
  /** A picture by day that the sheet of an element has. The default is the first state of the first element, as the reader sees it. */
  picture?: { of?: string; state: string; view?: 'front' | 'side' | 'near' }
  /** The decisions about a thing that isn't built yet. */
  planned?: readonly string[]
}

export const GROUPS = {
  things: 'Things of the rooms',
  motions: 'Motions and states',
  work: 'Words of the work',
} as const

export type Group = keyof typeof GROUPS
