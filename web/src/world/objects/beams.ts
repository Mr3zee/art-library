import { DataTexture, DataUtils, HalfFloatType, LinearFilter, MathUtils, PerspectiveCamera, RGBAFormat, SpotLight, Vector3, type ColorRepresentation } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { LampLight } from '../rooms/RoomDescription.ts'
import { isCut, type Room } from '../room.ts'

/** The size of the picture of a beam. A beam has only soft edges. */
const PICTURE = 128
/** The part of the light of the lamp that goes up, from the pale things below it. */
const BOUNCE_UP = 0.03
/** The rows and columns of the panes in the window. */
const PANES = { columns: 2, rows: 3 }
/** The light of the night outside of the beam that comes through the window. */
const BESIDE_WINDOW = 0.05

/** The fronts of the things beside the room are about here. */
const FRONT_Z = -60
/** At the end of its cone, a light can't get much stronger. */
const MOST_FILL = 14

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

/** A light with shadows, and with a picture that says how much light goes in each direction. The picture is made once. */
export class BeamLight extends SpotLight {
  private readonly room: Room
  private readonly shape: Beam['shape']
  private readonly beside: number
  readonly full: number
  private readonly home: number
  private readonly aimedAt: number

  constructor(room: Room, { position, target, power, color, shape, beside }: Beam) {
    const forward = target.clone().sub(position).normalize()
    const corners = [0, room.width].flatMap((x) => [0, room.height].flatMap((y) => [-270, 20].map((z) => new Vector3(x, y, z).sub(position))))
    const depths = corners.map((corner) => corner.dot(forward))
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
    shadow.normalBias = 2.6
    shadow.camera.near = Math.max(40, Math.min(...depths) * 0.4)
    shadow.camera.far = Math.max(...depths) * 1.25
    this.map = drawBeam(this, shape)
  }

  /** Lights the walls beside the room up to the columns. In the room, the light stays the same. */
  reachTo({ ends }: Room) {
    const { room, position, target, angle, penumbra, shape, beside } = this
    const forward = target.position.clone().sub(position).normalize()
    const [dark, full] = [Math.cos(angle), Math.cos(angle * (1 - penumbra))]
    const point = new Vector3()
    const inRoom = new Vector3()
    /** The part that the cone lets through, as three.js computes it. */
    const through = (direction: Vector3) => MathUtils.smoothstep(direction.dot(forward), dark, full)
    /** The light on a front that looks to the reader. */
    const onFront = (direction: Vector3, distance: number) => (Math.abs(direction.z) / (distance * distance)) * through(direction)
    this.map?.dispose()
    this.map = drawBeam(this, (direction, x, y) => {
      const own = shape(direction, x, y)
      if (direction.z >= -0.02) return own
      const way = (FRONT_Z - position.z) / direction.z
      point.copy(direction).multiplyScalar(way).add(position)
      const side = point.x < 0 ? 'left' : 'right'
      const edge = side === 'left' ? 0 : room.width
      const isBeside = side === 'left' ? point.x < 0 && isCut({ ...room, ends }, side) : point.x > room.width && isCut({ ...room, ends }, side)
      const passes = through(direction)
      if (!isBeside || passes < 0.01) return own
      // From the edge of the room to the column, the light goes softly to the light that both rooms have there.
      inRoom.set(edge, point.y, FRONT_Z).sub(position)
      const nearDistance = inRoom.length()
      const atEdge = onFront(inRoom.normalize(), nearDistance)
      const share = MathUtils.smoothstep(Math.abs(point.x - edge) / Math.abs(ends[side] - edge), 0, 1)
      const distance = position.distanceTo(target.position)
      const wanted = MathUtils.lerp(atEdge, beside / (distance * distance), share)
      return own * Math.min(MOST_FILL, wanted / onFront(direction, way))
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

function drawBeam({ position, target, angle }: SpotLight, shape: Beam['shape']): DataTexture {
  const camera = new PerspectiveCamera(MathUtils.radToDeg(angle) * 2, 1)
  camera.position.copy(position)
  camera.lookAt(target.position)
  const wide = Math.tan(angle)
  const data = new Uint16Array(PICTURE * PICTURE * 4)
  const direction = new Vector3()
  for (let row = 0; row < PICTURE; row++) {
    for (let column = 0; column < PICTURE; column++) {
      const x = ((column + 0.5) / PICTURE) * 2 - 1
      const y = ((row + 0.5) / PICTURE) * 2 - 1
      const share = DataUtils.toHalfFloat(shape(direction.set(x * wide, y * wide, -1).normalize().applyQuaternion(camera.quaternion), x, y))
      data.fill(share, (row * PICTURE + column) * 4, (row * PICTURE + column + 1) * 4)
    }
  }
  const picture = new DataTexture(data, PICTURE, PICTURE, RGBAFormat, HalfFloatType)
  picture.minFilter = picture.magFilter = LinearFilter
  picture.needsUpdate = true
  return picture
}

export const beamPlace = ({ lamp, width }: Pick<Room, 'lamp' | 'width'>, { distance }: Pick<LampLight, 'distance'>, rim: number) => new Vector3(lamp.x, rim, width * distance)

/**
 * The light of the lamp on the fronts of the furniture. The lamp hangs in the plane of the fronts, so its own light can't
 * reach the spines. This light comes from a point in front of it, at the height of the rim: the opaque shade keeps
 * the wall above this height dark, at each distance.
 */
export function lampBeam(room: Room, { color, power, distance }: LampLight, rim: number): BeamLight {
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
  const pane = (value: number, count: number) => {
    const at = (value * 0.5 + 0.5) * count
    const inside = Math.min(at, count - at)
    const bar = Math.abs(at - Math.round(at))
    const isBar = Math.round(at) > 0 && Math.round(at) < count
    return MathUtils.smoothstep(inside, -0.05, 0.07) * (isBar ? MathUtils.lerp(0.12, 1, MathUtils.smoothstep(bar, 0.03, 0.1)) : 1)
  }
  return new BeamLight(room, {
    position: new Vector3(-room.width * 0.34, room.height * 1.05, room.width * 0.72),
    target: new Vector3(room.width * 0.5, room.height * 0.42, -60),
    power: tokens['light.moon'],
    color: tokens['color.moon'],
    beside: 0.7,
    shape: (_, x, y) => MathUtils.lerp(BESIDE_WINDOW, 1, pane((x + 0.27) / 0.27, PANES.columns) * pane((y - 0.03) / 0.42, PANES.rows)),
  })
}
