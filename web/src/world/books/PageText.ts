import type { CameraRig } from '../CameraRig.ts'
import type { InkUniforms } from '../materials/solidMaterial.ts'
import type { Materials } from '../materials/materials.ts'
import type { Motor } from '../springs.ts'
import type { Bookplate3D } from './Bookplate3D.ts'
import type { FoldedNote } from './FoldedNote.ts'
import { InkPicture } from './InkPicture.ts'

/**
 * The text on the papers in front of the reader. At rest, it is a layer of real elements over the canvas. On the way and under another thing, the
 * papers of the 3D scene have a picture of it. Both change in the same frame, so the reader sees no change.
 */
export class PageText {
  private readonly materials: Materials
  private readonly rig: CameraRig
  private readonly motor: Motor
  private readonly note: FoldedNote
  /** The bookplate of a book, or the label of a film. */
  private readonly plate: Bookplate3D | undefined
  private readonly ink: InkPicture
  /** The elements with the real text. */
  private layer: HTMLElement | null = null
  private isCovered = false
  private isNoteCovered = false
  /** The papers are at rest in front of the reader. */
  isReading = false

  /** @param getsSmall see `InkPicture` */
  constructor(materials: Materials, rig: CameraRig, motor: Motor, note: FoldedNote, plate?: Bookplate3D, getsSmall = false) {
    this.materials = materials
    this.rig = rig
    this.motor = motor
    this.note = note
    this.plate = plate
    this.ink = new InkPicture(materials.ink.uInk, getsSmall)
  }

  /** The memory has a picture of the text. */
  get hasInk(): boolean {
    return this.ink.isPainted || this.note.ink.isPainted
  }

  /** The 3D scene has the text now, and not the layer. */
  get hasText(): boolean {
    return this.materials.ink.uInkShare.value > 0
  }

  /** @param size the size of one page in the units of the attribute `spread` */
  setSize(size: { width: number; height: number }) {
    this.materials.ink.uInkSize.value = [size.width, size.height]
  }

  /** @param ratio pixels of the picture for one CSS pixel */
  paint(pages: HTMLElement, ratio: number) {
    this.ink.paint(pages, ratio)
    // The text of the page covers the picture while the reader reads or writes.
    if (this.hasText) this.motor.redraw()
  }

  setLayer(layer: HTMLElement | null) {
    this.layer = layer
    this.motor.redraw()
  }

  /** A paper or the stamp is over the text, so the 3D scene must have it. */
  setCovered(isCovered: boolean, isNoteCovered: boolean) {
    this.isCovered = isCovered
    this.isNoteCovered = isNoteCovered
    this.motor.redraw()
  }

  /** Shows the text or its picture, right before a frame. @param ratio pixels of the canvas for one CSS pixel */
  show(ratio: number) {
    const { note, plate, materials, ink, layer, isReading } = this
    this.showOne(materials.ink, ink, layer, !isReading || this.isCovered, isReading, ratio)
    // The open note lies over the pages, so only the rubber on it covers it.
    const isNotePicture = !isReading || note.isOnItsWay || (note.isOpen ? this.isNoteCovered : this.isCovered)
    this.showOne(materials.noteInk, note.ink, note.layer, isNotePicture, isReading && !note.isOnItsWay, ratio)
    // The two prints of a plate have the same place on the window, and one picture.
    if (plate) for (const [side, ink] of materials.plateInks.entries()) this.showOne(ink, plate.ink, plate.layer, !isReading || this.isCovered || plate.isMoving, isReading && !plate.isMoving, ratio, { side, count: 2 })
  }

  private showOne({ uInkShare, uInkPlace }: InkUniforms, { place }: InkPicture, layer: HTMLElement | null, isPicture: boolean, canRest: boolean, ratio: number, { side, count } = { side: 0, count: 1 }) {
    uInkShare.value = isPicture ? 1 : 0
    if (canRest && this.rig.isStill && place?.width === window.innerWidth && place.height === window.innerHeight) {
      const { left, top, width, height } = place.rect
      uInkPlace.value.set(left, place.height - top - height * (count - side), width, height * count).multiplyScalar(ratio)
    } else uInkPlace.value.setZ(0)
    const text = String(isPicture)
    if (layer && layer.dataset['picture'] !== text) layer.dataset['picture'] = text
  }

  forget() {
    this.ink.forget()
    this.note.ink.forget()
    this.plate?.forgetInk()
  }
}
