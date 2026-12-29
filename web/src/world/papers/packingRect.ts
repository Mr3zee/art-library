import { tokens } from '../../design/design.ts'
import { VEIL_Z } from '../depths.ts'
import { LENS } from '../CameraRig.ts'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import { SLIP } from '../objects/trolleyForm.ts'
import { slipHome, TROLLEY, type TrolleyPlace } from '../objects/trolleyPlan.ts'
import { drawnOut } from './drawnOut.ts'
import type { ScreenPose } from './Papers.ts'
import type { Rect } from './rect.ts'
import { SLIP_Z } from './slipRect.ts'

/** The packing slip on the window, in CSS pixels. */
const WIDTH = 330
/** One typed line. */
const LINE = 19.5
const HIGHEST = (WIDTH * SLIP.height) / SLIP.width
/** CSS pixels for one unit of the 3D sheet. */
export const PACKING_UNIT = WIDTH / SLIP.width
/** The slip has so much air above the books. */
const FREE_MM = 3
/** Nothing hangs over the way of the slip, so it tilts a little above the high back and comes. */
const FORWARD_MM = 60

/** The slip lies above the deck, so the reader still sees the books and the label. It is only as high as its words. @param trolley the trolley on the window @param around the height of the title, the words at the foot, and the edges @param lines the typed lines below the title */
export function packingRect(width: number, height: number, trolley: Rect, around: number, lines: number): Rect & { rows: number; row: number } {
  // The list ends with a whole line. The reader scrolls to the other ones.
  const rows = Math.min(Math.floor((HIGHEST - around) / LINE), lines)
  const high = around + rows * LINE
  const margin = tokens['size.near-margin']
  const wide = Math.min(WIDTH, width - 2 * margin)
  const middle = trolley.left + trolley.width / 2
  return {
    left: Math.max(margin, Math.min(width - wide - margin, middle - wide / 2)),
    top: Math.max(margin, Math.min(height - high - margin, trolley.top - high * 0.7)),
    width: wide,
    height: high,
    rows,
    row: LINE,
  }
}

/** The distance of the eye from the plane z = 0. */
const eyeDistance = ({ height, scale }: Framing) => height / scale / 2 / LENS

/** The depth in front of the reader where the slip has the width of its slot, so it has one size on its whole way. See `stripDepth`. */
export const packingDepth = (framing: Framing): number => Math.max(SLIP_Z, eyeDistance(framing) * (1 - (TROLLEY.pocket.width * framing.scale) / WIDTH))

/** Millimeters of the room for one CSS pixel of a thing at this depth. */
const millimetersAt = (engine: Engine, z: number) => (engine.pointAt(1, 0, z).x - engine.pointAt(0, 0, z).x) / window.innerWidth

/** The part of the full sheet that a slip of this height uses. */
export const slipShareOf = ({ height }: Pick<Rect, 'height'>) => height / PACKING_UNIT / SLIP.height

/**
 * The size of the slip in its slot, in millimeters for one unit of its sheet. It comes from the framing and not from the camera, because the camera gets its
 * place only after the first frame.
 */
export const slipScaleOf = (framing: Framing) => (PACKING_UNIT / framing.scale) * (1 - packingDepth(framing) / eyeDistance(framing))

/** The slip stands in its slot at the back of the deck. @param booksTop the highest book in front of it */
export function inSlot(engine: Engine, place: TrolleyPlace, rect: Rect, nearZ: number, booksTop: number): ScreenPose {
  const there = millimetersAt(engine, nearZ)
  const height = rect.height * there
  const from = slipHome(place, height)
  const over = Math.max(place.top + TROLLEY.sheet.high + TROLLEY.sheet.tube, booksTop) + FREE_MM
  const drawn = { height, from, over, under: { y: over + FORWARD_MM, z: from.z + FORWARD_MM }, free: VEIL_Z, eye: engine.rig.camera.position, hasBack: true }
  const home = engine.project(from.x, from.y, from.z)
  const scale = there / millimetersAt(engine, from.z)
  return {
    x: home.x,
    y: home.y,
    scale,
    angle: 0,
    z: from.z,
    behind: {
      way: (value, to) => {
        const pose = drawnOut({ ...drawn, to: { ...engine.pointAt(to.x / window.innerWidth, to.y / window.innerHeight, nearZ), z: nearZ } }, value)
        const at = engine.project(pose.x, pose.y, pose.z)
        return { x: at.x, y: at.y, z: pose.z, scale: at.scale * there, tilt: pose.tilt }
      },
      end: engine.project(from.x, place.top, from.z).y,
    },
  }
}
