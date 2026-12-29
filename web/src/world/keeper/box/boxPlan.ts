import { unitOfPlace, type NearPlace } from '../nearPlace.ts'

/**
 * The signal box "Other libraries", in millimeters. The point on the desk top below the middle of its brass face is the origin: X goes to the right, Y up,
 * and Z to the reader. The closed ledger lies in front of the box and hides everything below `foot`, so the box stands on a base, and all that the reader
 * uses is on the face above it.
 */
export const BOX = { x: -884, z: -108, width: 256, foot: 86, height: 214, depth: 84 } as const
/** The brass face between the wooden bars. */
export const FACE = { left: -118, right: 118, low: 96, high: 205, thick: 2 } as const
/** The middle of what the reader looks at from near. */
export const LOOK_AT = { x: BOX.x, y: (BOX.foot + BOX.height) / 2, z: BOX.z } as const
/** The guard of the lever stands so far out of the box. */
const GUARD_OUT = 44
export const NEAR_BOX: NearPlace = { lookAt: LOOK_AT, width: BOX.width, height: BOX.height - BOX.foot, out: GUARD_OUT }

export const LEVER_MODES = ['OFF', 'ALLOWLIST', 'OPEN'] as const
export type LeverMode = (typeof LEVER_MODES)[number]

/**
 * The lever turns around an axis inside of the box, and its knob is in front of the slot. `step` is the angle from one position to the next one, and
 * `words` is the left end of the engraved words.
 */
export const LEVER = { x: -105, y: 150, axis: -46, long: 74, step: 0.4, slot: { width: 7, low: 126, high: 174 }, words: -89 } as const
/** The height of the knob. */
export const knobAt = (at: number): number => LEVER.y + Math.sin((at - 1) * LEVER.step) * LEVER.long
/** The place of the lever for a mode that the app doesn't know. */
const BETWEEN = 0.5
/** Halfway to its new position, the lever waits for the second motion. */
export function goalOfLever(mode: LeverMode | null, offered: LeverMode | null): number {
  if (mode === null) return BETWEEN
  const from = LEVER_MODES.indexOf(mode)
  return offered === null ? from : (from + LEVER_MODES.indexOf(offered)) / 2
}
/** The position that the lever has on its way from the bottom to the top, one step from `mode`. The lever stops at each position. */
export function modeBeside(mode: LeverMode, step: 1 | -1): LeverMode | null {
  return LEVER_MODES[LEVER_MODES.indexOf(mode) + step] ?? null
}

/** The ten lamps in the order of `SignalBoxView.test.lamps`, from the left to the right, in two rows. */
export const LAMPS = { columns: 5, first: -51, step: 27.4, rows: [191, 143.5], lens: 7.2, bezel: 9.4 } as const
/** Below each lens is a window with a flap, and then the engraved word. The places are from the middle of the lens down. */
export const WINDOW = { top: 11.4, width: 25, height: 11 } as const
export const WORD_BELOW = 29
export function placeOfLamp(index: number): { x: number; y: number } {
  return { x: LAMPS.first + (index % LAMPS.columns) * LAMPS.step, y: LAMPS.rows[Math.floor(index / LAMPS.columns)] ?? LAMPS.rows[0] }
}

/** The crank, and the small wheel that turns while the server works. */
export const CRANK = { x: 97, y: 134, disc: 17, arm: 12.5, word: 108 } as const
export const WHEEL = { x: 97, y: 181, radius: 12.5 } as const
/** The papers that hang out of the box, from the left to the right: "Block and allow", the printed strip, and "Known libraries". */
export const PAPERS = ['RULES', 'STRIP', 'KNOWN'] as const
export type BoxPaperName = (typeof PAPERS)[number]
export type Slot = Readonly<Record<'x' | 'width', number>>
/** Each paper has a slot in the lower band of the face. */
export const SLOTS: Readonly<Record<BoxPaperName, Slot>> = { RULES: { x: -66.5, width: 62 }, STRIP: { x: 2, width: 62 }, KNOWN: { x: 57.5, width: 38 } }
export const SLOT = { y: 102.5, height: 2.6 } as const

/** The words on the face are engraved in this size. In the lowest window, it has 12 px from near. */
export const LETTER = 5.1

/** CSS pixels for one millimeter of the face, when the box fills the window. */
export const unitFromNear = (screen: { width: number; height: number }): number => unitOfPlace(NEAR_BOX, screen)

/** A rectangle of the face on the window, in CSS pixels. The middle of the window is `LOOK_AT`. */
export function onFace({ left, right, low, high }: { left: number; right: number; low: number; high: number }, screen: { width: number; height: number }) {
  const unit = unitFromNear(screen)
  return { left: screen.width / 2 + left * unit, top: screen.height / 2 - (high - LOOK_AT.y) * unit, width: (right - left) * unit, height: (high - low) * unit }
}
