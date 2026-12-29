import type { LightTableView } from 'art-library-client'
import { loadImage } from '../books/loadImage.ts'
import type { LightTableHost } from './lightTableHost.ts'
import type { PicturePart } from './posterPicture.ts'
import type { RoomTable } from './roomTable.ts'

/** The parts of the picture on the lid, on the front of the case, and in the window of the table. */
interface Parts {
  poster: PicturePart | null
  front: PicturePart | null
  window: PicturePart
}

/**
 * The picture on the glass of the light table. It follows the view model: the file of the reader comes at once, and the old picture comes back when the
 * server refuses the file. A part belongs to its picture, so it waits until that picture is on the glass.
 */
export class GlassPicture {
  private readonly host: LightTableHost
  private readonly thing: RoomTable
  /** The own picture of the item. */
  private readonly firstUrl: string | null
  /** The picture on the glass, or the one that comes next. */
  private url: string | null
  /** The last picture that the server has. */
  private known: string | null
  private isChanging = false
  private parts: Parts | null = null

  constructor(host: LightTableHost, thing: RoomTable, firstUrl: string | null) {
    this.host = host
    this.thing = thing
    this.firstUrl = firstUrl
    this.url = firstUrl
    this.known = firstUrl
  }

  /** @param ownUrl the file of the reader, for the time when the server doesn't have it */
  follow({ picture }: LightTableView, ownUrl: string | null) {
    const next = picture ? picture.url ?? ownUrl : null
    if (next === this.url) return
    // The server has the file that is already on the glass.
    const isSame = !!picture?.url && this.url?.startsWith('blob:') === true && next !== this.known
    if (picture?.url) this.known = next
    this.url = next
    if (isSame) return
    this.isChanging = true
    if (next === null || next === this.firstUrl) this.change(next, null)
    else loadImage(next, (image) => { this.change(next, image) })
  }

  /** @param isByHand the hand of the reader moves the window */
  setParts(parts: Parts, isByHand: boolean) {
    this.parts = parts
    if (!this.isChanging) this.showParts(isByHand)
  }

  /** The reader ended the work. The item shows what it has now, also when the reader changed nothing. */
  end(url: string | null, poster: PicturePart | null, front: PicturePart | null) {
    const show = () => { this.host.chooseParts(poster, front) }
    if (this.url === url) show()
    else {
      this.thing.changePicture(() => {
        this.host.showPicture(null)
        show()
      })
    }
  }

  private change(url: string | null, image: HTMLImageElement | null) {
    if (this.url !== url) return
    this.thing.changePicture(() => {
      this.host.showPicture(image)
      this.isChanging = false
      this.showParts(true)
    })
  }

  private showParts(isAtOnce: boolean) {
    if (!this.parts) return
    const { poster, front, window } = this.parts
    this.host.chooseParts(poster, front)
    this.thing.setPart(window, isAtOnce)
  }
}
