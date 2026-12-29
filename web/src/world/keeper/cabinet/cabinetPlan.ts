import { KEY } from '../keyForm.ts'
import type { NearPlace } from '../nearPlace.ts'

/**
 * The key cabinet, in millimeters. The point on the desk top below the middle of its front is the origin: X goes to the right, Y up, and Z to the reader.
 * The key board stands in front of the cabinet and hides everything below `foot`, so the cabinet has a base as high as the one of the signal box.
 */
export const CABINET = { x: -667, z: -108, width: 134, foot: 86, height: 214, depth: 60 } as const
/** The space for the keys. `back` is the front of the felt, and the keys go down behind the sill. */
export const INSIDE = { half: 58, low: 90, sill: 96, high: 203, back: -30 } as const

/** The three hooks, from the left to the right. The ring of a key hangs on the arm. */
export const HOOKS = { IN_USE: -35.5, COPY: 0, NEXT: 35.5 } as const
export type HookName = keyof typeof HOOKS
export const HOOK = { y: 186.5, arm: 0.85, out: 6.5 } as const
/** The middle of a key on its hook. */
export const HANG = { y: HOOK.y + HOOK.arm - KEY.ring.hole - KEY.ring.y, z: INSIDE.back + KEY.thickHalf + 1 } as const
/** The base has a slot below the hooks, behind the sill. A key on its way goes through it. `key` is the middle of a key that is in the base, with its tag. */
export const SLOT = { back: -23, front: -11, half: 59, key: 61 } as const
/** A key goes so far up from its hook, and then so far to the reader: before it goes down into the slot, or before the hand takes the copy past the cornice. */
export const LIFT = { up: 3, fromSlot: 9, fromHand: 44 } as const
/** The paper label above a hook. */
export const LABEL = { y: 191.4, width: 34, height: 7.6 } as const
/** The paper tag with the ID of a key. It hangs below the key on a twine. Its three lines have two, two, and three groups of the ID, so no group is alone. */
export const TAG = { width: 42, height: 22, below: 4, lines: 3 } as const

/** The door closes the front. Its hinges are at the right side, so the open door doesn't come between the reader and the signal box. */
export const DOOR = { hinge: CABINET.width / 2, low: CABINET.foot + 0.6, high: CABINET.height - 7.4, thick: 6, rim: 8, glass: 134, open: 2.8 } as const
/** The folded document of the library is behind the panel of the door, below the glass. */
export const SHEET = { width: 92, height: 38, low: 6 } as const
/** The letters. From near, they have at least 12 px in the lowest window. */
export const LETTER = 5.2
/** The reader sees the cabinet and its open door beside it. */
export const NEAR_CABINET: NearPlace = { lookAt: { x: CABINET.x + 60, y: (CABINET.foot + CABINET.height) / 2, z: CABINET.z }, width: 264, height: CABINET.height - CABINET.foot, out: 50 }
