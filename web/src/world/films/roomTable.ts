import type { Engine } from '../Engine.ts'
import type { LateScript } from '../lateScript.ts'
import type { Rect } from '../papers/rect.ts'
import type { LightTableHost } from './lightTableHost.ts'
import type { PicturePart } from './posterPicture.ts'

/** What the light table tells its words. */
export interface TableListener {
  /** The picture and the window are at their places, so the reader can move the window. */
  onReady: (isReady: boolean) => void
  /** The table is away. */
  onHome: () => void
}

/** The light table of a room, for the page with its words. */
export interface RoomTable {
  come: () => void
  goHome: () => void
  /** @param isAtOnce the hand of the reader moves the window. Otherwise the bars go there. */
  setPart: (part: PicturePart | null, isAtOnce: boolean) => void
  /** The picture on the glass slides out, `swap` brings another one, and that one slides in. */
  changePicture: (swap: () => void) => void
  /** The place of a picture on the glass, on the window. @param ratio its width divided by its height */
  pictureRect: (ratio: number) => Rect
  /** The place of the table on the window, without its handle. */
  bodyRect: () => Rect
  dispose: () => void
}

/** The script of a room with a light table. */
export type TableScript = LateScript<{ bringTable: (engine: Engine, host: LightTableHost, listener: TableListener) => RoomTable }>
