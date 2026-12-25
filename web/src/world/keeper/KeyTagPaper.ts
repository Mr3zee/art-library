import { Group, Mesh, type BufferGeometry } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { roundedSheet } from '../objects/DeskCards.ts'
import { createPaper } from '../objects/paperSheet.ts'
import { fitPaper, TextSheet } from '../objects/TextSheet.ts'
import type { KeyTag } from './keyTag.ts'
import { tagText } from './words.ts'

/** The folded tag. The words are above, and the key hangs in front of the free lower part. */
export const TAG = { width: 68, widest: 82, height: 35, words: 17, thickness: 0.7 } as const
const WORDS = { size: 6.8, font: 'font.typewriter', lines: 2 } as const
/** The picture has this many times the pixels of the room, because the tag is near to the reader. */
const SHARPNESS = 2

/**
 * The paper tag of the brass key: two leaves with a fold at the top, so it stands as a small tent. Its lower edge is at
 * the origin, and the front leaf is in the plane Z = 0.
 */
export class KeyTagPaper {
  readonly group = new Group()
  private readonly back = new Group()
  private readonly leaves: [front: Mesh, back: Mesh]
  private readonly face: Mesh
  private readonly material: SharedMaterials['keyTag']
  private sheet: TextSheet | null = null
  private density = 0
  private tag: KeyTag = 'NOTHING'

  constructor({ deskCard, keyTag }: Pick<SharedMaterials, 'deskCard' | 'keyTag'>) {
    this.material = keyTag
    const { width, height, thickness } = TAG
    this.leaves = [new Mesh(leaf(width), deskCard), new Mesh(leaf(width), deskCard)]
    const [front, back] = this.leaves
    front.position.set(0, height / 2, -thickness / 2)
    back.position.set(0, -height / 2, -thickness / 2)
    // The fold is the hinge.
    this.back.position.set(0, height, -thickness)
    this.back.add(back)
    this.face = new Mesh(createPaper(width, height, [0, 0, 1, 1]), keyTag)
    this.face.position.set(0, height - 0.5, 0.06)
    this.group.add(front, this.face, this.back)
  }

  /** @param angle between the two leaves, in radians. With 0, the tag is flat */
  open(angle: number) {
    this.back.rotation.x = angle
  }

  setTag(tag: KeyTag) {
    if (this.tag === tag) return
    this.tag = tag
    if (this.density > 0) this.print(this.density)
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    const text = tagText(this.tag)
    const width = Math.max(TAG.width, fitPaper({ text, width: TAG.widest, ...WORDS }).width)
    for (const mesh of this.leaves) replace(mesh, leaf(width))
    this.sheet?.texture.dispose()
    // The words stand in the upper part: the lower part of the paper is its free end.
    this.sheet = new TextSheet([{ text, width: width - 1, height: TAG.height - 1, ...WORDS, foot: TAG.height - TAG.words - 2, edge: this.tag === 'NOTHING' ? undefined : 'color.ink.stamp' }], density * SHARPNESS)
    replace(this.face, createPaper(width - 1, TAG.height - 1, this.sheet.rectOf(0)))
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
  }

  dispose() {
    this.sheet?.texture.dispose()
    for (const mesh of [...this.leaves, this.face]) mesh.geometry.dispose()
  }
}

const leaf = (width: number): BufferGeometry => roundedSheet({ width, height: TAG.height, thickness: TAG.thickness, corner: 1.6 })

function replace(mesh: Mesh, geometry: BufferGeometry) {
  mesh.geometry.dispose()
  mesh.geometry = geometry
}
