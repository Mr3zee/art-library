import { Group, Mesh } from 'three'
import type { SharedMaterials } from '../materials/materials.ts'
import { TextSheet } from '../objects/TextSheet.ts'
import { withoutBack } from '../objects/withoutBack.ts'
import { buildEyelet, buildString, buildTag, buildTagFace, TAG } from './boardForm.ts'
import type { KeyTag } from './keyTag.ts'
import { printRefusedStamp } from './refusedStamp.ts'
import { tagText } from './words.ts'

/** The picture has this many times the pixels of the room, because the tag is near to the reader. */
const SHARPNESS = 2

/** The paper tag of the brass key with its string. There is only one, and it goes with the key. The middle of its upper edge is the origin. */
export class KeyTagPaper {
  readonly group = new Group()
  private readonly material: SharedMaterials['keyTag']
  private sheet: TextSheet | null = null
  private density = 0
  private tag: KeyTag = 'NOTHING'

  constructor({ deskCard, keyTag, deskBrass, deskTwine }: Pick<SharedMaterials, 'deskCard' | 'keyTag' | 'deskBrass' | 'deskTwine'>) {
    this.material = keyTag
    this.group.add(new Mesh(buildTag(), deskCard), new Mesh(buildTagFace(), keyTag), new Mesh(buildEyelet(), deskBrass), new Mesh(withoutBack(buildString()), deskTwine))
  }

  setTag(tag: KeyTag) {
    if (this.tag === tag) return
    this.tag = tag
    if (this.density > 0) this.print(this.density)
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.release()
    const { width, height, cut } = TAG
    const isRefused = this.tag === 'KEY_REFUSED'
    // The words stand below the eyelet, and above the stamp.
    const place = isRefused ? { size: 6.2, head: 6, foot: 11.5 } : { size: 6.8, head: 8 }
    const paper = { text: tagText(this.tag), width, height, cut, font: 'font.typewriter', lines: 3, ...place } as const
    // The red frame means "something to do".
    this.sheet = new TextSheet([{ ...paper, edge: this.tag === 'NOTHING' ? undefined : 'color.ink.stamp' }], density * SHARPNESS)
    if (isRefused) this.stamp(this.sheet, density * SHARPNESS)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
  }

  private stamp(sheet: TextSheet, scale: number) {
    const canvas = sheet.texture.image as HTMLCanvasElement
    const context = canvas.getContext('2d')
    if (!context) return
    const [left, bottom, , high] = sheet.rectOf(0)
    context.save()
    context.setTransform(scale, 0, 0, scale, left * canvas.width, (1 - bottom - high) * canvas.height)
    printRefusedStamp(context)
    context.restore()
  }

  /** Frees the picture on the graphics card. The next drawing uploads it again. */
  release() {
    this.sheet?.texture.dispose()
  }

  dispose() {
    this.release()
  }
}
