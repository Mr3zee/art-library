import type { BufferGeometry } from 'three'
import { loft, ribbonAlong } from './forms.ts'

/** The half of the receiver, as a line in its middle. It rises from an ear piece, turns over a round shoulder, and goes on in a flat arch. The unit is a millimeter. */
const LINE = { cap: 45, low: 37.9, shoulder: 20, turn: (75 * Math.PI) / 180 } as const
/** The radius of the arch between the two shoulders. */
const ARCH = (LINE.cap - LINE.shoulder + LINE.shoulder * Math.cos(LINE.turn)) / Math.cos(LINE.turn)
/** The radius of the receiver at an ear piece and at its handle, and its size to the reader at the ear piece, as a part of its width. */
const THICK = { cap: 16.1, handle: 8.2, flat: 0.72 } as const
/** The gap above the lid of an ear piece: the body gets to its full width on this way. */
const LIP = { height: 0.9, inset: 0.8 } as const
/** From the wall. */
const DEEP = { cap: 43, handle: 46 } as const

const smooth = (share: number) => share * share * (3 - 2 * share)

/** The middle of the receiver at a place from 0 at the left ear piece to 1 in the middle of the arch, and its half width and half depth there. */
function sectionAt(place: number) {
  const onShoulder = Math.min(1, place * 1.5)
  const angle = onShoulder * LINE.turn
  const wide = THICK.handle + (THICK.cap - THICK.handle) * (0.5 + Math.cos(onShoulder * Math.PI) / 2)
  const lip = Math.min(1, (LINE.shoulder * Math.sin(angle)) / LIP.height)
  const half = wide - LIP.inset * (1 - Math.sqrt(lip * (2 - lip)))
  const [flat, z] = [THICK.flat + (1 - THICK.flat) * smooth(onShoulder), DEEP.cap + (DEEP.handle - DEEP.cap) * smooth(onShoulder)]
  if (place <= 2 / 3) return { x: -LINE.cap + LINE.shoulder * (1 - Math.cos(angle)), y: LINE.low + LINE.shoulder * Math.sin(angle), turn: Math.PI / 2 - angle, half, flat, z }
  // The arch starts with the direction of the shoulder and is level in the middle.
  const rest = (1 - (place - 2 / 3) * 3) * (Math.PI / 2 - LINE.turn)
  const end = LINE.low + LINE.shoulder * Math.sin(LINE.turn)
  return { x: -ARCH * Math.sin(rest), y: end + ARCH * (Math.cos(rest) - Math.sin(LINE.turn)), turn: rest, half, flat, z }
}

/** The handle and the bodies of the two ear pieces: one casting, so no edge is between them. Its shadow needs fewer steps. */
export function receiverBody({ steps: count, around: columns } = { steps: 34, around: 40 }): BufferGeometry {
  const steps = [0, 0.004, 0.012, 0.026, ...Array.from({ length: count }, (_, step) => 0.05 + (step / count) * 0.95)]
  const places = [...steps, 1, ...steps.toReversed().map((place) => 2 - place)]
  return loft(places, columns, (place, around) => {
    const isRight = place > 1
    const { x, y, turn, half, flat, z } = sectionAt(isRight ? 2 - place : place)
    const angle = around * Math.PI * 2
    const across = Math.cos(angle) * half
    const left = x - Math.sin(turn) * across
    return [isRight ? -left : left, y + Math.cos(turn) * across, z + Math.sin(angle) * half * flat]
  })
}

/** Where the receiver lies in its two hooks: from the middle of the phone, the height of its lower side, and the slope of the handle there. */
const HOOK_X = 26
const slope = Math.asin(HOOK_X / ARCH)
const middle = LINE.low + LINE.shoulder * Math.sin(LINE.turn) + ARCH * (Math.cos(slope) - Math.sin(LINE.turn))
export const HOOK = { x: HOOK_X, slope, y: middle, low: middle - THICK.handle, z: DEEP.handle, width: 10 } as const
/** The radius of the two corners at the end of a hook. */
const ROUND = 4.6
const SHEET = { thick: 1.5, gap: 0.12, up: (68 * Math.PI) / 180 } as const

/** A hook of bent sheet from the case, under the handle, and up in front of it. Its origin is the middle of the handle, and X is the way to the reader. @param back the way to the case */
export function hookStrip(back: number): BufferGeometry {
  const reach = THICK.handle + SHEET.gap + SHEET.thick / 2
  const curl = Array.from({ length: 17 }, (_, step) => {
    const angle = (step / 16) * SHEET.up
    return { x: Math.sin(angle) * reach, y: -Math.cos(angle) * reach, alongX: Math.cos(angle), alongY: Math.sin(angle) }
  })
  const [endX, endY] = [Math.sin(SHEET.up) * reach, -Math.cos(SHEET.up) * reach]
  // The end bends away from the handle, so a hand finds the way in.
  const bend = 3.4
  const out = Array.from({ length: 12 }, (_, step) => {
    const angle = SHEET.up - ((step + 1) / 12) * 0.9
    const [centerX, centerY] = [endX + Math.sin(SHEET.up) * bend, endY - Math.cos(SHEET.up) * bend]
    return { x: centerX - Math.sin(angle) * bend, y: centerY + Math.cos(angle) * bend, alongX: Math.cos(angle), alongY: Math.sin(angle) }
  })
  // The free end is round.
  const strip = [{ x: -back, y: -reach, alongX: 1, alongY: 0 }, ...curl, ...out]
  const ways = strip.map((_, index) => strip.slice(index + 1).reduce((sum, { x, y }, step) => sum + Math.hypot(x - (strip[index + step]?.x ?? x), y - (strip[index + step]?.y ?? y)), 0))
  const half = HOOK.width / 2
  return ribbonAlong(strip, (part) => {
    const from = Math.min(ROUND, ways[part] ?? 0)
    return 2 * (half - ROUND + Math.sqrt(ROUND ** 2 - (ROUND - from) ** 2))
  }, SHEET.thick)
}

/** The bell in the phone shakes the receiver: it rocks from one hook to the other one, and each time it is lower, until it lies still. */
export const ROCK = { tilt: 0.078, swings: 7, seconds: 1.1, grows: 0.24 } as const

/** @returns the angle of the receiver so long after the start of the ring. The first swings get larger, so nothing jumps. */
export function rockAfter(seconds: number): number {
  const way = seconds / ROCK.seconds
  if (way <= 0 || way >= 1) return 0
  return ROCK.tilt * smooth(Math.min(1, way / ROCK.grows)) * (1 - way) ** 1.5 * Math.sin(way * ROCK.swings * Math.PI * 2)
}

/** How high the middle of the receiver is above the hooks at an angle: one end always lies in its hook. */
export const liftOf = (angle: number): number => Math.abs(Math.sin(angle)) * HOOK.x
