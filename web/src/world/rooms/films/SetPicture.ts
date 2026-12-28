import { CanvasTexture, SRGBColorSpace } from 'three'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import { tokens } from '../../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../../design/fonts.ts'
import { directionOf } from '../../books/textFit.ts'
import { fitName, NAME, placeLines } from './nameFit.ts'
import type { TextSheet } from '../../objects/TextSheet.ts'
import { placeGuests, type GuestPlace } from './guestPlaces.ts'
import type { PictureRect } from './PartsMesh.ts'
import { TAPE } from './paints.ts'
import { CASES, type CaseColor } from './rowLooks.ts'

const { cartridge } = colors
/** The plain colors of the picture. A piece without words shows the middle of one of them. */
export const SWATCHES = {
  ...cartridge.cases, you: cartridge.pale, new: cartridge.pale, sent: cartridge.pale, mailer: cartridge.mailer, paper: cartridge.label, grayPaper: cartridge.grayLabel, band: cartridge.band, noBand: cartridge.noBand,
  letter: cartridge.letter, letterRecess: cartridge.letterRecess, wrap: cartridge.wrap,
  glass: colors.tube.glass, ring: cartridge.ring, hand: colors.hand, dark: colors.black, lampOff: cartridge.lampOff, lampOn: cartridge.lampOn,
} as const
export type Swatch = keyof typeof SWATCHES
const SWATCH_NAMES = Object.keys(SWATCHES) as Swatch[]

/** All in millimeters: the picture has a place for each name, the two plates, the reel, and the colors. */
const GAP = 1
const COLUMNS = 3
const SWATCH_MM = 5
/** A strip that goes from the gray of a letter to the color of a friend. */
const FADE = { width: 11, height: 1.5 } as const
/** The parts of the picture that get the light of paper by night: the labels, and the small lamp when it is on. */
const LIT: ReadonlySet<Swatch> = new Set(['paper', 'grayPaper', 'wrap', 'lampOn', 'glass', 'lampOff'])
/** All other parts are paint, tape, and film. The shader knows them by this opacity, see `isPaperOpaque`. */
const PAINT_ALPHA = 0.8
/** The two tapes have the same size, see `friendsSetForms.ts`. */
export const PLATE = { friends: { width: 42, height: 6 }, letters: { width: 42, height: 6 } } as const
/** The film behind the window of a cartridge. */
const FILM = { width: 9.2, height: 5.4 } as const
const REEL_MM = 26

export interface NameText {
  text: string
  /** A sent request is in pencil until the friend accepts it. */
  isPencil: boolean
  /** The library of the friend isn't available. */
  isGray: boolean
  /** The printed word on the band of a letter. */
  isLetter: boolean
}

/** Everything that is printed on the set and its cartridges, in one picture. A new name paints only its own place. */
export class SetPicture {
  readonly texture: CanvasTexture
  private readonly context: CanvasRenderingContext2D | null
  private readonly size: { width: number; height: number }
  /** The part of the picture above the guest, in millimeters. */
  private readonly ownHeight: number
  private readonly names: number
  /** The places of the guest's papers, in their order. */
  readonly guestRects: readonly PictureRect[]

  /**
   * @param density pixels for one millimeter
   * @param guest the words of another thing. They keep their pixels
   */
  constructor(names: number, density: number, guest: TextSheet | null) {
    this.names = names
    this.size = { width: COLUMNS * (NAME.width + GAP), height: Math.ceil(names / COLUMNS) * (NAME.height + GAP) + PLATE.friends.height + GAP + REEL_MM + GAP + 2 * (SWATCH_MM + GAP) + FADE.height + GAP }
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(this.size.width * density)
    this.ownHeight = this.size.height
    const ownHeight = Math.ceil(this.ownHeight * density)
    const { places, width, height } = placeGuests(guest, canvas.width)
    canvas.width = width
    canvas.height = ownHeight + height
    this.size = { width: canvas.width / density, height: canvas.height / density }
    this.context = canvas.getContext('2d')
    this.guestRects = this.paintGuest(guest, places, ownHeight)
    this.context?.scale(density, density)
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 8
    this.paintSwatches()
    this.paintFades()
    this.paintReel()
    this.paintFilm()
  }

  /** @returns the places of the papers in this picture */
  private paintGuest(guest: TextSheet | null, places: readonly GuestPlace[], top: number): PictureRect[] {
    const { context } = this
    if (!guest || !context) return []
    const { width, height } = context.canvas
    return places.map(({ from, to, paper }) => {
      context.drawImage(guest.canvas, from.x, from.y, from.width, from.height, to.x, top + to.y, from.width, from.height)
      return [(to.x + paper.x) / width, 1 - (top + to.y + paper.y + paper.height) / height, paper.width / width, paper.height / height]
    })
  }

  private rectOf(x: number, y: number, width: number, height: number): PictureRect {
    return [x / this.size.width, 1 - (y + height) / this.size.height, width / this.size.width, height / this.size.height]
  }

  private get platesY(): number {
    return Math.ceil(this.names / COLUMNS) * (NAME.height + GAP)
  }

  private placeOfName(index: number) {
    return { x: (index % COLUMNS) * (NAME.width + GAP), y: Math.floor(index / COLUMNS) * (NAME.height + GAP), ...NAME }
  }

  nameRect(index: number): PictureRect {
    const { x, y } = this.placeOfName(index)
    return this.rectOf(x, y, NAME.width, NAME.height)
  }

  plateRect(name: keyof typeof PLATE): PictureRect {
    return this.rectOf(name === 'friends' ? 0 : PLATE.friends.width + GAP, this.platesY, PLATE[name].width, PLATE[name].height)
  }

  get reelRect(): PictureRect {
    return this.rectOf(0, this.platesY + PLATE.friends.height + GAP, REEL_MM, REEL_MM)
  }

  get filmRect(): PictureRect {
    return this.rectOf(REEL_MM + GAP, this.platesY + PLATE.friends.height + GAP, FILM.width, FILM.height)
  }

  /** A strip of developed film goes up behind the window, with its two rows of holes. The light falls through a hole, so it is pale. */
  private paintFilm() {
    const { context } = this
    if (!context) return
    const [left, top] = [REEL_MM + GAP, this.platesY + PLATE.friends.height + GAP]
    context.save()
    context.beginPath()
    context.rect(left - GAP / 2, top - GAP / 2, FILM.width + GAP, FILM.height + GAP)
    context.clip()
    context.fillStyle = colors.film
    context.fillRect(left - GAP, top - GAP, FILM.width + 2 * GAP, FILM.height + 2 * GAP)
    context.fillStyle = colors.stock
    for (const y of [-1.5, 2.1]) context.fillRect(left + 2.3, top + y, FILM.width - 4.6, 3)
    context.fillStyle = cartridge.noBand
    for (const x of [0.6, FILM.width - 1.6]) for (const y of [0.35, 2.15, 3.95]) context.fillRect(left + x, top + y, 1, 1.1)
    context.restore()
    this.markPaint({ x: left, y: top, ...FILM })
  }

  /** This part of the picture isn't paper. */
  private markPaint({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
    const { context } = this
    if (!context) return
    context.save()
    context.globalCompositeOperation = 'destination-out'
    context.globalAlpha = 1 - PAINT_ALPHA
    context.fillRect(x - GAP / 2, y - GAP / 2, width + GAP, height + GAP)
    context.restore()
  }

  /** The middle of a color, so no edge of it comes onto a piece. */
  swatchRect(name: Swatch): PictureRect {
    const { x, y } = this.placeOfSwatch(name)
    return this.rectOf(x + SWATCH_MM / 2, y + SWATCH_MM / 2, 0, 0)
  }

  private placeOfSwatch(name: Swatch) {
    const index = SWATCH_NAMES.indexOf(name)
    const across = Math.floor(this.size.width / (SWATCH_MM + GAP))
    return { x: (index % across) * (SWATCH_MM + GAP), y: this.platesY + PLATE.friends.height + GAP + REEL_MM + GAP + Math.floor(index / across) * (SWATCH_MM + GAP) }
  }

  private placeOfFade(color: CaseColor) {
    return { x: CASES.indexOf(color) * (FADE.width + GAP) + GAP, y: this.ownHeight - FADE.height - GAP, ...FADE }
  }

  /** @param share 0 for the gray case of a letter, and 1 for the color of the friend that it becomes */
  fadeRect(color: CaseColor, share: number): PictureRect {
    const { x, y, width, height } = this.placeOfFade(color)
    return this.rectOf(x + width * share, y + height / 2, 0, 0)
  }

  private paintFades() {
    const { context } = this
    if (!context) return
    for (const color of CASES) {
      const place = this.placeOfFade(color)
      const fade = context.createLinearGradient(place.x, 0, place.x + place.width, 0)
      fade.addColorStop(0, SWATCHES.letter)
      fade.addColorStop(1, SWATCHES[color])
      context.fillStyle = fade
      context.fillRect(place.x - GAP / 2, place.y - GAP / 2, place.width + GAP, place.height + GAP)
      this.markPaint(place)
    }
  }

  private paintSwatches() {
    const { context } = this
    if (!context) return
    for (const name of SWATCH_NAMES) {
      const { x, y } = this.placeOfSwatch(name)
      context.fillStyle = SWATCHES[name]
      context.fillRect(x, y, SWATCH_MM, SWATCH_MM)
      if (!LIT.has(name)) this.markPaint({ x, y, width: SWATCH_MM, height: SWATCH_MM })
    }
  }

  /** The reel behind the round window: a pale disc of metal with three holes, and the edge of the wound film around it. Its holes show that it turns. */
  private paintReel() {
    const { context } = this
    if (!context) return
    const [x, y] = [REEL_MM / 2, this.platesY + PLATE.friends.height + GAP + REEL_MM / 2]
    const disc = (color: string, radius: number, away = 0, angle = 0) => {
      context.fillStyle = color
      context.beginPath()
      context.arc(x + Math.cos(angle) * away, y + Math.sin(angle) * away, radius, 0, 2 * Math.PI)
      context.fill()
    }
    disc(colors.film, REEL_MM / 2)
    disc(cartridge.reel, REEL_MM * 0.4)
    for (const third of [0, 1, 2]) disc(colors.film, REEL_MM * 0.115, REEL_MM * 0.23, ((third * 2 + 0.5) * Math.PI) / 3)
    disc(colors.black, REEL_MM * 0.05)
    this.markPaint({ x: x - REEL_MM / 2, y: y - REEL_MM / 2, width: REEL_MM, height: REEL_MM })
  }

  private setFont(size: number) {
    const family = tokens['font.label']
    if (this.context) this.context.font = `600 ${String(size)}px "${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
  }

  private paint({ x, y, width, height }: { x: number; y: number; width: number; height: number }, ground: string, draw: (context: CanvasRenderingContext2D) => void) {
    const { context } = this
    if (!context) return
    context.save()
    context.beginPath()
    context.rect(x - GAP / 2, y - GAP / 2, width + GAP, height + GAP)
    context.clip()
    context.fillStyle = ground
    context.fillRect(x - GAP / 2, y - GAP / 2, width + GAP, height + GAP)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.translate(x + width / 2, y + height / 2)
    draw(context)
    context.restore()
    this.texture.needsUpdate = true
  }

  writeName(index: number, { text, isPencil, isGray, isLetter }: NameText) {
    this.paint(this.placeOfName(index), isLetter ? cartridge.wrap : isGray ? cartridge.grayLabel : cartridge.label, (context) => {
      // Browsers round the widths of small letters, so the measure has a large size.
      this.setFont(100)
      const fitted = fitName(text, (part) => context.measureText(part).width / 100)
      this.setFont(fitted.size)
      context.direction = directionOf(text)
      context.fillStyle = isPencil ? cartridge.pencil : cartridge.ink
      const places = placeLines(fitted)
      for (const [line, words] of fitted.lines.entries()) context.fillText(words, 0, (places[line] ?? 0) + fitted.size * 0.05)
    })
  }

  writePlate(name: keyof typeof PLATE, text: string) {
    const { width, height } = PLATE[name]
    const place = { x: name === 'friends' ? 0 : PLATE.friends.width + GAP, y: this.platesY, width, height }
    this.paint(place, TAPE.ground, (context) => {
      this.setFont(height * 0.9)
      const share = Math.min(1, (width - 3) / Math.max(1, context.measureText(text).width))
      this.setFont(height * 0.9 * share)
      context.direction = directionOf(text)
      context.fillStyle = TAPE.ink
      context.fillText(text, 0, height * 0.04)
    })
    this.markPaint(place)
  }

  dispose() {
    this.texture.dispose()
  }
}
