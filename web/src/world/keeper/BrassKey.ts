import { Group, MathUtils, Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { withoutBack } from '../objects/withoutBack.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring } from '../springs.ts'
import { HANG, KEY_HANG, TAG, TAG_HANG } from './boardForm.ts'
import { KeyBoard } from './KeyBoard.ts'
import { buildKey } from './keyForm.ts'
import { KEY_PLACE } from './keeperPlan.ts'
import { KeyTagPaper } from './KeyTagPaper.ts'

const STILL = 0.0006
/**
 * What hangs on a moving board stays a little behind it: the angle for a speed of 1 mm in a second, and the largest one, in radians. The tag has only
 * 2 mm to the frame.
 */
const DRAG = { key: { part: 0.00004, most: 0.045 }, tag: { part: 0.000016, most: 0.018 } }
/** A board that is faster than this didn't slide: the window has a new size, and the board is at another place at once. In millimeters in a second. */
const JUMP = 4000
/** The speed of the key and of the tag when a finger touches the key, in radians in a second. */
const TOUCH = { key: 0.75, tag: -0.5 }

/**
 * The brass key on its board. The board stands beside the card, and it runs on the rail of the desk to the keeper's side, along with the reader. The key and its
 * paper tag always hang on it. Without the role of the keeper, the board stands on the desk outside of the view, so nobody sees a thing appear.
 *
 * It only shows its place. `KeeperSide` decides where it goes.
 */
export class BrassKey {
  readonly group = new Group()
  readonly tag: KeyTagPaper
  /** 0: outside of the view. 1: beside the card. */
  readonly way = new Spring(0, STILL, { duration: tokens['motion.way'] / 1600, bounce: 0 })
  readonly metal = new Group()
  /** The keys in the cabinet have this form too. */
  readonly form = withoutBack(buildKey())
  readonly board: KeyBoard
  /** How far the key and the tag swing around the place where they hang, in radians. The paper is light, so it swings longer. */
  private readonly keySwing = new Spring(0, STILL, tokens['motion.swing'])
  private readonly tagSwing = new Spring(0, STILL, { ...tokens['motion.swing'], duration: tokens['motion.swing'].duration * 1.3 })
  /** The place of the board outside of the view. The size of the window decides it. */
  away: number = KEY_PLACE.atCard

  constructor(materials: SharedMaterials) {
    this.tag = new KeyTagPaper(materials)
    this.board = new KeyBoard(materials)
    this.board.group.position.z = KEY_PLACE.z
    const key = new Mesh(this.form, materials.keyBrass)
    key.userData[SOLID] = true
    this.metal.add(key)
    this.board.body.add(this.metal, this.tag.group)
    this.group.add(this.board.group)
    this.apply(0)
  }

  /** The middle of the board. */
  get boardX(): number {
    return this.board.group.position.x
  }

  /** @param share the part of the walk along the desk, from 0 beside the card to 1 at the keeper's side */
  apply(share: number) {
    const way = this.way.value
    this.group.visible = way > 0
    this.board.group.position.x = MathUtils.lerp(MathUtils.lerp(this.away, KEY_PLACE.atCard, way), KEY_PLACE.atKeeper, share)
    /** @param hang the height of the point where the thing hangs, above its own origin. @param y the height of this origin on the board */
    const hangUp = (thing: Group, { x, y, z }: { x: number; y: number; z: number }, hang: number, swing: number) => {
      thing.rotation.z = swing
      thing.position.set(x + hang * Math.sin(swing), y + hang * (1 - Math.cos(swing)), z)
    }
    hangUp(this.metal, HANG, KEY_HANG, this.keySwing.value)
    hangUp(this.tag.group, { x: TAG.x, y: TAG.top, z: TAG.z }, TAG_HANG, this.tagSwing.value)
  }

  get isSwinging(): boolean {
    return !this.keySwing.isAtRest || !this.tagSwing.isAtRest
  }

  /** @param speed of the board along the desk, in millimeters in a second */
  swing(seconds: number, speed: number) {
    const isSliding = Math.abs(speed) < JUMP && !prefersReducedMotion()
    for (const [spring, { part, most }] of [[this.keySwing, DRAG.key], [this.tagSwing, DRAG.tag]] as const) {
      const behind = isSliding ? MathUtils.clamp(-speed * part, -most, most) : 0
      // In the last part of the way, they hang straight, so they come to rest there.
      spring.aim(Math.abs(behind) < 2 * STILL ? 0 : behind)
      spring.step(seconds)
    }
  }

  /** The pointer touches the hanging key. */
  touch() {
    if (this.way.value !== 1) return
    this.keySwing.push(TOUCH.key)
    this.tagSwing.push(TOUCH.tag)
  }

  dispose() {
    this.tag.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}
