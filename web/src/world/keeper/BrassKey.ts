import { Group, MathUtils, Mesh, PlaneGeometry, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { smooth } from '../objects/DeskCards.ts'
import { flatShade } from '../objects/DeskObject.ts'
import { Spring } from '../springs.ts'
import { buildEyelet, buildKey, buildLoop, buildStrand, KEY } from './keyForm.ts'
import { KEY_PLACE } from './keeperPlan.ts'
import { KeyTagPaper, TAG } from './KeyTagPaper.ts'

/** The tag leans back, and its other leaf holds it. In radians. */
const LEAN = 0.24
/** The axis of the key is so far above the lower edge of the tag, and in front of its paper. */
const HANG = { y: 9.9, z: KEY.thickHalf + 0.35 }
/** For a turn, the hand holds the key so far away from the tag that the bow doesn't touch it. */
const TURN_AWAY = KEY.bowHalf - HANG.z + 1.5
/** The places in the card slot: below the desk top, and complete above it. The flat tag and the key fit between the two boards. */
const SLOT = { x: 62, z: -2.4, hidden: -(TAG.height + 8), out: 3 }
/** The lower edge of the tag stands on the desk top. */
const STAND = 0.3
/** The hand holds the key so high above the desk top. */
const LIFT = 26
const ARC = 16
const STRING = 0.42
const EYELET = { x: 30.4, y: 22 }
const STILL = 0.0006
/** The soft shadows on the tag, behind the shaft, the bit, and the bow: the middle and the size. */
const ON_TAG = [[-4, 8.2, 60, 11], [-19, 4.6, 19, 13], [21.5, 8, 27, 26]] as const

/**
 * The brass key with its paper tag. It comes out of the card slot and goes back into it, so it never appears. At its
 * place, the hand lifts it, turns it by a quarter as in a lock, and puts it down at the other end of the walk.
 *
 * It only shows its place. `KeeperSide` decides where it goes.
 */
export class BrassKey {
  readonly group = new Group()
  readonly tag: KeyTagPaper
  /** 0: deep in the slot. 1: on the desk top. */
  readonly way = new Spring(0, STILL, { duration: tokens['motion.way'] / 1600, bounce: 0 })
  /** 1: in the hand above the desk top, and turned. */
  readonly lift = new Spring(0, STILL, { duration: tokens['motion.settle'].duration, bounce: 0 })
  private readonly metal = new Group()
  private readonly strands: readonly [Mesh, Mesh]
  private readonly shades: readonly [Mesh, Mesh]
  /** The shadow of the key on its tag. */
  private readonly behind = new Group()
  private readonly body = new Group()

  constructor(materials: SharedMaterials) {
    this.tag = new KeyTagPaper(materials)
    const loop = new Mesh(buildLoop(STRING), materials.deskTwine)
    this.metal.add(new Mesh(buildKey(), materials.deskBrass), loop)
    this.strands = [new Mesh(buildStrand(STRING), materials.deskTwine), new Mesh(buildStrand(STRING), materials.deskTwine)]
    const eyelet = new Mesh(buildEyelet(), materials.deskBrass)
    eyelet.position.set(EYELET.x, EYELET.y, 0.2)
    for (const [x, y, width, height] of ON_TAG) {
      const shade = new Mesh(new PlaneGeometry(width, height), materials.footShade)
      shade.position.set(x, y, 0.12)
      this.behind.add(shade)
    }
    this.body.add(this.tag.group, this.behind, eyelet, this.metal, ...this.strands)
    // The shadow on the desk top: a soft one of the tag, and a dark one below the key.
    this.shades = [flatShade(materials.footShade, 5, 0.25, -9, TAG.width + 26, 46), flatShade(materials.footShade, 2, 0.3, 2, TAG.width + 6, 13)]
    this.group.add(this.body, ...this.shades)
    this.apply(0)
  }

  /** @param share the part of the walk along the desk, from 0 beside the card to 1 at the keeper's side */
  apply(share: number) {
    const way = this.way.value
    const lift = this.lift.value
    const rise = smooth(0, 0.42, way)
    const fly = smooth(0.38, 0.94, way)
    const open = smooth(0.5, 0.94, way)
    this.group.visible = way > 0
    this.group.position.set(
      MathUtils.lerp(MathUtils.lerp(SLOT.x, KEY_PLACE.atCard, fly), KEY_PLACE.atKeeper, share),
      0,
      MathUtils.lerp(SLOT.z, KEY_PLACE.z, fly),
    )
    const height = MathUtils.lerp(MathUtils.lerp(SLOT.hidden, SLOT.out, rise), STAND, fly) + ARC * 4 * fly * (1 - fly) + LIFT * lift
    this.body.position.y = height
    this.body.rotation.x = -LEAN * open
    this.tag.open(2 * LEAN * open)
    const turn = smooth(0.1, 0.95, lift)
    this.metal.position.set(0, HANG.y, HANG.z + TURN_AWAY * smooth(0, 0.5, lift))
    this.metal.rotation.x = (-Math.PI / 2) * turn
    this.behind.scale.setScalar(Math.max(0.01, 1 - lift))
    this.pullString()
    // The shadow gets small and goes away while the key is in the air.
    const near = open * Math.max(0, 1 - height / LIFT)
    for (const shade of this.shades) {
      shade.visible = near > 0.02
      shade.scale.setScalar(Math.max(0.01, near))
    }
  }

  /** The two strands go from the bow of the key to the eyelet. */
  private pullString() {
    const { metal, strands } = this
    strands.forEach((strand, index) => {
      const from = new Vector3(KEY.end + (index - 0.5) * 0.9, metal.position.y + 0.3, metal.position.z + 1.6)
      const to = new Vector3(EYELET.x + (index - 0.5) * 0.9, EYELET.y - 0.6, 0.6)
      const way = to.clone().sub(from)
      strand.position.copy(from)
      strand.scale.set(1, way.length(), 1)
      strand.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), way.normalize())
    })
  }

  /** The hand takes the key, or puts it down. */
  setLifted(isLifted: boolean) {
    if (this.lift.target === Number(isLifted)) return
    playSound(isLifted ? 'ratchet' : 'label', { weight: 0.2 })
    this.lift.aim(Number(isLifted))
  }

  /** The metal, for the tests and for the highlight of the pointer. */
  get parts() {
    return { metal: this.metal, tag: this.tag.group }
  }

  dispose() {
    this.tag.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}
