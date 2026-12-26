import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3 } from 'three'

/** The thickness of the felt. */
export const FELT_MM = 0.8
/** The outer side of the hood on the bell, from its neck to its brim, as points of [radius, height]. The lowest part covers the clapper. */
const COVER = [[3.7, -4.1], [6, -4.7], [8.4, -6.1], [10.5, -9.4], [12.5, -15.2], [13.9, -19.7], [15.6, -23.8], [18, -26.8], [19.8, -30], [20.5, -33.4], [20.6, -37.2]] as const
/** The parts of the way that stay on the shoulder of the bell when the hood is up. */
const SHOULDER = 0.2
/** The radius of the brim when the hood is down. */
const BRIM = 1.5
const [ALONG, ROLL, AROUND] = [20, 20, 56]
/** One picture of the cloth on the felt, in millimeters. */
const CLOTH_MM = 44

const cover = new CatmullRomCurve3(COVER.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal')
const LENGTH = cover.getLength()

/** The roll at the lower end of the hood: the felt that isn't down yet is in it. */
export function rollAt(share: number) {
  const reach = SHOULDER + (1 - SHOULDER) * share
  const radius = Math.sqrt(BRIM ** 2 + (FELT_MM * LENGTH * (1 - reach)) / Math.PI)
  const end = cover.getPointAt(reach)
  const way = cover.getTangentAt(reach)
  // To the left of the way down is the side away from the bell.
  const out = new Vector3(-way.y, way.x, 0)
  return { reach, radius, out, way, middle: end.clone().addScaledVector(out, radius - FELT_MM) }
}

/**
 * A hood of felt on a bell. It never leaves the bell: when the bell may ring, the hood is a thick roll around the shoulder. It rolls down over the
 * bell and the clapper, as a person rolls down a sleeve. The origin is the top of the bell.
 */
export class RolledHood {
  readonly geometry = new BufferGeometry()
  private readonly positions: BufferAttribute
  private readonly normals: BufferAttribute
  private readonly uv: BufferAttribute

  constructor() {
    const rows = ALONG + ROLL + 2
    const count = rows * (AROUND + 1)
    this.positions = new BufferAttribute(new Float32Array(count * 3), 3)
    this.normals = new BufferAttribute(new Float32Array(count * 3), 3)
    this.uv = new BufferAttribute(new Float32Array(count * 2), 2)
    const indices: number[] = []
    for (let row = 0; row < rows; row++) {
      for (let step = 0; step <= AROUND; step++) {
        const here = row * (AROUND + 1) + step
        if (row + 1 === rows || step === AROUND) continue
        const below = here + AROUND + 1
        indices.push(here, below, here + 1, here + 1, below, below + 1)
      }
    }
    this.geometry.setAttribute('position', this.positions)
    this.geometry.setAttribute('normal', this.normals)
    this.geometry.setAttribute('uv', this.uv)
    this.geometry.setIndex(indices)
    this.set(0)
  }

  /** @param share 0 is the roll on the shoulder, and 1 is the hood over the complete bell */
  set(share: number) {
    const { reach, radius, out, way, middle } = rollAt(share)
    const profile: { x: number; y: number; outX: number; outY: number; soft: number; along: number }[] = []
    for (let step = 0; step <= ALONG; step++) {
      const at = (reach * step) / ALONG
      const { x, y } = cover.getPointAt(at)
      const tangent = cover.getTangentAt(at)
      // The felt has a rolled edge at the neck too.
      profile.push({ x: step === 0 ? x - FELT_MM : x, y, outX: -tangent.y, outY: tangent.x, soft: at, along: at * LENGTH })
    }
    // Around the roll: from the side of the bell over the lower side and out to the top, where it meets the hood again.
    for (let step = 0; step <= ROLL; step++) {
      const angle = Math.PI * (1 - (step / ROLL) * 1.94)
      const [a, b] = [Math.cos(angle), Math.sin(angle)]
      const outX = out.x * a - way.x * b
      const outY = out.y * a - way.y * b
      profile.push({ x: middle.x + outX * radius, y: middle.y + outY * radius, outX, outY, soft: reach, along: reach * LENGTH + (step / ROLL) * 1.94 * Math.PI * radius })
    }
    profile.forEach(({ x, y, outX, outY, soft, along }, row) => {
      for (let step = 0; step <= AROUND; step++) {
        const angle = (step / AROUND) * Math.PI * 2
        // Soft felt never lies flat: it has a few shallow folds.
        const fold = soft * (0.62 * Math.sin(angle * 5 + y * 0.09) + 0.36 * Math.sin(angle * 9 - y * 0.15 + 1.3))
        const lean = soft * (0.62 * 5 * Math.cos(angle * 5 + y * 0.09) + 0.36 * 9 * Math.cos(angle * 9 - y * 0.15 + 1.3))
        const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
        const here = row * (AROUND + 1) + step
        this.positions.setXYZ(here, (x + fold) * sin, y, (x + fold) * cos)
        this.uv.setXY(here, (step / AROUND) * 3, along / CLOTH_MM)
        const side = -lean / Math.max(1, x)
        const length = Math.hypot(outX, outY, side) || 1
        this.normals.setXYZ(here, (outX * sin + side * cos) / length, outY / length, (outX * cos - side * sin) / length)
      }
    })
    this.positions.needsUpdate = true
    this.normals.needsUpdate = true
    this.uv.needsUpdate = true
    this.geometry.computeBoundingSphere()
    this.geometry.computeBoundingBox()
  }
}
