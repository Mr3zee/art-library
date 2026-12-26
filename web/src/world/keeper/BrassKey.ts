import { Euler, Group, MathUtils, Mesh, Vector3 } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { smooth } from '../objects/DeskCards.ts'
import { SOLID } from '../solids.ts'
import { Spring } from '../springs.ts'
import { BOARD, HANG } from './boardForm.ts'
import { holdKey } from './holdKey.ts'
import { createBoardForms, KeyBoard, LEAN } from './KeyBoard.ts'
import { buildKey } from './keyForm.ts'
import { KEY_PLACE } from './keeperPlan.ts'
import { KeyTagPaper } from './KeyTagPaper.ts'

/** The places in the card slot: below the desk top, and complete above it. The flat board with its key fits between the two edges. */
const SLOT = { x: 52, z: -1.35, hidden: -(BOARD.height + 8), out: 3 }
const ARC = 16
const STILL = 0.0006

/**
 * The brass key and its two boards, one beside the card and one at the keeper's side. The key always hangs on a hook,
 * or the hand holds it. The first board comes out of the card slot with the key, and it goes back into it. The second one
 * stands outside of the view then, so nobody sees a thing appear.
 *
 * It only shows its place. `KeeperSide` decides where it goes.
 */
export class BrassKey {
  readonly group = new Group()
  readonly tag: KeyTagPaper
  /** 0: deep in the slot. 1: on the desk top. */
  readonly way = new Spring(0, STILL, { duration: tokens['motion.way'] / 1600, bounce: 0 })
  /** 0: on a hook. 1: in the hand, and turned. */
  readonly lift = new Spring(0, STILL, { duration: tokens['motion.settle'].duration * 1.6, bounce: 0 })
  readonly metal = new Group()
  private readonly atCard: KeyBoard
  private readonly atKeeper: KeyBoard

  constructor(materials: SharedMaterials) {
    this.tag = new KeyTagPaper(materials)
    const forms = createBoardForms(materials)
    this.atCard = new KeyBoard(forms, this.tag.group, materials)
    this.atKeeper = new KeyBoard(forms, this.tag.group.clone(), materials)
    this.atKeeper.group.position.set(KEY_PLACE.atKeeper, 0, KEY_PLACE.z)
    const key = new Mesh(buildKey(), materials.keyBrass)
    key.userData[SOLID] = true
    this.metal.add(key)
    this.group.add(this.atCard.group, this.atKeeper.group, this.metal)
    this.apply(0)
  }

  /** The middle of the board that the key belongs to now. */
  get boardX(): number {
    return (this.isAtKeeper ? this.atKeeper : this.atCard).group.position.x
  }
  private isAtKeeper = false

  /** @param share the part of the walk along the desk, from 0 beside the card to 1 at the keeper's side */
  apply(share: number) {
    const way = this.way.value
    const lift = this.lift.value
    this.group.visible = way > 0
    this.isAtKeeper = share > 0.5
    const rise = smooth(0, 0.42, way)
    const fly = smooth(0.38, 0.84, way)
    const open = smooth(0.5, 0.84, way)
    const down = smooth(0.74, 0.96, way)
    // The board is over its place before it goes down, so its strut never touches the pen on the desk.
    const high = smooth(0.38, 0.58, way) * (1 - down)
    const { group } = this.atCard
    group.position.set(MathUtils.lerp(SLOT.x, KEY_PLACE.atCard, fly), 0, MathUtils.lerp(SLOT.z, KEY_PLACE.z, fly))
    const height = MathUtils.lerp(SLOT.hidden, SLOT.out, rise) - SLOT.out * down + ARC * high
    this.atCard.stand(height, open)
    const { up, z, turn } = holdKey(lift)
    // A key in the hand is too far from the felt for a shadow, so the empty board has none.
    const near = 1 - smooth(0.15, 0.7, lift)
    this.atCard.shadeKey(this.isAtKeeper ? 0 : near)
    this.atKeeper.shadeKey(this.isAtKeeper ? near : 0)
    // On the hook, the key leans with the board. In the hand, it is upright.
    const lean = -LEAN * open * (1 - smooth(0.3, 0.9, lift))
    const place = new Vector3(0, HANG.y + up, z).applyEuler(new Euler(-LEAN * open, 0, 0))
    const x = MathUtils.lerp(group.position.x, KEY_PLACE.atKeeper, share)
    this.metal.position.set(x + HANG.x, height + place.y, group.position.z + place.z)
    this.metal.rotation.set(lean, turn, 0)
  }

  /** The hand takes the key, or hangs it on a hook. */
  setLifted(isLifted: boolean) {
    if (this.lift.target === Number(isLifted)) return
    playSound(isLifted ? 'ratchet' : 'label', { weight: 0.2 })
    this.lift.aim(Number(isLifted))
  }

  dispose() {
    this.tag.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}
