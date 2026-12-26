import { Group, Mesh } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { TextSheet } from '../objects/TextSheet.ts'
import { buildTag, buildTagFace, TAG } from './boardForm.ts'
import type { KeyTag } from './keyTag.ts'
import { tagText } from './words.ts'

/** The picture has this many times the pixels of the room, because the tag is near to the reader. */
const SHARPNESS = 2

/** The paper tag of the brass key. It hangs on its string, with the middle of its upper edge at the origin. */
export class KeyTagPaper {
  readonly group = new Group()
  private readonly material: SharedMaterials['keyTag']
  private sheet: TextSheet | null = null
  private density = 0
  private tag: KeyTag = 'NOTHING'

  constructor({ deskCard, keyTag }: Pick<SharedMaterials, 'deskCard' | 'keyTag'>) {
    this.material = keyTag
    this.group.add(new Mesh(buildTag(), deskCard), new Mesh(buildTagFace(), keyTag))
  }

  setTag(tag: KeyTag) {
    if (this.tag === tag) return
    this.tag = tag
    if (this.density > 0) this.print(this.density)
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.sheet?.texture.dispose()
    const { width, height, cut } = TAG
    // The words stand below the eyelet.
    const paper = { text: tagText(this.tag), width, height, cut, size: 6.8, font: 'font.typewriter', lines: 3, head: 8 } as const
    this.sheet = new TextSheet([{ ...paper, edge: this.tag === 'NOTHING' ? undefined : 'color.ink.stamp' }], density * SHARPNESS)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
  }

  dispose() {
    this.sheet?.texture.dispose()
  }
}
