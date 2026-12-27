import { BufferAttribute, BufferGeometry } from 'three'

/** A drum behind the window of a counter. Its axis runs along x. */
export interface DrumForm {
  /** The middle of the axis. */
  x: number
  y: number
  z: number
  radius: number
  /** The angle from the middle of the window to its upper and to its lower edge. One number has exactly this window. */
  half: number
}

type Rect = readonly [number, number, number, number]

/** The parts of the round of one number. */
const PARTS = 10
/** The drum is dark where it goes behind the edges of its window. */
const EDGE_TINT = 0.5

/** The visible part of a drum with one number under the other. Between two shelves, a part of both numbers is in the window. */
export class NumberDrum {
  readonly geometry = new BufferGeometry()
  private readonly form: DrumForm

  /** @param width the width of the papers on the drum */
  constructor(form: DrumForm, width: number) {
    this.form = form
    const points = 2 * 2 * (PARTS + 1)
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 1], ['pictureRect', 4]] as const) this.geometry.setAttribute(name, new BufferAttribute(new Float32Array(points * size), size))
    const position = this.geometry.getAttribute('position')
    for (let point = 0; point < points; point++) position.setX(point, form.x + (point % 2 === 0 ? -width / 2 : width / 2))
    this.geometry.setIndex([0, 1].flatMap((paper) => Array.from({ length: PARTS }, (_, part) => {
      const from = (paper * (PARTS + 1) + part) * 2
      return [from, from + 1, from + 3, from, from + 3, from + 2]
    }).flat()))
    this.turn(0, () => [0, 0, 0, 0])
  }

  /**
   * @param place the number in the window. A fraction is the way to the next one, which comes from below
   * @param rectOf the picture of a number, from 0
   */
  turn(place: number, rectOf: (number: number) => Rect) {
    const { form: { y, z, radius, half }, geometry } = this
    const [position, normal, uv, tint, rect] = ['position', 'normal', 'uv', 'tint', 'pictureRect'].map((name) => geometry.getAttribute(name) as BufferAttribute) as [BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute, BufferAttribute]
    const first = Math.floor(place)
    for (const paper of [0, 1]) {
      const middle = (place - first - paper) * 2 * half
      const picture = rectOf(first + paper)
      for (let part = 0; part <= PARTS; part++) {
        // The window cuts the paper, and the picture ends at the same place.
        const angle = Math.max(-half, Math.min(half, middle + ((part / PARTS) * 2 - 1) * half))
        const share = (angle - middle + half) / (2 * half)
        for (const side of [0, 1]) {
          const point = (paper * (PARTS + 1) + part) * 2 + side
          position.setY(point, y + Math.sin(angle) * radius)
          position.setZ(point, z + Math.cos(angle) * radius)
          normal.setXYZ(point, 0, Math.sin(angle), Math.cos(angle))
          uv.setXY(point, side, share)
          tint.setX(point, 1 - (1 - EDGE_TINT) * Math.abs(angle / half) ** 4)
          rect.setXYZW(point, ...picture)
        }
      }
    }
    for (const attribute of [position, normal, uv, tint, rect]) attribute.needsUpdate = true
  }
}
