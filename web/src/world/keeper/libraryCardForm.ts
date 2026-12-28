import type { BufferGeometry } from 'three'
import { smooth } from '../books/pose.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { BOX } from './box/boxPlan.ts'
import { CLOTH } from './box/clothForm.ts'
import { ARM_TOP } from './signForm.ts'

/**
 * The card with the facts of the library. It stands in the groove of a small block of oak, behind the sign "New readers". The middle of its lower edge is
 * at `x`, `foot`, and `z`, and it leans back. The sign turns in front of it, and the card is lower than the sign.
 */
export const LIBRARY_CARD = { x: -1060, z: -175, foot: 4, width: 92, height: 54, lean: 0.12 } as const
const GROOVE = { front: 3, back: -2.4 } as const
const BLOCK = { half: 34, front: 5, back: 6, height: 7, floor: 3.8 } as const

/** The block with the groove. The point on the desk top below the lower edge of the card is the origin. */
export function buildCardBlock(): BufferGeometry {
  const wood = new SolidBuilder()
  const { half, front, back, height, floor } = BLOCK
  wood.block({ x: -half, y: 0, z: GROOVE.back - back, width: 2 * half, height: floor, depth: GROOVE.front - GROOVE.back + front + back, bevel: 0.6, grain: 'x', seed: 951 })
  wood.block({ x: 0.4 - half, y: floor - 0.4, z: GROOVE.front, width: 2 * half - 0.8, height: height - floor + 0.4, depth: front - 0.4, bevel: 0.8, grain: 'x', seed: 952 })
  wood.block({ x: 0.4 - half, y: floor - 0.4, z: GROOVE.back - back + 0.4, width: 2 * half - 0.8, height: height - floor + 1.4, depth: back - 0.4, bevel: 0.8, grain: 'x', seed: 953 })
  return wood.build()
}

/** The middle of a card on its way, in millimeters of the desk top, and the angle of its upper edge toward the reader. */
export interface CardSpot {
  x: number
  y: number
  z: number
  tilt: number
}

/** The place of the card in its block. */
export function cardAtHome(): CardSpot {
  const { x, z, foot, height, lean } = LIBRARY_CARD
  return { x, y: foot + (Math.cos(lean) * height) / 2, z: z - (Math.sin(lean) * height) / 2, tilt: -lean }
}

/** The free space between the card and the things that it passes. */
const AIR = 7
/** The folds of the cloth over the signal box go out so far. */
const FOLDS = 4
/** Between the sign and the signal box is no space for the card. So it goes over the arm of the sign, at the left of the box with its cloth. The ledger is lower. */
const CLEAR = { x: BOX.x - CLOTH.half - FOLDS - AIR - LIBRARY_CARD.width / 2, y: ARM_TOP + AIR + LIBRARY_CARD.height / 2 } as const
/** The parts of the way: along the groove away from the box, up behind the sign, over its arm to the front, across the desk in front of the box, and then to its height in the hand. */
const PARTS = { aside: 0.12, up: [0.02, 0.42], over: [0.34, 0.87], across: [0.48, 0.92], near: 0.7 } as const

/** @param value from 0 in the block to 1 in the hand @param to the place in the hand */
export function cardOnWay(value: number, to: { x: number; y: number; z: number }): CardSpot {
  const home = cardAtHome()
  const [up, aside, over, across, near] = [smooth(...PARTS.up, value), smooth(0, PARTS.aside, value), smooth(...PARTS.over, value), smooth(...PARTS.across, value), smooth(PARTS.near, 1, value)]
  const mix = (from: number, end: number, share: number) => from + (end - from) * share
  return {
    x: mix(mix(home.x, CLEAR.x, aside), to.x, across),
    y: mix(mix(home.y, CLEAR.y, up), to.y, near),
    z: mix(home.z, to.z, over),
    tilt: mix(home.tilt, 0, up),
  }
}
