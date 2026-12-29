import { BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, RingGeometry, type Material } from 'three'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { tokens } from '../../design/design.ts'
import { setItemReach } from '../books/ItemInstances.ts'
import { createCardRibbon } from '../books/bookGeometry.ts'
import { smooth } from '../books/pose.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { Materials } from '../materials/materials.ts'
import { at, points } from '../objects/parts.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { SOLID } from '../solidMarks.ts'
import type { Motor } from '../springs.ts'

export interface Strip {
  /** The upper left corner of its place, with the middle of the card as the origin, and Y goes up. */
  x: number
  y: number
  length: number
  color: string
  /** The user cut the ribbon off: it is short, it lies loose on the card, and its end has open threads. */
  isCut?: boolean
  /** The needle sews this ribbon on, or its three stitches are still there. */
  isSewn?: boolean
}

/** The own ribbons, the built-in ones, and the cut ones with their threads. */
const MOST = 160
/** A cut ribbon in millimeters: how far it lies from its place, and its length in parts of a whole one. */
const CUT = { aside: 2.6, length: 0.62, thread: 0.32 }
/** The open threads: the place along the edge from 0 to 1, the length in millimeters, and the angle in radians. */
const THREADS = [[0.1, 1.5, 0.16], [0.32, 2.3, -0.1], [0.55, 1.8, 0.07], [0.76, 2.5, -0.13], [0.93, 1.4, -0.2]] as const
/** The sewing in seconds: the ribbon comes to its place, the needle makes the stitches, and it goes behind the card. */
const SEW = { join: 0.45, stitch: 0.42, leave: 0.4, count: 3 }
const SEW_SECONDS = SEW.join + SEW.count * SEW.stitch + SEW.leave
const STITCH_X = 2.2
const NEEDLE = 15
/** The needle and a fallen ribbon are behind the card or out of the window here. */
const BEHIND_Z = -9
const FALL = { gravity: 900, seconds: 0.9, turn: 2.2 }
/** `FREE` in the shaders of the books: the furniture doesn't cut the ribbon. */
const FREE = 2

/** The ribbons on the ribbon card: strips that are glued at one end, or rolls. */
export class CardRibbons {
  readonly group = new Group()
  private readonly strips: InstancedMesh
  private readonly rolls: InstancedMesh
  /** The soft shadows of the rolls on the card. */
  private readonly shades: Mesh
  private readonly sizes = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3)
  private readonly traits = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly needle: Mesh
  private readonly stitches: readonly Mesh[]
  private readonly motor: Motor
  private shown: readonly Strip[] = []
  /** The time since the start of the sewing in seconds, or `null`. */
  private sewing: number | null = null
  private hasNeedle = true
  private falling: { strip: Strip; time: number } | null = null
  onChange: () => void = () => undefined

  constructor(materials: Materials, motor: Motor) {
    this.motor = motor
    const strip = createCardRibbon()
    strip.setAttribute('bookSize', this.sizes)
    strip.setAttribute('traits', this.traits)
    this.strips = this.mesh(strip, materials.ribbon)
    setItemReach(this.strips, this.sizes, this.traits, materials.book)
    this.rolls = this.mesh(createRoll(), materials.roll)
    this.shades = new Mesh(createShades([]), materials.shade)
    const needle = new SolidBuilder()
    needle.add(new CylinderGeometry(0.42, 0.42, NEEDLE - 3, 10), at(0, 0, 0))
    needle.add(new ConeGeometry(0.42, 3, 10), at(0, NEEDLE / 2, 0))
    this.needle = new Mesh(needle.build(), materials.brass)
    this.needle.visible = false
    const stitch = new SolidBuilder()
    stitch.add(new CylinderGeometry(0.3, 0.3, 2.6, 8), at(0, 0, 0).makeRotationZ(1.1))
    const thread = stitch.build()
    this.stitches = Array.from({ length: SEW.count }, () => {
      const mesh = new Mesh(thread, materials.cord)
      mesh.visible = false
      return mesh
    })
    this.group.add(this.strips, this.shades, this.rolls, this.needle, ...this.stitches)
  }

  private mesh(geometry: BufferGeometry, material: Material): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, MOST)
    mesh.count = 0
    mesh.frustumCulled = false
    // A card in front of the reader throws no shadow on the wall, so the things on it throw none either.
    mesh.userData[SOLID] = true
    mesh.receiveShadow = true
    // The color of an instance needs its attribute before the first compile.
    mesh.setColorAt(0, new Color())
    return mesh
  }

  setStrips(strips: readonly Strip[]) {
    this.shown = strips
    this.place()
  }

  /** The strip with the mark `isSewn` comes to its place. @param hasNeedle a needle comes from behind the card and sews it on */
  sew(hasNeedle = true) {
    this.hasNeedle = hasNeedle
    this.sewing = prefersReducedMotion() ? SEW_SECONDS : 0
    this.place()
    this.motor.start(this.step)
  }

  /** The ribbon falls off the card. */
  drop(strip: Strip) {
    if (prefersReducedMotion()) return
    this.falling = { strip, time: 0 }
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    if (this.sewing !== null) this.sewing = Math.min(SEW_SECONDS, this.sewing + seconds)
    if (this.falling) {
      this.falling.time += seconds
      if (this.falling.time > FALL.seconds) this.falling = null
    }
    this.place()
    this.onChange()
    return this.falling !== null || (this.sewing !== null && this.sewing < (this.hasNeedle ? SEW_SECONDS : SEW.join))
  }

  private place() {
    const breadth = tokens['size.ribbon']
    const joined = this.sewing === null ? 1 : smooth(0, SEW.join, this.sewing)
    let count = 0
    const add = (matrix: Matrix4, color: string, wide: number, length: number) => {
      if (count === MOST) return
      this.strips.setMatrixAt(count, matrix)
      this.strips.setColorAt(count, new Color(color))
      this.sizes.setXYZ(count, wide, length, 1)
      // No two strips lie equally flat.
      this.traits.setXYZW(count, (count * 0.618) % 1, (((count * 7) % 5) - 2) * 0.012, 0, FREE)
      count++
    }
    const lay = (strip: Strip, base: Matrix4) => {
      const { x, y, color, isCut = false, isSewn = false } = strip
      const apart = isCut ? 1 : isSewn ? 1 - joined : 0
      const length = strip.length * (1 - (1 - CUT.length) * apart)
      const left = x + CUT.aside * apart
      add(base.clone().multiply(new Matrix4().makeTranslation(left, y - breadth / 2, 1.6)).multiply(new Matrix4().makeRotationZ(Math.PI / 2)), color, breadth, length)
      if (apart < 0.02 || strip.length < 1) return
      for (const [along, thread, angle] of THREADS) {
        const from = new Matrix4().makeTranslation(left + 0.4, y + breadth * (0.5 - along), 1.7).multiply(new Matrix4().makeRotationZ(angle - Math.PI / 2))
        add(base.clone().multiply(from), color, CUT.thread, thread * apart)
      }
    }
    const still = new Matrix4()
    for (const strip of this.shown) lay(strip, still)
    if (this.falling) {
      const { strip, time } = this.falling
      const middle = strip.x + strip.length / 2
      lay(strip, new Matrix4().makeTranslation(middle, strip.y - (FALL.gravity * time * time) / 2, 6 * Math.min(1, time * 8)).multiply(new Matrix4().makeRotationZ(-FALL.turn * time)).multiply(new Matrix4().makeTranslation(-middle, -strip.y, 0)))
    }
    this.update(this.strips, count)
    this.sizes.needsUpdate = true
    this.traits.needsUpdate = true
    this.placeNeedle(breadth)
  }

  private placeNeedle(breadth: number) {
    const strip = this.shown.find(({ isSewn }) => isSewn)
    const time = this.sewing
    const isThere = this.hasNeedle && strip !== undefined && time !== null && strip.length > 1
    const stitching = time === null ? 0 : (time - SEW.join) / SEW.stitch
    const yOf = (stitch: number) => (strip?.y ?? 0) + breadth * (0.5 - (stitch + 0.5) / SEW.count)
    this.stitches.forEach((mesh, index) => {
      mesh.visible = isThere && stitching > index + 0.75
      if (strip) mesh.position.set(strip.x + STITCH_X, yOf(index), 2.5)
    })
    this.needle.visible = isThere && time < SEW_SECONDS
    if (!strip || time === null) return
    const along = Math.max(0, Math.min(SEW.count - 0.001, stitching))
    const share = along % 1
    const last = Math.floor(along)
    // The point goes through the ribbon and comes up again beside the last stitch.
    const lift = 5 * Math.abs(Math.cos(share * Math.PI)) + 1
    const come = smooth(0, SEW.join, time)
    const leave = smooth(SEW_SECONDS - SEW.leave, SEW_SECONDS, time)
    const z = (BEHIND_Z + (lift - BEHIND_Z) * come) * (1 - leave) + BEHIND_Z * leave
    this.needle.position.set(strip.x + STITCH_X + NEEDLE * 0.42, yOf(Math.min(SEW.count - 1, last + smooth(0.55, 1, share))) - 1.5, z + 2)
    this.needle.rotation.set(0, 0.35 - 0.5 * Math.sin(share * Math.PI), Math.PI / 2 - 0.25)
  }

  setRolls(rolls: readonly { x: number; y: number; radius: number; color: string }[]) {
    rolls.slice(0, MOST).forEach(({ x, y, radius, color }, index) => {
      this.rolls.setMatrixAt(index, new Matrix4().makeTranslation(x, y, 0.2).multiply(new Matrix4().makeScale(radius, radius, radius)))
      this.rolls.setColorAt(index, new Color(color))
    })
    this.update(this.rolls, rolls.length)
    this.shades.geometry.dispose()
    this.shades.geometry = createShades(rolls)
  }

  private update(mesh: InstancedMesh, count: number) {
    mesh.count = Math.min(MOST, count)
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  dispose() {
    this.motor.stop(this.step)
    this.needle.geometry.dispose()
    this.shades.geometry.dispose()
    this.stitches[0]?.geometry.dispose()
    for (const mesh of [this.strips, this.rolls]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

/** A soft ring on the card around each roll, a little lower and to the left, away from the lamp. */
function createShades(rolls: readonly { x: number; y: number; radius: number }[]): BufferGeometry {
  const rings = rolls.map(({ x, y, radius }) => {
    const [inside, outside] = [radius * 0.8, radius * 1.22]
    const ring = new RingGeometry(inside, outside, 40, 1)
    const [point, uv] = [ring.getAttribute('position'), ring.getAttribute('uv')]
    // The shade is soft in the outer 7% of its picture, see `createShadeMaterial`.
    for (let index = 0; index < point.count; index++) uv.setXY(index, 0.5, Math.hypot(point.getX(index), point.getY(index)) > (inside + outside) / 2 ? 0 : 0.07)
    return ring.translate(x - radius * 0.05, y - radius * 0.08, 0.1)
  })
  const [first] = rings
  if (!first) return new BufferGeometry()
  const geometry = joinGeometries(rings)
  for (const ring of rings) ring.dispose()
  return geometry
}

/** A roll with a radius of 1 that looks to the reader: the windings are ridges, and the middle is open. */
function createRoll(): BufferGeometry {
  const windings = 9
  const inner = 0.26
  const step = (1 - inner) / windings
  const profile: [number, number][] = [[inner, 0], [inner, 0.42]]
  for (let index = 0; index < windings; index++) {
    const start = inner + index * step
    profile.push([start + step * 0.18, 0.5], [start + step * 0.78, 0.5], [start + step, 0.43])
  }
  profile.push([1, 0])
  // From the outside to the middle, so the front of the surface looks to the reader.
  profile.reverse()
  return new LatheGeometry(points(profile), 56).rotateX(Math.PI / 2)
}
