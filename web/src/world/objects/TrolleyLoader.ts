import type { BufferGeometry, Object3D, Texture, WebGLRenderer } from 'three'
import { FormLoader } from '../picture/FormLoader.ts'
import { PictureParts, rowsOfPart, type Region } from '../PictureParts.ts'
import type { Motor } from '../springs.ts'

/** A picture that knows which of its places changed, see `PaintedSheet`. */
interface Sheet {
  readonly texture: Texture
  takeChanges: () => readonly Region[]
}

/**
 * Sends the picture and the forms of the trolley to the graphics card before the reader sees them, one part in each frame. The picture has 13 MB and the forms
 * of a load have 1.6 MB, so a frame that needs them at once is late.
 *
 * Invariant: the room draws nothing of the trolley or its card until `isPictureThere`, and no trolley until `isLoadThere`.
 */
export class TrolleyLoader {
  private readonly motor: Motor
  private readonly pictures: PictureParts
  private readonly createForms: () => FormLoader
  private sheet: Sheet | null = null
  /** The rest of a large change, for example the deck with another word on it. */
  private changes: Region[] = []
  private forms: { loader: FormLoader; parts: (() => void)[] } | null = null

  /** @param room the scene with the lights, see `FormLoader` */
  constructor(motor: Motor, renderer: WebGLRenderer, room: () => Object3D) {
    this.motor = motor
    this.pictures = new PictureParts(renderer)
    this.createForms = () => new FormLoader(renderer, room(), new WeakMap())
    motor.lead(this.step)
  }

  get isPictureThere(): boolean {
    return !this.sheet || this.pictures.areThere([this.sheet.texture])
  }

  /** The words and the forms of the last load. */
  get isLoadThere(): boolean {
    return !this.forms && this.changes.length === 0
  }

  /** Begins with a new picture. */
  sendPicture(sheet: Sheet) {
    this.sheet = sheet
    sheet.takeChanges()
    this.changes = []
    this.pictures.startAgain()
    this.start()
  }

  /** Begins with the forms of a new load. The ones of the load before are gone. */
  sendForms(geometry: BufferGeometry) {
    this.forgetForms()
    const loader = this.createForms()
    this.forms = { loader, parts: loader.partsFor([geometry]) }
    this.start()
  }

  /** The sheet has other words. Only their places go to the graphics card: a small one at once, and a large one in parts. */
  sendChanges() {
    const { sheet, pictures } = this
    if (!sheet) return
    for (const region of sheet.takeChanges()) {
      const rows = rowsOfPart(region.width)
      if (region.height <= rows || !this.isPictureThere) pictures.change(sheet.texture, region)
      else for (let from = 0; from < region.height; from += rows) this.changes.push({ ...region, top: region.top + from, height: Math.min(rows, region.height - from) })
    }
    this.start()
  }

  /** The reader sees the picture now, so the rest goes at once. */
  finishPicture() {
    if (this.sheet) this.pictures.finish([this.sheet.texture])
  }

  /** Goes on with the work, also after the graphics card lost everything. */
  start() {
    if (!this.isPictureThere || !this.isLoadThere) this.motor.start(this.step)
  }

  private readonly step = (): boolean => {
    const { sheet, changes, forms } = this
    if (sheet && !this.isPictureThere) this.pictures.sendNext([sheet.texture])
    else {
      const change = changes.shift()
      if (sheet && change) this.pictures.change(sheet.texture, change)
      else forms?.parts.shift()?.()
    }
    if (forms?.parts.length === 0) this.forgetForms()
    return !this.isPictureThere || !this.isLoadThere
  }

  private forgetForms() {
    this.forms?.loader.dispose()
    this.forms = null
  }

  dispose() {
    this.motor.stop(this.step)
    this.pictures.dispose()
    this.forgetForms()
  }
}
