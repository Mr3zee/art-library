import { BufferAttribute, BufferGeometry, CatmullRomCurve3, LatheGeometry, MathUtils, Matrix4, TubeGeometry, Vector2, Vector3 } from 'three'
import { SolidBuilder } from './SolidBuilder.ts'

/** The panels of the cap are a little full between their seams, in parts of the radius. They go only outward, so the bell doesn't come through them. */
const FULL = 0.075
const PANELS = 5
/** The outline of the cap over the bell of `bellForm.ts`, in the size of that bell. The felt lies on the dome and on the button. */
const OUTLINE = [
  [21.8, 0.9], [23, 0.6], [24.4, 1.9], [24.8, 3.8], [23.8, 5.8], [22, 6.4], [22.2, 8], [21.4, 11.4], [18.8, 15.6], [14.4, 19.8], [9.8, 22.8],
  [7.2, 25], [6.3, 27.6], [6.4, 30], [6.1, 31.8], [5.3, 33.4], [3.9, 34.6], [2, 35.2], [0, 35.4],
] as const
/** The parts around the cap. Each seam is on one of their lines. */
const ROUND = 80
/** The height of the brim over the foot of the bell, in millimeters. */
const ON_BELL = 2.65
/** The brim goes over the button, so the cap doesn't touch the bell on its way. */
const LIFT = 29

const smooth = MathUtils.smoothstep

/**
 * The place of the cap on its way. The felt is thick and pressed into its form, so the cap keeps this form, also without the bell in it.
 *
 * @param cover 0 beside the bell, and 1 on the bell
 */
export function capPose(cover: number) {
  const down = smooth(cover, 0.75, 1)
  return {
    /** The part of the way to the bell. */
    way: smooth(cover, 0.25, 0.75),
    y: LIFT * smooth(cover, 0, 0.3) * (1 - down) + ON_BELL * down,
  }
}

/** The angle of a seam. One is at the front, a little to the left. */
const seamAt = (panel: number) => Math.PI / 2 + ((5 / ROUND) * Math.PI * 2) + (panel / PANELS) * Math.PI * 2

/** The place on the cap at an angle, for a point of its outline. */
function placeOn(r: number, y: number, angle: number): Vector3 {
  // The brim stays round, so the panels start above it. On the button, the felt is tight.
  const share = Math.min(1, Math.max(0, (y - 6.4) / 6)) * (1 - 0.85 * smooth(y, 19, 27))
  const full = 1 + FULL * share * Math.sqrt(Math.abs(Math.sin(((angle - seamAt(0)) * PANELS) / 2)))
  return new Vector3(r * full * Math.cos(angle), y, r * full * Math.sin(angle))
}

/** The felt has no corners, so the outline is a smooth curve. */
const outline = () => new CatmullRomCurve3(OUTLINE.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal').getPoints((OUTLINE.length - 1) * 2)

/** A cap from five panels of thick felt, with a rolled brim. */
export function feltCap(): BufferGeometry {
  const line = outline()
  const geometry = new LatheGeometry(line.map(({ x, y }) => new Vector2(Math.max(0, x), y)), ROUND)
  // The picture of the felt starts and ends on one line. The reader is in front, so this line is at the back.
  geometry.rotateY(Math.PI)
  const position = geometry.getAttribute('position')
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    const place = placeOn(Math.hypot(x, z), y, Math.atan2(z, x))
    position.setXYZ(index, place.x, place.y, place.z)
  }
  geometry.computeVertexNormals()
  // The fibers have the size of the ones in the drawer.
  const long = line.map((point, index) => (index === 0 ? 0 : point.distanceTo(line[index - 1] ?? point)))
  const lengths = long.map((_, index) => long.slice(0, index + 1).reduce((sum, each) => sum + each, 0))
  const around = Math.round((2 * Math.PI * 22) / FELT_TILE)
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * around, (lengths[index % line.length] ?? 0) / FELT_TILE)
  return geometry
}

/** The thick thread that holds the cap together: short stitches over each seam, and stitches around the brim. */
export function capStitches(): BufferGeometry {
  const thread = new SolidBuilder()
  const stitch = (points: readonly Vector3[], radius: number) => {
    thread.add(new TubeGeometry(new CatmullRomCurve3([...points]), 8, radius, 6), new Matrix4(), 0.74)
  }
  const line = outline().filter(({ y }, index) => index > 10 && y < 24)
  const step = 2.9
  for (let panel = 0; panel < PANELS; panel++) {
    const seam = seamAt(panel)
    let way = 1.6
    let next = way
    for (let index = 1; index < line.length; index++) {
      const [from, to] = [line[index - 1] ?? new Vector3(), line[index] ?? new Vector3()]
      const length = from.distanceTo(to)
      for (; next <= way + length; next += step) {
        const { x: r, y } = from.clone().lerp(to, (next - way) / length)
        const half = 1.35 / r
        // The ends of a stitch go into the felt.
        stitch([[-half, -0.35], [-half * 0.7, 0.2], [0, 0.42], [half * 0.7, 0.2], [half, -0.35]].map(([turn = 0, out = 0]) => placeOn(r, y + turn * r * 0.35, seam + turn).multiplyScalar(1 + out / r)), 0.33)
      }
      way += length
    }
  }
  const brim = 36
  for (let index = 0; index < brim; index++) {
    const angle = (index / brim) * Math.PI * 2
    stitch([[22.3, 6.1], [23.2, 6.4], [24.2, 5.75], [24.95, 4.2], [24.8, 2.6], [24.1, 1.2], [23.2, 0.4]].map(([r = 0, y = 0], part) => placeOn(r, y, angle + part * 0.012)), 0.31)
  }
  return thread.build()
}

/** The dark line where a round thing lies on the felt, for `footShade`. It is dark below the thing and ends softly beside it. @param soft the width of its edge */
export function roundShade(radius: number, soft: number): BufferGeometry {
  const parts = 32
  const [positions, uvs, indices]: [number[], number[], number[]] = [[0, 0, 0], [0.5, 0.5], []]
  for (let part = 0; part < parts; part++) {
    const angle = (part / parts) * Math.PI * 2
    for (const [away, dark] of [[radius, 0.5], [radius + soft, 1]] as const) {
      positions.push(Math.cos(angle) * away, 0, Math.sin(angle) * away)
      uvs.push(0.5, dark)
    }
    const [inner, next] = [1 + part * 2, 1 + ((part + 1) % parts) * 2]
    indices.push(0, next, inner, inner, next, inner + 1, inner + 1, next, next + 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}

/** The picture of the felt covers a square of this size, in millimeters. All felt of the desk has it: the drawer and the key boards. */
export const FELT_TILE = 15

/** Gives the points of a flat felt the size of its fibers. */
export function layFelt(geometry: BufferGeometry, across: 'y' | 'z'): BufferGeometry {
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / FELT_TILE, (across === 'y' ? position.getY(index) : position.getZ(index)) / FELT_TILE)
  return geometry
}

/** The lining of a drawer. `y` is its upper side. */
export function buildFeltSheet({ x, y, z, width, depth }: { x: number; y: number; z: number; width: number; depth: number }): BufferGeometry {
  const felt = new SolidBuilder()
  felt.block({ x, y: y - 1.1, z, width, height: 1.1, depth, bevel: 0.3, grain: 'x', seed: 5 })
  return layFelt(felt.build(), 'z')
}
