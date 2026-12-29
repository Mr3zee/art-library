import { Group } from 'three'
import { createItemMaterials } from '../materials/itemMaterials.ts'
import { createItems } from './createItems.ts'
import { FoldedNote } from './FoldedNote.ts'
import type { ItemKind, ItemParts, OpenItem } from './itemKind.ts'

const nothing = () => undefined

/** Nobody can take an item from an empty shelf, so nothing ever comes in front of the reader. */
class NothingInHand implements OpenItem {
  readonly group = new Group()
  readonly note: FoldedNote
  readonly later = []
  onRead: OpenItem['onRead'] = nothing
  onReturned: OpenItem['onReturned'] = nothing
  onChange: OpenItem['onChange'] = nothing
  readonly openAngle = 0
  readonly readingPlace = null
  readonly isShut = true
  readonly hasInk = false
  readonly hasText = false
  readonly progress = 0
  readonly awayId = null
  readonly solids: OpenItem['solids'] = { book: null, parts: [] }
  readonly open = noItem
  readonly close = nothing
  readonly place = nothing
  readonly pullRibbon = nothing
  readonly paintInk = nothing
  readonly setLayer = nothing
  readonly setCovered = nothing
  readonly showText = nothing
  readonly coversChanged = nothing
  readonly lettersChanged = nothing
  readonly dispose = nothing

  constructor({ materials, motor }: ItemParts) {
    this.note = new FoldedNote(materials, motor)
  }
}

function noItem(): never {
  throw new Error('This room has no items yet, so its library must be empty.')
}

/** The kind of a room whose items don't exist yet. It has no parts and no positions, so its description must keep the shelves empty. */
export const noItems: ItemKind = {
  name: 'no items yet',
  opensAs: 'book',
  canOpen: () => true,
  sizeOf: noItem,
  weightOf: noItem,
  restOf: noItem,
  positionsOf: () => ({ standing: null, lying: null, 'face-out': null }),
  stack: null,
  ribbon: null,
  canLean: false,
  parts: [],
  boxesOf: noItem,
  marksOf: noItem,
  edge: { widest: 0, sizeOf: noItem, plan: noItem, clear: nothing, paint: noItem, forget: nothing },
  front: { width: 128, height: 128, drawTitle: noItem },
  sounds: { lift: 'lift', land: 'thud', plunge: 'plunge' },
  describe: noItem,
  describeRow: (name) => name ?? '',
  createMaterials: createItemMaterials,
  create: (parts) => createItems(noItems, parts, () => new NothingInHand(parts)),
}
