import type { BookView } from 'art-library-client'
import { Group, type Mesh } from 'three'
import type { CoverShelf } from '../books/CoverShelf.ts'
import type { ItemField } from '../books/ItemField.ts'
import type { ItemParts, OpenItem } from '../books/itemKind.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import type { CanMaterials } from '../materials/itemMaterials.ts'
import { HandCan } from './HandCan.ts'
import { OpenCan } from './OpenCan.ts'
import { OpenCase } from './OpenCase.ts'

/** The film can or the travel case in front of the reader. Only one of them is out, and both use the same parts of a can. */
export class OpenFilmItem implements OpenItem {
  readonly group = new Group()
  readonly later: readonly Mesh[]
  readonly readingPlace = null
  private readonly hand: HandCan
  private readonly can: OpenCan
  private readonly case: OpenCase
  private now: OpenCan | OpenCase

  constructor(parts: ItemParts, own: CanMaterials, atlas: SpineAtlas, covers: CoverShelf, field: ItemField) {
    this.hand = new HandCan(parts, own, covers)
    this.can = new OpenCan(parts, own, atlas, covers, field, this.hand)
    this.case = new OpenCase(parts, own, atlas, covers, field, this.hand)
    this.now = this.can
    this.later = [...this.can.later, ...this.case.later]
    this.group.add(this.can.group, this.case.group)
    this.hand.note.onChange = this.hand.plate.onChange = () => { this.now.onChange() }
    this.hand.note.onBack = this.hand.plate.onRest = () => { this.now.onPartBack() }
  }

  get series() {
    return this.case.series
  }

  set onRead(listener: OpenItem['onRead']) {
    this.can.onRead = this.case.onRead = listener
  }

  set onReturned(listener: OpenItem['onReturned']) {
    this.can.onReturned = this.case.onReturned = listener
  }

  set onChange(listener: OpenItem['onChange']) {
    this.can.onChange = this.case.onChange = listener
  }

  get note() { return this.hand.note }
  get plate() { return this.hand.plate }
  get progress() { return this.now.progress }
  get awayId() { return this.now.awayId }
  get openAngle() { return this.now.openAngle }
  get isShut() { return this.now.isShut }
  get hasInk() { return this.now.hasInk }
  get hasText() { return this.now.hasText }
  get solids() { return this.now.solids }

  open(item: BookView) {
    this.now = item.case ? this.case : this.can
    this.now.open(item)
  }

  readonly place = () => { this.now.place() }
  close() { this.now.close() }
  pullRibbon() { this.now.pullRibbon() }
  coversChanged() { this.now.coversChanged() }
  lettersChanged() { this.now.lettersChanged() }
  paintInk = (pages: HTMLElement, ratio: number) => { this.now.paintInk(pages, ratio) }
  setLayer = (layer: HTMLElement | null) => { this.now.setLayer(layer) }
  setCovered = (isCovered: boolean, isNoteCovered: boolean) => { this.now.setCovered(isCovered, isNoteCovered) }
  showText = (ratio: number) => { this.now.showText(ratio) }

  dispose() {
    this.can.dispose()
    this.case.dispose()
    this.hand.dispose()
  }
}
