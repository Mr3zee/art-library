import { DataTexture, DataUtils, Frustum, HalfFloatType, LightShadow, LinearFilter, MathUtils, Matrix4, Object3D, PerspectiveCamera, RGBAFormat, SpotLight, Vector3, type ColorRepresentation } from 'three'
import type { Tokens } from '../../design/schema.ts'
import { isCut, type Room } from '../room.ts'
import { WALL_Z } from './parts.ts'
import { trayAt } from './wheelPlan.ts'

/** The points in the picture of a beam. At the sides of the room, the light ends on a short way, so the picture has more points in a row. */
const PICTURE = { wide: 256, high: 128 }
/** The part of the light of the lamp that goes up, from the pale things below it. */
const BOUNCE_UP = 0.03
/** The rows and columns of the panes in the window. */
const PANES = { columns: 2, rows: 3 }
/** The edges of the window on the floor: so much wider, at this distance from the wall in millimeters. */
const FLOOR_SOFT = { more: 3.4, way: 240 }
/** The light of the night outside of the beam that comes through the window. */
const BESIDE_WINDOW = 0.05

/** The fronts of the things beside the room are about here. */
const FRONT_Z = -60
/** The wall is behind all things that throw a shadow, and the things in front of the reader come up to `NEAR_Z`. */
const BACK_Z = -270
const NEAR_Z = 300
/** The catalog of elements puts a wall behind one thing alone. For a deep thing, that wall is behind the wall of the room. */
const FARTHEST_Z = -600
/** The room at the sides of the furniture that a usual window shows. */
const BESIDE = 450
/** The first thing with a shadow, as a part of the way from the light to the front of the furniture. */
const FIRST = 0.24
/** At the end of its cone, a light can't get much stronger. */
const MOST_FILL = 14
/** Below this part of the light in its cone, the light gets no full help. */
const SOFT_END = 0.15
/** The floor beside the room gets less help than the wall. The light falls flat on it, so a strong help would end in a hard edge. */
const MOST_ON_FLOOR = 2.2

interface Beam {
  position: Vector3
  target: Vector3
  /** The brightness at the target. */
  power: number
  color: ColorRepresentation
  /** The brightness at the column of the next room, as a part of `power`. */
  beside: number
  /** The part of the light in a direction. `x` and `y` go from -1 to 1 over the picture. */
  shape: (direction: Vector3, x: number, y: number) => number
}

/** The part of the light with a picture, as the ways to the side and up for one step to the wall. */
interface Frame {
  left: number
  right: number
  bottom: number
  top: number
}

/**
 * The frame around all places that a window shows. The light looks straight at the wall, and not along its beam: so each part of the wall gets the same
 * number of points in the picture of the shadows. Along the beam, a point far from the light would be 4 mm wide, and the edge of a shadow
 * there would look like a saw.
 */
function frameOf({ width, height, floor, ends, lamp, wheel, cart }: Room, from: Vector3): Frame {
  const sides = [Math.max(ends.left, -BESIDE), Math.min(ends.right, width + BESIDE)]
  const places: (readonly [number, number, number])[] = [
    ...[FARTHEST_Z, 0].flatMap((z) => sides.flatMap((x) => [0, height].map((y) => [x, y, z] as const))),
    // A tall window shows the wall above the furniture, where the light of the moon has its upper edge.
    ...sides.map((x) => [x, lamp.top, WALL_Z] as const),
    // The view gets narrower to the reader.
    ...[0.1, 0.9].flatMap((share) => [floor, height * 0.95].map((y) => [width * share, y, NEAR_Z] as const)),
  ]
  if (wheel) {
    // The trays of the wheel come nearer to the reader than all other things.
    const front = trayAt(wheel, 0, 0.5)
    places.push(...[cart.left, cart.right].flatMap((x) => [front.y - wheel.board.thickness, front.y + wheel.back].map((y) => [x, y, front.z] as const)))
  }
  const across = places.map(([x, , z]) => (x - from.x) / (from.z - z))
  const up = places.map(([, y, z]) => (y - from.y) / (from.z - z))
  return { left: Math.min(...across), right: Math.max(...across), bottom: Math.min(...up), top: Math.max(...up) }
}

/** A light with shadows, and with a picture that says how much light goes in each direction. The picture is made once. */
export class BeamLight extends SpotLight {
  private readonly room: Room
  private readonly shape: Beam['shape']
  private readonly beside: number
  readonly full: number
  private readonly home: number
  private readonly aimedAt: number
  private readonly cone = new PerspectiveCamera()
  private frame: Frame

  constructor(room: Room, { position, target, power, color, shape, beside }: Beam) {
    const forward = target.clone().sub(position).normalize()
    const corners = [0, room.width].flatMap((x) => [0, room.height].flatMap((y) => [BACK_Z, 20].map((z) => new Vector3(x, y, z).sub(position))))
    const distance = target.distanceTo(position)
    // The cone is a little wider than the furniture, so the corners of the room are darker.
    super(color, 0, 0, Math.min(1.25, Math.max(...corners.map((corner) => corner.angleTo(forward))) * 1.2), 0.55, 2)
    this.room = room
    this.shape = shape
    this.beside = beside
    this.position.copy(position)
    this.target.position.copy(target)
    this.home = position.x
    this.aimedAt = target.x
    this.full = power * distance * distance
    this.castShadow = true
    const { shadow } = this
    shadow.autoUpdate = false
    shadow.bias = -0.0008
    shadow.normalBias = 1.8
    shadow.camera.near = position.z * FIRST
    shadow.camera.far = position.z - FARTHEST_Z
    const ahead = new Object3D()
    shadow.updateMatrices = () => {
      ahead.matrixWorld.copyPosition(this.matrixWorld)
      ahead.matrixWorld.elements[14] -= 1
      LightShadow.prototype.updateMatrices.call(shadow, { matrixWorld: this.matrixWorld, target: ahead } as unknown as SpotLight)
      this.leaveOutTheDark()
    }
    this.frame = this.look(room)
    this.map = drawBeam(this, this.frame, shape)
  }

  /** The picture of the shadows is wider than the cone. Outside the cone there is no light, so a thing there has no shadow and needs no drawing. */
  private leaveOutTheDark() {
    const { cone, shadow } = this
    cone.fov = MathUtils.radToDeg(this.angle) * 2
    cone.position.copy(this.position)
    cone.lookAt(this.target.position)
    cone.updateMatrixWorld()
    cone.updateProjectionMatrix()
    const { planes } = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cone.projectionMatrix, cone.matrixWorldInverse))
    // The first four planes are the sides. The near and the far one stay as they are.
    planes.slice(0, 4).forEach((plane, side) => shadow.getFrustum().planes[side]?.copy(plane))
  }

  /** Turns the picture of the shadows to the room. */
  private look(room: Room): Frame {
    const { position, shadow: { camera } } = this
    const frame = frameOf(room, position)
    const wide = Math.max(-frame.left, frame.right)
    const high = Math.max(-frame.bottom, frame.top)
    camera.fov = MathUtils.radToDeg(Math.atan(high)) * 2
    camera.aspect = wide / high
    camera.setViewOffset(wide * 2, high * 2, frame.left + wide, high - frame.top, frame.right - frame.left, frame.top - frame.bottom)
    return frame
  }

  /** Lights the walls beside the room up to the columns. In the room, the light stays the same. */
  reachTo({ ends }: Room) {
    this.frame = this.look({ ...this.room, ends })
    this.shadow.needsUpdate = true
    const { frame, room, position, target, angle, penumbra, shape, beside } = this
    const forward = target.position.clone().sub(position).normalize()
    const [dark, full] = [Math.cos(angle), Math.cos(angle * (1 - penumbra))]
    const point = new Vector3()
    const inRoom = new Vector3()
    const foot = new Vector3()
    /** The part that the cone lets through, as three.js computes it. */
    const through = (direction: Vector3) => MathUtils.smoothstep(direction.dot(forward), dark, full)
    /** The light on a front that looks to the reader. */
    const onFront = (direction: Vector3, distance: number) => (Math.abs(direction.z) / (distance * distance)) * through(direction)
    this.map?.dispose()
    this.map = drawBeam(this, frame, (direction, x, y) => {
      const own = shape(direction, x, y)
      if (direction.z >= -0.02) return own
      const way = (FRONT_Z - position.z) / direction.z
      // The floor stops the light on its way to the fronts.
      const toFloor = direction.y < 0 ? (room.floor - position.y) / direction.y : Infinity
      const isOnFloor = toFloor < way
      point.copy(direction).multiplyScalar(Math.min(way, toFloor)).add(position)
      const side = point.x < 0 ? 'left' : 'right'
      const edge = side === 'left' ? 0 : room.width
      const isBeside = side === 'left' ? point.x < 0 && isCut({ ...room, ends }, side) : point.x > room.width && isCut({ ...room, ends }, side)
      const passes = through(direction)
      if (!isBeside || passes <= 0) return own
      // From the edge of the room to the column, the light goes softly to the light that both rooms have there.
      inRoom.set(edge, point.y, FRONT_Z).sub(position)
      const nearDistance = inRoom.length()
      const atEdge = onFront(inRoom.normalize(), nearDistance)
      const share = MathUtils.smoothstep(Math.abs(point.x - edge) / Math.abs(ends[side] - edge), 0, 1)
      const distance = position.distanceTo(target.position)
      const wanted = MathUtils.lerp(atEdge, beside / (distance * distance), share)
      if (isOnFloor) {
        // The foot of the fronts and the floor before it have the same help, and it gets weaker to the reader.
        foot.set(point.x, room.floor, FRONT_Z).sub(position)
        const footDistance = foot.length()
        const atFoot = wanted / Math.max(1e-9, onFront(foot.normalize(), footDistance))
        return own * MathUtils.lerp(1, Math.min(MOST_ON_FLOOR, atFoot), MathUtils.smoothstep(passes, 0, 1))
      }
      // Between the fronts and the wall, a low ray falls on the floor too. From the wall to the fronts, its help gets as weak as on the floor before them.
      // One step there would be a straight edge of light on the floor.
      const onFloor = Number.isFinite(toFloor) ? MathUtils.smoothstep(position.z + direction.z * toFloor, WALL_Z, FRONT_Z) : 0
      const most = MathUtils.lerp(MOST_FILL, MOST_ON_FLOOR, onFloor)
      // At the edge of the cone, the light ends softly. A step there would show the points of this picture.
      return own * MathUtils.lerp(1, Math.min(most, wanted / onFront(direction, way)), MathUtils.smoothstep(passes, 0, MathUtils.lerp(SOFT_END, 1, onFloor)))
    })
  }

  /** The place of the light when the lamp swings. */
  shift(x: number) {
    this.position.x = this.home + x
    this.target.position.x = this.aimedAt + x
  }

  setShadowSize(size: number) {
    const { shadow } = this
    if (shadow.mapSize.x === size) return
    shadow.mapSize.set(size, size)
    shadow.map?.dispose()
    shadow.map = null
    shadow.needsUpdate = true
  }

  override dispose() {
    this.map?.dispose()
    super.dispose()
  }
}

function drawBeam({ position, target, angle }: SpotLight, { left, right, bottom, top }: Frame, shape: Beam['shape']): DataTexture {
  const camera = new PerspectiveCamera()
  camera.position.copy(position)
  camera.lookAt(target.position)
  const toBeam = camera.quaternion.clone().invert()
  const wide = Math.tan(angle)
  const data = new Uint16Array(PICTURE.wide * PICTURE.high * 4)
  const direction = new Vector3()
  const inBeam = new Vector3()
  for (let row = 0; row < PICTURE.high; row++) {
    for (let column = 0; column < PICTURE.wide; column++) {
      direction.set(MathUtils.lerp(left, right, (column + 0.5) / PICTURE.wide), MathUtils.lerp(bottom, top, (row + 0.5) / PICTURE.high), -1).normalize()
      inBeam.copy(direction).applyQuaternion(toBeam)
      // Beside and behind the beam, the cone of the light is dark.
      const ahead = Math.max(1e-3, -inBeam.z) * wide
      const share = DataUtils.toHalfFloat(shape(direction, MathUtils.clamp(inBeam.x / ahead, -1, 1), MathUtils.clamp(inBeam.y / ahead, -1, 1)))
      data.fill(share, (row * PICTURE.wide + column) * 4, (row * PICTURE.wide + column + 1) * 4)
    }
  }
  const picture = new DataTexture(data, PICTURE.wide, PICTURE.high, RGBAFormat, HalfFloatType)
  picture.minFilter = picture.magFilter = LinearFilter
  picture.needsUpdate = true
  return picture
}

/** The place of the light in front of the furniture, see `lampBeam`. */
export const beamPlace = ({ lamp, width }: Pick<Room, 'lamp' | 'width'>, { distance }: { distance: number }, rim: number) => new Vector3(lamp.x, rim, width * distance)

/**
 * The light of the lamp on the fronts of the furniture. The lamp hangs in the plane of the fronts, so its own light can't
 * reach the spines. This light comes from a point in front of it, at the height of the rim: the opaque shade keeps
 * the wall above this height dark, at each distance.
 */
export function lampBeam(room: Room, { color, power, distance }: { color: ColorRepresentation; power: number; distance: number }, rim: number): BeamLight {
  return new BeamLight(room, {
    position: beamPlace(room, { distance }, rim),
    target: new Vector3(room.width * 0.5, room.height * 0.42, -60),
    power,
    color,
    beside: 0.5,
    shape: ({ y }) => MathUtils.lerp(1, BOUNCE_UP, MathUtils.smoothstep(y, -0.05, 0.09)),
  })
}

/** The light of the moon through a high window at the left, behind the reader. The panes are soft, because it is far away. */
export function moonBeam(room: Room, tokens: Tokens): BeamLight {
  /** @param soft how wide the edges are, in parts of the ones on the wall */
  const pane = (value: number, count: number, soft: number) => {
    const at = (value * 0.5 + 0.5) * count
    const inside = Math.min(at, count - at)
    const bar = Math.abs(at - Math.round(at))
    const isBar = Math.round(at) > 0 && Math.round(at) < count
    return MathUtils.smoothstep(inside, -0.05 * soft, 0.07 * soft) * (isBar ? MathUtils.lerp(MathUtils.lerp(0.12, 0.5, (soft - 1) / FLOOR_SOFT.more), 1, MathUtils.smoothstep(bar, 0.03 / soft, 0.1 * soft)) : 1)
  }
  const position = new Vector3(-room.width * 0.34, room.height * 1.05, room.width * 0.72)
  /** The reader sees the floor flat, so an edge there looks many times narrower than on the wall. It gets wider with the distance from the wall, and the edge on the wall runs on into it. */
  const softnessAt = (direction: Vector3) => {
    if (direction.y >= 0) return 1
    const z = position.z + (direction.z * (room.floor - position.y)) / direction.y
    return 1 + FLOOR_SOFT.more * MathUtils.smoothstep(z - WALL_Z, 0, FLOOR_SOFT.way)
  }
  return new BeamLight(room, {
    position,
    target: new Vector3(room.width * 0.5, room.height * 0.42, -60),
    power: tokens['light.moon'],
    color: tokens['color.moon'],
    beside: 0.7,
    shape: (direction, x, y) => {
      const soft = softnessAt(direction)
      return MathUtils.lerp(BESIDE_WINDOW, 1, pane((x + 0.27) / 0.27, PANES.columns, soft) * pane((y - 0.03) / 0.42, PANES.rows, soft))
    },
  })
}
