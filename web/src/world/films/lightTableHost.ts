import type { Texture } from 'three'
import type { BesidePlan } from './besidePlan.ts'
import type { PicturePart } from './posterPicture.ts'

/** The light table, while it is out or on its way. */
export interface TableGuest {
  goHome: () => void
  /** The picture in the hand is there now, or it is another one. */
  pictureChanged: () => void
}

/** The picture for the glass. The lid shows a part of the same texture. */
export interface TablePicture {
  texture: Texture
  /** The width divided by the height. */
  ratio: number
}

/** The open can or the open case, for the light table. A can leaves the window for the table, and only its lid stays. A case shuts, and one can stays with it. */
export interface LightTableHost {
  /** @param guest the table, or `null` when it is home @returns `false` when a paper of the open thing must go back first */
  makeRoom: (guest: TableGuest | null) => boolean
  readonly isAside: boolean
  /** The room behind the lid gets its light while the table is there. */
  setBright: (isBright: boolean) => void
  /** From 0 for the dark room to 1. */
  readonly brightness: number
  /** `null` for an item without a picture. */
  readonly tablePicture: TablePicture | null
  /** Another picture takes the place of the own one, also on the lid. `null` brings the own one back. */
  showPicture: (image: HTMLImageElement | null) => void
  /** The lid and the front show these parts of the picture at once. `null` is the usual part. */
  chooseParts: (poster: PicturePart | null, front: PicturePart | null) => void
  /** The places of the table and of its words on the window. */
  planTable: () => Pick<BesidePlan, 'table' | 'tag'>
  /** The place of the table in the room. `edge` is the left edge of the window, in millimeters of the table from its middle. */
  tablePlace: () => { x: number; y: number; scale: number; edge: number }
}
