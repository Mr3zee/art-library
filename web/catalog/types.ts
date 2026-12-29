import type { Page } from '@playwright/test'
import type { Pick, ShownItem } from './pick.ts'
import type { Ground, Selection } from './stand.ts'

/** Uses the controls of the product. */
export type Drive = (page: Page) => Promise<unknown>
/** Lets the room go on by a number of frames of 1/60 s. The recorder takes its pictures meanwhile. */
export type Step = (frames: number) => Promise<void>

/** What stays in the picture. The items are in words and never by their IDs, because the demo data changes. */
export interface Chosen extends Omit<Selection, 'items' | 'own'> {
  items: readonly [] | Pick
}

/** What a state or a motion shows, when it is another part than the one of the element. */
interface Shown extends Partial<Chosen> {
  /** Changes the page before it loads. */
  prepare?: Drive
  /** The address in the demo. It replaces the one of the element. */
  url?: string
  ground?: Ground
}

export interface State extends Shown {
  name: string
  /** Brings the room into this state. */
  go?: Drive
  /** Moves the pointer to the element. The picture keeps the frame and the ground from before that, so two states show only what the element does. */
  pointer?: Drive
  /** The place of the densest detail, in parts of the width and of the height of the element. The default is the middle. */
  near?: readonly [x: number, y: number]
  /** The angles for the view from the side, in degrees, or `null` for a flat paper. */
  turn?: readonly [around: number, above: number] | null
  /** The lamp changes nothing here, or there is no lamp yet. */
  onlyDay?: string
}

export interface Motion extends Shown {
  name: string
  /** What the reader does, in words. */
  how: string
  /** Brings the room to the start of the motion. */
  before?: Drive
  play: (page: Page, step: Step) => Promise<unknown>
  /** The reader walks away while the thing still moves. The picture keeps the view from the start, or the thing seems to slide. */
  keepsView?: boolean
  /** The thing goes out of the window or comes from there. The picture ends at the edge of the window, or the thing vanishes in the middle of it. */
  leavesWindow?: boolean
  /** What is true of its items after the motion, in words for the error, and as a check. */
  ends?: readonly [what: string, isTrue: (items: readonly ShownItem[]) => boolean]
  /** Record it with the lamp off too. */
  atNight?: boolean
  /** It has no end of its own, so the recording ends after this number of frames. */
  frames?: number
}

export const ROOMS = ['books', 'films', 'games', 'both'] as const

export interface WorldElement extends Chosen {
  /** It never changes, because the audit names it. */
  id: string
  /** The name in `docs/product.md`, when it has one there. */
  name: string
  /** `both`: the rooms have the same element. */
  room: (typeof ROOMS)[number]
  /** The furniture or the zone, for the groups of the page. */
  zone: string
  /** From the directory `web/src/`. */
  files: readonly string[]
  /** What stands beside it in the picture, and why. */
  context?: string
  /** It fills the window and is no part of the room, so the picture is the page as it is. */
  isPage?: boolean
  /** It is larger than the window, and the picture shows only the part that the reader sees. */
  isWide?: boolean
  url: string
  ground: Ground
  turn?: State['turn']
  states: readonly State[]
  motions: readonly Motion[]
}
