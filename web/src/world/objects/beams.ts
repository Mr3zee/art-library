import { DataTexture, DataUtils, HalfFloatType, LinearFilter, MathUtils, PerspectiveCamera, RGBAFormat, SpotLight, Vector3, type ColorRepresentation } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Room } from '../room.ts'

/** The size of the picture of a beam. A beam has only soft edges. */
const PICTURE = 128
/** The part of the light of the lamp that goes up, from the pale things below it. */
const BOUNCE_UP = 0.03
/** The rows and columns of the panes in the window. */
const PANES = { columns: 2, rows: 3 }
/** The light of the night outside of the beam that comes through the window. */
const BESIDE_WINDOW = 0.34

interface Beam {
  position: Vector3
  target: Vector3
  /** The brightness at the target. */
  power: number
  color: ColorRepresentation
  /** The part of the light in a direction. `x` and `y` go from -1 to 1 over the picture. */
  shape: (direction: Vector3, x: number, y: number) => number
}

/** A light with shadows, and with a picture that says how much light goes in each direction. The picture is made once. */
export class BeamLight extends SpotLight {
  readonly full: number
  private readonly home: number
  private readonly aimedAt: number

  constructor(room: Room, { position, target, power, color, shape }: Beam) {
    const forward = target.clone().sub(position).normalize()
    const corners = [0, room.width].flatMap((x) => [0, room.height].flatMap((y) => [-270, 20].map((z) => new Vector3(x, y, z).sub(position))))
    const depths = corners.map((corner) => corner.dot(forward))
    const distance = target.distanceTo(position)
    // The cone is a little wider than the furniture, so the corners of the room are darker.
    super(color, 0, 0, Math.min(1.25, Math.max(...corners.map((corner) => corner.angleTo(forward))) * 1.2), 0.55, 2)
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

/**
 * The light of the lamp on the fronts of the furniture. The lamp hangs in the plane of the fronts, so its own light can't
 * reach the spines. This light comes from a point in front of it, at the height of the rim: the opaque shade keeps
 * the wall above this height dark, at each distance.
 */
export function lampBeam(room: Room, tokens: Tokens, rim: number): BeamLight {
  return new BeamLight(room, {
    position: new Vector3(room.lamp.x, rim, room.width * tokens['light.lamp-distance']),
    target: new Vector3(room.width * 0.5, room.height * 0.42, -60),
    power: tokens['light.lamp'],
    color: tokens['color.light'],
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
    return MathUtils.smoothstep(inside, -0.12, 0.16) * (isBar ? MathUtils.lerp(0.45, 1, MathUtils.smoothstep(bar, 0.02, 0.14)) : 1)
  }
  return new BeamLight(room, {
    position: new Vector3(-room.width * 0.34, room.height * 1.05, room.width * 0.72),
    target: new Vector3(room.width * 0.5, room.height * 0.42, -60),
    power: tokens['light.moon'],
    color: tokens['color.moon'],
    shape: (_, x, y) => MathUtils.lerp(BESIDE_WINDOW, 1, pane((x + 0.2) / 0.36, PANES.columns) * pane((y - 0.02) / 0.44, PANES.rows)),
  })
}
