import { BufferAttribute, BufferGeometry, Euler, IcosahedronGeometry, Matrix4, Mesh, Quaternion, Vector3, type Material } from 'three'

/** So many crumbs are on the paper at the same time. A crumb that fell off comes back as a new one. */
const MOST = 40
/** The length and the radius of a crumb in millimeters. The hand rolls them, so they are long. */
const SIZE = { long: 0.54, round: 0.22 }
/** The rubber pushes a new crumb so far, in millimeters and seconds. */
const PUSH = { least: 1.2, more: 3.4, time: 0.16 }
/** A crumb lies on the paper for this time. When the rubber goes away, the last ones let go one after the other. In seconds. */
const LIES = { least: 0.5, more: 0.9 }
const LAST = 0.24
/** The paper stands, so a crumb falls along it, in millimeters for one second in the second. It rolls and comes a little off the paper. */
const FALL = 1900
const OFF_PAPER = { most: 5, speed: 22 }

interface Crumb {
  /** The place on the window in CSS pixels where the rubber made it. */
  x: number
  y: number
  /** The way that the rubber pushes it, in millimeters. */
  pushX: number
  pushY: number
  born: number
  /** It lets go of the paper at this time. */
  falls: number
  size: number
  turn: Euler
  spin: number
}

/** The grains that the rubber leaves. Each one has its own time and its own way, and all of them are one mesh. */
export class RubberCrumbs {
  readonly mesh: Mesh
  private readonly form: { position: Float32Array; normal: Float32Array; count: number }
  private crumbs: Crumb[] = []
  private time = 0
  private made = 0
  private readonly matrix = new Matrix4()
  private readonly point = new Vector3()

  constructor(material: Material) {
    const ball = new IcosahedronGeometry(1, 1)
    this.form = { position: ball.getAttribute('position').array as Float32Array, normal: new Float32Array(ball.getAttribute('position').array), count: ball.getAttribute('position').count }
    ball.dispose()
    const geometry = new BufferGeometry()
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(MOST * this.form.count * size), size))
    this.mesh = new Mesh(geometry, material)
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  get isEmpty(): boolean {
    return this.crumbs.length === 0
  }

  /** @param side the direction in which the rubber goes, -1 or 1. The crumb stays behind it. */
  add(x: number, y: number, side: number) {
    if (this.crumbs.length >= MOST) return
    const seed = this.made++
    const push = PUSH.least + PUSH.more * random(seed, 1)
    const angle = (random(seed, 2) - 0.5) * 2.2
    this.crumbs.push({
      x, y, pushX: -side * push * Math.cos(angle), pushY: push * Math.sin(angle) + 0.8,
      born: this.time,
      falls: this.time + LIES.least + LIES.more * random(seed, 3),
      size: 0.65 + 0.7 * random(seed, 4),
      turn: new Euler((random(seed, 5) - 0.5) * 0.5, (random(seed, 6) - 0.5) * 0.4, random(seed, 7) * Math.PI),
      spin: (random(seed, 8) - 0.5) * 26,
    })
  }

  /** The rubber is away, so nothing holds the last crumbs. */
  letGo() {
    this.crumbs.forEach((crumb, index) => {
      crumb.falls = Math.min(crumb.falls, this.time + LAST * random(index, 9))
    })
  }

  clear() {
    this.crumbs = []
    this.mesh.visible = false
  }

  /**
   * One frame.
   *
   * @param unit CSS pixels for one millimeter of the mesh, whose origin is the upper left corner of the window
   * @param end the lower edge of the window
   */
  step(seconds: number, unit: number, end: number) {
    this.time += seconds
    this.crumbs = this.crumbs.filter((crumb) => crumb.y + this.fallOf(crumb) * unit < end + 10)
    this.draw(unit)
  }

  private fallOf({ falls }: Crumb): number {
    return (FALL * Math.max(0, this.time - falls) ** 2) / 2
  }

  private draw(unit: number) {
    const { crumbs, form, mesh, matrix, point } = this
    mesh.visible = crumbs.length > 0
    if (!mesh.visible) return
    const [position, normal, tint] = ['position', 'normal', 'tint'].map((name) => mesh.geometry.getAttribute(name))
    if (!position || !normal || !tint) return
    const turn = new Quaternion()
    for (let index = 0; index < MOST; index++) {
      // A free place has no size, and it lies in the first crumb, so the changed part of the picture stays small.
      const crumb = crumbs[index] ?? crumbs[0]
      if (!crumb) return
      const size = index < crumbs.length ? crumb.size : 0
      const pushed = 1 - (1 - Math.min(1, (this.time - crumb.born) / PUSH.time)) ** 3
      const free = Math.max(0, this.time - crumb.falls)
      const off = Math.min(OFF_PAPER.most, free * OFF_PAPER.speed)
      turn.setFromEuler(crumb.turn).premultiply(new Quaternion().setFromAxisAngle(AXIS, crumb.spin * free))
      matrix.compose(
        point.set(crumb.x / unit + crumb.pushX * pushed, -(crumb.y / unit + crumb.pushY * pushed + this.fallOf(crumb)), SIZE.round * crumb.size + off),
        turn, new Vector3(SIZE.long, SIZE.round, SIZE.round).multiplyScalar(size),
      )
      for (let at = 0; at < form.count; at++) {
        const [target, from] = [index * form.count + at, at * 3]
        point.fromArray(form.position, from).applyMatrix4(matrix)
        position.setXYZ(target, point.x, point.y, point.z)
        point.fromArray(form.normal, from)
        point.set(point.x / SIZE.long, point.y / SIZE.round, point.z / SIZE.round).normalize().applyQuaternion(turn)
        normal.setXYZ(target, point.x, point.y, point.z)
        tint.setX(target, 0.8 + 0.35 * random(index, 10))
      }
    }
    for (const each of [position, normal, tint]) each.needsUpdate = true
  }
}

const AXIS = new Vector3(0.8, 0.6, 0)

/** Always the same number from 0 to 1 for a crumb, so each run has the same picture. */
function random(index: number, seed: number): number {
  const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453
  return value - Math.floor(value)
}
