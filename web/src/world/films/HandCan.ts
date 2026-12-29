import type { BookView } from 'art-library-client'
import { Group, Matrix4, Mesh, PlaneGeometry, Vector3, type BufferGeometry, type Color, type Material } from 'three'
import { Bookplate3D } from '../books/Bookplate3D.ts'
import type { CoverShelf } from '../books/CoverShelf.ts'
import { loadImage } from '../books/loadImage.ts'
import { FoldedNote, NOTE_LIFT_MM } from '../books/FoldedNote.ts'
import type { HasNewLetter } from '../hasNewLetter.ts'
import type { ItemParts, ItemSize, OpenItem } from '../books/itemKind.ts'
import { setPlainShadow } from '../objects/plainShadow.ts'
import { PageText } from '../books/PageText.ts'
import { smooth } from '../books/pose.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import type { Rect } from '../papers/rect.ts'
import { canBoxes, LID, SEAM_MM, WALL_MM } from './canForm.ts'
import { createLid, createOpenCan } from './canGeometry.ts'
import { createCard } from './cardGeometry.ts'
import { HandSticker, NumberSticker } from './handSticker.ts'
import type { OpenCanPose } from './openCanPose.ts'
import { drawLabel } from './paintBand.ts'
import { createPaperClip } from './paperClip.ts'
import { PosterPicture, rectOfPart, type PicturePart } from './posterPicture.ts'
import { createReel, createReelShadow, createWoundFilm, FILM_BEHIND, REEL_DEPTH } from './reelGeometry.ts'
import { createSingle, FREE, type Single } from './singleItem.ts'

const QUARTER = Math.PI / 2
/** How far the lid goes up from the can on its way to the side, in millimeters of the can. */
const LIFT_MM = 16
/** The front of the reel is this far below the edge of the open can, and the card lies on it. */
const REEL_MM = 4.4
/** The thin can of a season has less space for its reel. */
const LOW_REEL_MM = 3.2
const CARD_MM = 3
/**
 * The card passes this far above the lip of the can, in millimeters of the can, and it goes down after the share `until` of its way. The card of a
 * film also passes above the leader, which is below the can in a high window. The card of a season passes in front of the bar of the punch strip.
 */
const CARD_LIFT = { film: { mm: 26, until: 0.84 }, season: { mm: 14, until: 0.84 } } as const
/** The folded note comes out from under its clip to the right. The open one is above the lip of the can and above the leader. */
const NOTE = { out: 14, folded: 0.6, open: 5 }
/** The usual radius of a can. */
const CAN_RADIUS = 92

export interface CardSize { width: number; height: number }

/** What a kind of can puts into its parts. */
export interface HandCanLook {
  size: ItemSize
  card: CardSize
  /** Pixels for one millimeter of the poster. */
  pixels: number
  /** The material of the tin, with the print of the rim. */
  material: Material
}

/**
 * The parts of a can in front of the reader: the can with its reel, the lid with the poster, and the card with the private note. A film can and the
 * can of a season have the same ones, and only one of them is out at a time. Who holds the can also moves it.
 */
export class HandCan {
  /** Everything that moves with the can. The card has its own place in the room. */
  readonly can = new Group()
  readonly lidHolder = new Group()
  readonly card = new Group()
  readonly reel = new Group()
  readonly note: FoldedNote
  /** The label for friends on the card of a film. The card of a season has none, so nobody starts it there. */
  readonly plate: Bookplate3D
  /** The rating on the lid of a film can. The can of a season has none. */
  readonly sticker: HandSticker
  /** The number on the lid of a season. The can of a film has none. */
  readonly number: NumberSticker
  readonly text: PageText
  readonly later: readonly Mesh[]
  private readonly materials: CanMaterials
  private readonly covers: CoverShelf
  private readonly parts: ItemParts
  private readonly base: Single
  private readonly lid: Single
  private readonly sheet: Mesh
  private readonly shade: Mesh
  /** It holds the private note on the card. */
  private readonly clip: Mesh
  /** The places of the note for this size of the window. */
  private notePlaces = ''
  /** The picture on the lid. The light table shows it too. */
  picture: PosterPicture | null = null
  /** The picture changed, or a sharper one came. */
  onPicture: () => void = () => undefined
  /** The picture of the item, while the light table shows another one. `undefined` while the item shows its own one. */
  private own: HTMLImageElement | null | undefined
  /** The owner of the can must write its look again, see `coversChanged`. */
  private isOther = false
  private item: BookView | null = null
  private cardSize: CardSize = { width: 10, height: 10 }
  size: ItemSize = { thickness: 0, height: 0, depth: 0 }

  constructor(parts: ItemParts, own: CanMaterials, covers: CoverShelf) {
    this.parts = parts
    this.materials = own
    this.covers = covers
    const { materials, motor, rig } = parts
    this.note = new FoldedNote(materials, motor)
    this.plate = new Bookplate3D(materials, motor)
    // The page of a book looks along X, and the card looks to the reader.
    this.plate.group.rotation.y = -QUARTER
    this.text = new PageText(materials, rig, motor, this.note, this.plate, true)
    this.base = createSingle(createOpenCan(), own.hand, parts)
    this.lid = createSingle(createLid(), own.hand, parts)
    this.sticker = new HandSticker(parts)
    this.number = new NumberSticker(own.seasonNumber, parts)
    this.lidHolder.add(this.lid.mesh, this.sticker.mesh, this.number.mesh)
    const [film, reel] = [solidPiece(createWoundFilm(CAN_RADIUS), own.film, false), solidPiece(createReel(CAN_RADIUS), own.reel)]
    setPlainShadow(reel, createReelShadow(CAN_RADIUS))
    film.position.z = -FILM_BEHIND
    this.reel.add(film, reel)
    this.reel.rotation.y = QUARTER
    this.sheet = solidPiece(createCard(this.cardSize), materials.card)
    this.shade = solidPiece(new PlaneGeometry(1, 1), materials.shade, false)
    this.clip = solidPiece(createPaperClip(), own.clip)
    this.card.add(this.shade, this.sheet, this.plate.group, this.clip, this.note.group)
    this.can.add(this.base.mesh, this.lidHolder, this.reel)
    this.can.rotation.order = 'YZX'
    this.later = [this.base.mesh, this.lid.mesh, this.sticker.mesh, this.number.mesh, film, reel, this.sheet, this.shade, this.clip]
  }

  /** The picture on the lid, for the frames of the film. */
  get canvas(): HTMLCanvasElement | null {
    return this.picture?.canvas ?? null
  }

  /** The image on the lid, or `null` while it is only a label. */
  get image(): HTMLImageElement | null {
    return this.picture?.image ?? null
  }

  build(item: BookView, { size, card, pixels, material }: HandCanLook) {
    this.item = item
    this.size = size
    this.sticker.mesh.visible = this.number.mesh.visible = false
    const { thickness, height, depth } = size
    this.base.mesh.material = this.lid.mesh.material = material
    this.picture = new PosterPicture(item, pixels, this.covers.imageOf(item), drawLabel, item.posterPart ?? null)
    this.materials.poster.value = this.picture.texture
    this.showPart()
    this.text.setSize(card)
    const front = thickness - SEAM_MM - (thickness < 25 ? LOW_REEL_MM : REEL_MM)
    // A thin can has a reel for narrower film, so the rear flange stays above the floor.
    this.reel.scale.set(height / 2 / CAN_RADIUS, height / 2 / CAN_RADIUS, Math.min(1, (front - WALL_MM - 0.2) / REEL_DEPTH))
    this.reel.rotation.z = 0
    this.reel.position.set(front, height / 2, -depth / 2)
    this.setCard(card)
  }

  /** The lid shows another part of the picture. @param part `null` for the middle */
  choosePart(part: PicturePart | null) {
    this.picture?.choose(part)
    this.showPart()
  }

  /** The light table comes: the picture gets the pixels for its glass, and the large image as soon as it is there. */
  sharpen(glassHeight: number) {
    const { item, picture, parts: { motor } } = this
    if (!item?.coverUrl || !picture) return
    picture.sharpen(glassHeight)
    loadImage(item.coverUrl, (image) => {
      if (!image || this.picture !== picture) return
      if (this.own !== undefined) this.own = image
      else if (!picture.image || image.naturalWidth > picture.image.naturalWidth) {
        picture.paint(image)
        this.onPicture()
        motor.redraw()
      }
    })
  }

  /** The reader gave the item another picture at the light table. `null` brings the own one back. */
  showPicture(image: HTMLImageElement | null) {
    const { picture } = this
    if (!picture || (image === null && this.own === undefined)) return
    const next = image ?? this.own ?? null
    this.own = image === null ? undefined : this.own === undefined ? picture.image : this.own
    if (next) picture.paint(next)
    else picture.removeImage()
    this.isOther = true
    this.showPart()
    this.onPicture()
  }

  private showPart() {
    if (this.picture) this.lid.setPicture(rectOfPart(this.picture.part))
  }

  /** @param traits the look and the tape, see `traits` in `bookMaterial.ts` @param text the place of the print of the rim in its texture */
  write(traits: readonly [number, number, number], paper: Color, text: readonly number[] | null) {
    const { size: { thickness, height, depth }, image } = this
    for (const part of [this.base, this.lid]) part.write([thickness, height, depth], [...traits, FREE], paper, text, image ? 2 : 1)
  }

  private setCard(card: CardSize) {
    if (card.width === this.cardSize.width && card.height === this.cardSize.height) return
    this.cardSize = card
    this.sheet.geometry.dispose()
    this.sheet.geometry = createCard(card)
    for (const part of [this.sheet, this.plate.group]) part.position.set(-card.width / 2, -card.height / 2, 0)
    this.shade.geometry.dispose()
    this.shade.geometry = new PlaneGeometry(card.width + 8, card.height + 8).translate(1, -1.6, -0.5)
  }

  /** @param aside the way of the lid to its place beside the can, in millimeters of the can. A positive number is the left side of the reader. @param up the way of the lid up from the can */
  placeLid({ lift, aside: way, down }: OpenCanPose, aside: number, up = 0) {
    this.lidHolder.position.set(lift * LIFT_MM - down * (LIFT_MM + this.size.thickness - SEAM_MM - WALL_MM - LID.skirt), up, way * aside)
  }

  /** The can is out of the window while only its lid is there. */
  showCan(isShown: boolean) {
    this.base.mesh.visible = isShown
  }

  /** The point of the reel where the card lies, in the room. */
  cardStart(target: Vector3): Vector3 {
    const { thickness, height, depth } = this.size
    return this.can.localToWorld(target.set(thickness - CARD_MM, height / 2, -depth / 2))
  }

  /** Between the reel and its place, the card is above the lip of the can. */
  setCardShade(isUp: boolean) {
    this.shade.visible = isUp
  }

  /** The open note lies over the can or on the card. It gets its other place at once when the window changes. */
  placeNote({ folded, open }: { folded: Rect; open: Rect }) {
    const places = JSON.stringify([folded, open])
    if (places === this.notePlaces) return
    this.notePlaces = places
    const { width, height } = this.cardSize
    // The origin of the card is its middle.
    const matrix = (left: number, bottom: number, z: number) => new Matrix4().makeTranslation(left - width / 2, height / 2 - bottom, z)
    this.note.build({
      folded,
      open,
      start: matrix(folded.left, folded.top + folded.height, NOTE.folded),
      end: matrix(open.left, open.top + 2 * folded.height, NOTE.open),
      out: new Vector3(NOTE.out, 0, 0),
      lift: new Vector3(0, 0, NOTE_LIFT_MM),
    })
    this.clip.position.set(folded.left + 9 - width / 2, -height / 2, 0)
  }

  /** The size of one CSS pixel in the room at this depth. */
  unitAt(z: number): number {
    const { width, distance } = this.parts.rig.view
    return (width / window.innerWidth) * ((distance - z) / distance)
  }

  /** The point of the room behind a place on the window. */
  toRoom(left: number, top: number, z: number, target: Vector3): Vector3 {
    const { x, y } = this.parts.rig.view
    const unit = this.unitAt(z)
    return target.set(x + (left - window.innerWidth / 2) * unit, y + (window.innerHeight / 2 - top) * unit, z)
  }

  /** The solid parts for the check of the collisions. */
  solids(isOpen: boolean, isCardOut: boolean): OpenItem['solids']['parts'] {
    const { can, lidHolder, card, size, cardSize: { width, height } } = this
    const boxes = canBoxes(size)
    const seam = size.thickness - SEAM_MM
    return [
      ...(isOpen
        ? boxes.flatMap(([low, high]) => [part(can, low, [seam, high[1], high[2]]), part(lidHolder, [seam, low[1], low[2]], high)])
        : boxes.map(([low, high]) => part(can, low, high))),
      // On the reel, the card is inside of the can.
      ...(isCardOut ? [part(card, [-width / 2, -height / 2, -0.4], [width / 2, height / 2, 0])] : []),
    ]
  }

  /** How far the can goes back from its origin, with its rotation of now. The can is a cylinder around its own X. */
  reach(thick: number, wide: number, axis = new Vector3(), middle = new Vector3()): number {
    const { can: { rotation }, size } = this
    const radius = (size.depth / 2) * wide
    const along = axis.set(1, 0, 0).applyEuler(rotation).z
    const center = middle.set(0, radius, -radius).applyEuler(rotation).z
    return radius * Math.sqrt(Math.max(0, 1 - along ** 2)) - center - Math.min(0, along * size.thickness * thick)
  }

  /** A sharper image replaces the picture at once. An item without a picture keeps its label until the reader takes it again (P-119). */
  coversChanged(): boolean {
    const { item, picture, isOther, parts: { motor } } = this
    this.isOther = false
    if (isOther) {
      motor.redraw()
      return true
    }
    if (!item || !picture || this.own !== undefined || (!picture.image && !motor.isHurried)) return false
    const image = this.covers.imageOf(item)
    // The light table has a larger image of the same picture.
    if (!image || (picture.image && image.naturalWidth <= picture.image.naturalWidth)) return false
    picture.paint(image)
    this.showPart()
    this.onPicture()
    motor.redraw()
    return true
  }

  /** @returns `false` when no word on the picture has one of these letters */
  lettersChanged(hasNew: HasNewLetter): boolean {
    return this.picture?.lettersChanged(hasNew) ?? false
  }

  clear() {
    this.item = null
    this.own = undefined
    this.isOther = false
    this.note.clear()
    this.plate.clear()
    this.notePlaces = ''
    this.materials.poster.value = null
    this.picture?.dispose()
    this.picture = null
  }

  dispose() {
    this.clear()
    this.text.forget()
    for (const mesh of this.later) mesh.geometry.dispose()
    for (const { mesh } of [this.base, this.lid, this.sticker, this.number]) mesh.dispose()
  }
}

type Corner = readonly [number, number, number]
/** A box for the check of the collisions. */
export const part = (object: Group, low: Corner, high: Corner): OpenItem['solids']['parts'][number] => ({ object, low: [...low], high: [...high] })

/** A solid thing in front of the reader. */
export function solidPiece(geometry: BufferGeometry, material: Material, castsShadow = true): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = castsShadow
  mesh.receiveShadow = true
  mesh.renderOrder = DRAW_ORDER.openBook
  return mesh
}

/** The card is above the lip of the can until it is beside it. */
export function cardLift(kind: keyof typeof CARD_LIFT, rise: number, across: number): number {
  const { mm, until } = CARD_LIFT[kind]
  return rise * mm * (1 - smooth(until, 1, across))
}
