import { TAG, TAG_FRONT } from './tagForm.ts'

/** The ring has a tag for each old label that a library can keep. */
export const RING_TAGS = 10

/**
 * The hook and the ring in millimeters. The origin is the middle of the wire of the hook, where the ring rests. `out` is the distance to the wall: all tags
 * hang in front of the rail of the wall, which is 17.4 mm deep.
 */
export const RING = { hook: 1.5, radius: 10, wire: 1.1, out: 33 } as const
export const RING_MIDDLE = RING.hook + RING.wire - RING.radius
/** The loops lie on the wire at its lowest place. */
export const RING_LOW = RING_MIDDLE - RING.radius
export const STRING_MM = 0.35
/** The shortest loops, from the wire of the ring to the eyelet: of the card with the question, and of the first name in front of it. */
const LOOP = { question: 8, name: 16.5 } as const
/** The complete strip is visible below the tag in front of it, and the tag has room for a strip that bends on its way into the slits. */
export const STEP_MM = 16.2
/** From one tag to the next one behind it: the card, the strip in its slits, and the string. */
const PITCH_MM = 1.5
const FIRST_Z = 4

/**
 * The card with the words of the question. It is behind all other tags, wider and taller, so the reader sees its sides beside them. With one label on the
 * ring, its eyelet and its loop are visible above the name. The lowest `visible` millimeters are below all names. The camera can look down at the ring, and
 * then the lowest tag covers a little more of the card, so there is a free part above the words.
 */
export const QUESTION = { width: 110, height: 94.5, visible: 50, words: 44 } as const

/** What a tag carries: the strip of a shelf, nothing, or only its stub is on the ring because the reader tore it off. */
export type TagState = 'label' | 'blank' | 'stub'

export interface TagPlace {
  /** The middle of the eyelet, from the origin of the ring. */
  x: number
  y: number
  /** The front of the card. */
  z: number
}

/**
 * The places of the tags. No tag passes another one: the loops are too short for it, so each tag keeps its number on the ring. Only the length of a loop
 * changes. A tag without a name goes up behind the last name in front of it.
 *
 * @param tags from the front to the back
 */
export function planTags(tags: readonly TagState[]): { places: TagPlace[]; question: TagPlace; bottom: number } {
  // A blank tag at the front would cover the first name, so that name hangs one step lower.
  let low = -1
  const places = tags.map((state, index) => {
    if (state === 'label' || (state === 'blank' && low < 0)) low++
    return { x: jitterOf(index), y: RING_LOW - LOOP.name - Math.max(0, low) * STEP_MM, z: FIRST_Z - index * PITCH_MM }
  })
  const last = RING_LOW - LOOP.name - Math.max(0, low) * STEP_MM + TAG.eye - TAG.height
  const bottom = last - QUESTION.visible
  return { places, question: { x: jitterOf(tags.length), y: bottom + QUESTION.height - TAG.eye, z: FIRST_Z - tags.length * PITCH_MM }, bottom }
}

/** Things that a hand hung up are never exactly in one line. */
const jitterOf = (index: number) => [0, 0.7, -0.6, 0.3, -0.9, 0.8, -0.2, 0.5, -0.7, 0.2, 0][index % 11] ?? 0

/** The deepest part of the ring with all its tags is so far in front of the wall. */
export const LEAST_AIR_MM = RING.out + FIRST_Z - RING_TAGS * PITCH_MM - TAG.thickness

if (LOOP.name - LOOP.question < TAG.eye + TAG.eyelet) throw new Error('The first name covers the eyelet of the question.')
if (PITCH_MM < TAG.thickness + TAG_FRONT) throw new Error('The tags of the ring are too near to each other.')

/** The part of the wall that the reader sees near the ring, in millimeters from the origin of the ring. */
export interface NearView {
  /** CSS pixels for one millimeter at the tags. */
  scale: number
  /** The height of the middle of the window, for a look at the lowest name with the question, and at the hook. */
  low: number
  high: number
}

/** The words of the question need this size of the tag: they have 11 pixels and more. */
const LEAST_SCALE = 2.65
const MOST_SCALE = 3.4
/** The screw plate of the hook is so far above the ring. */
const ABOVE = 9

/**
 * The view of the ring. It shows everything if the window has the space, and otherwise the camera goes down and up along the tags.
 *
 * @param bottom the lower end of all tags, see `planTags`
 */
export function planNearView(bottom: number, screen: { width: number; height: number }, margin: number): NearView {
  const free = { width: screen.width - 2 * margin, height: screen.height - 2 * margin }
  const widest = free.width / (QUESTION.width + 2)
  const scale = Math.min(MOST_SCALE, widest, Math.max(LEAST_SCALE, free.height / (ABOVE - bottom)))
  const half = free.height / scale / 2
  const [low, high] = [bottom + half, ABOVE - half]
  // With enough space, the ring and its tags are in the middle.
  return low >= high ? { scale, low: (low + high) / 2, high: (low + high) / 2 } : { scale, low, high }
}

/** The tallest book in the crate: its upper edge above the floor, and its place in front of the shelves, see `CrateObject`. */
const CRATED = { top: 271, z: 61 }
/** The camera looks down at most this steep, as into the drawer of the desk. */
const STEEPEST = 0.43

/**
 * How far the camera is above the middle of the view, so a full crate doesn't cover the lowest tag.
 *
 * @param distance from the camera to the tags @param z the depth of the tags @param middle the middle of the view @param bottom the lowest place of all tags, both above the floor
 */
export function riseOver(distance: number, z: number, middle: number, bottom: number): number {
  const share = (distance + z - CRATED.z) / distance
  const camera = (CRATED.top - bottom * share) / (1 - share)
  return Math.max(0, Math.min(STEEPEST * distance, camera - middle))
}

/** The middle of the view for a tag at this height, between the two ends. */
export const viewOn = (view: NearView, y: number) => Math.max(view.low, Math.min(view.high, y))
