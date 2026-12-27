import { BufferAttribute, BufferGeometry, CatmullRomCurve3, LatheGeometry, MathUtils, Matrix4, TubeGeometry, Vector2, Vector3 } from 'three'
import { hash } from '../../design/noise.ts'
import { SolidBuilder } from './SolidBuilder.ts'

/** The outline of the cap over the bell of `bellForm.ts`, in the size of that bell: a rolled edge and one round dome, which is high enough for the button. */
const OUTLINE = [
  [21.8, 1], [22.8, 0.5], [24.2, 1.4], [24.9, 3.2], [24.4, 5.2], [22.9, 6.4], [22.7, 8.2], [22.4, 12], [21.6, 16.5], [20.1, 21], [17.7, 25],
  [14.4, 28.4], [10.4, 31.2], [6, 33.3], [2.8, 34.2], [0, 34.45],
] as const
/** The parts around the cap. */
const ROUND = 80
/** The seam goes over the cap from one side to the other. It is turned so far to the reader. */
const SEAM = -1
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

/** The felt has no corners, so the outline is a smooth curve. */
const outline = () => new CatmullRomCurve3(OUTLINE.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal').getPoints((OUTLINE.length - 1) * 2)

/** A cap of thick felt with a rolled edge. It has the form of the bell. */
export function feltCap(): BufferGeometry {
  const line = outline()
  const geometry = new LatheGeometry(line.map(({ x, y }) => new Vector2(Math.max(0, x), y)), ROUND)
  // The picture of the felt starts and ends on one line. The reader is in front, so this line is at the back.
  geometry.rotateY(Math.PI)
  // The fibers have the size of the ones in the drawer.
  const long = line.map((point, index) => (index === 0 ? 0 : point.distanceTo(line[index - 1] ?? point)))
  const lengths = long.map((_, index) => long.slice(0, index + 1).reduce((sum, each) => sum + each, 0))
  const around = Math.round((2 * Math.PI * 22) / FELT_TILE)
  const uv = geometry.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, uv.getX(index) * around, (lengths[index % line.length] ?? 0) / FELT_TILE)
  return geometry
}

/** The seam between the two halves of the cap: a low welt, and short stitches of a thread that has the color of the felt. */
export function capSeam(): BufferGeometry {
  const thread = new SolidBuilder()
  const add = (points: readonly Vector3[], parts: number, radius: number) => {
    thread.add(new TubeGeometry(new CatmullRomCurve3([...points], false, 'centripetal'), parts, radius, 6), new Matrix4())
  }
  const half = outline().filter(({ y }, index) => index > 10 && y > 6.4)
  // From the edge at one side over the top to the edge at the other side.
  const over = [...half, ...half.slice(0, -1).reverse().map(({ x, y }) => new Vector3(-x, y, 0))]
  const way = new CatmullRomCurve3(over, false, 'centripetal')
  const place = (at: number, side: number, out: number) => {
    const [point, along] = [way.getPointAt(at), way.getTangentAt(at)]
    return new Vector3(point.x - along.y * -out, point.y + along.x * -out, side).applyAxisAngle(new Vector3(0, 1, 0), SEAM)
  }
  const [steps, stitches] = [90, 26]
  add(Array.from({ length: steps + 1 }, (_, index) => place(index / steps, 0, -0.12)), steps, 0.42)
  for (let index = 0; index < stitches; index++) {
    const at = (index + 0.5) / stitches
    add([[-1.4, -0.3], [-0.9, 0.12], [0, 0.32], [0.9, 0.12], [1.4, -0.3]].map(([side = 0, out = 0]) => place(at, side, out)), 8, 0.26)
  }
  return thread.build()
}

/** Short fibers stand out of the felt in all directions, so its surface is matte, and its outline is soft. */
const FIBERS = { count: 1500, long: 1.1, wide: 0.1, out: 0.32 }
export function capFibers(): BufferGeometry {
  const way = new CatmullRomCurve3(OUTLINE.slice(1).map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal')
  const { count, long, wide, out } = FIBERS
  const [positions, normals, tints, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  for (let fiber = 0; fiber < count; fiber++) {
    const [first, second, third, fourth] = [hash(fiber, 1, 71), hash(fiber, 2, 71), hash(fiber, 3, 71), hash(fiber, 4, 71)] as const
    // More fibers are where the cap is wide.
    const at = 1 - Math.sqrt(first)
    const [point, along] = [way.getPointAt(at), way.getTangentAt(at)]
    const turn = new Matrix4().makeRotationY(second * Math.PI * 2)
    const normal = new Vector3(along.y, -along.x, 0)
    const lie = along.clone().multiplyScalar(Math.cos(third * Math.PI * 2)).add(new Vector3(0, 0, Math.sin(third * Math.PI * 2)))
    const side = lie.clone().cross(normal).multiplyScalar(wide / 2)
    const root = point.clone().addScaledVector(normal, -0.05)
    const tip = root.clone().addScaledVector(lie, long * (0.5 + 0.5 * fourth)).addScaledVector(normal, out * (0.4 + fourth))
    const start = positions.length / 3
    for (const corner of [root.clone().add(side), root.clone().sub(side), tip]) positions.push(...corner.applyMatrix4(turn).toArray())
    const out3 = normal.clone().applyMatrix4(turn).toArray()
    for (let corner = 0; corner < 3; corner++) normals.push(...out3)
    tints.push(...[0, 0, 0].map(() => 0.85 + 0.75 * fourth))
    // The reader sees a fiber from both sides.
    indices.push(start, start + 1, start + 2, start, start + 2, start + 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((positions.length / 3) * 2).fill(0.5), 2))
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(tints), 1))
  geometry.setIndex(indices)
  return geometry
}

/**
 * The shadow of the cap on the bell below it, for `footShade`: a skin around the bell in the size of `bellForm.ts`. `shadeBell` moves the shadow.
 */
export function bellSkin(): BufferGeometry {
  const line = [[24.2, 1.4], [23.7, 2.6], [21.9, 3.7], [21.9, 6], [21.8, 7], [21.4, 8], [20.7, 11], [19.2, 14.5], [16.6, 18.2], [13, 21.5], [8.6, 24], [4.5, 25.2], [3.6, 26.2], [2, 26.3], [2, 29], [4, 29.6], [5.1, 30.6], [5.3, 31.8], [4.7, 33.3], [3, 34.4], [0, 35]] as const
  return new LatheGeometry(line.map(([r, y]) => new Vector2(r, y)), 40)
}

/** @param edge the height of the lower edge of the cap above the foot of the bell. @param aside its distance from the bell, both in the size of the bell */
export function shadeBell(skin: BufferGeometry, edge: number, aside: number) {
  const [position, uv] = [skin.getAttribute('position'), skin.getAttribute('uv')]
  const over = 1 - smooth(aside, 4, 34)
  for (let index = 0; index < position.count; index++) {
    const below = edge - position.getY(index)
    // The shadow is dark near the edge of the cap, and it ends softly lower on the bell. The cap hides the part above its edge.
    const dark = below < 0 ? 0 : over * (1 - smooth(below, 0, 30))
    uv.setXY(index, 0.5, 1 - 0.42 * dark)
  }
  uv.needsUpdate = true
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
