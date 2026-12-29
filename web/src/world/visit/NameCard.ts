import { CanvasTexture, Group, Mesh, SRGBColorSpace } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { widthOfText, writeLabel, type Letters } from '../letters.ts'
import { drawFibers } from '../objects/fibers.ts'
import { planTent, TENT, type TentPlan } from './fitText.ts'
import { buildTent, pictureHeightOf } from './tentForm.ts'

const Z = -14
/** The address has small letters with worn edges, so the picture has so many pixels for one pixel of the window. */
const SHARPNESS = 2.5
/** The upper edge of the picture has no fibers, see `buildTent`. */
const BLANK_MM = 3.4

const fontOf = (family: string) => `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
const TYPED: Letters = { family: fontOf(tokens['font.typewriter']), weight: 400 }
const PENCIL: Letters = { family: fontOf(tokens['font.handwriting']), weight: 600 }

/**
 * The card on the bookcase that says whose room it is: the name and the complete address (T-101). It is a folded card, as the one with the words
 * "Front desk", but larger, and it stands in the place of the bell.
 */
export class NameCard implements RoomExtra {
  readonly group = new Group()
  readonly kind = 'thing'
  /** The sizes of the card and of its letters, in millimeters. */
  readonly plan: TentPlan
  private readonly engine: Engine
  private readonly paper: Mesh
  private texture: CanvasTexture | null = null
  private density = 0
  private readonly words: readonly string[]
  private status: string | null = null

  /** @param isLoading the card has a line for the number of the loaded books */
  constructor(engine: Engine, name: string, address: string, isLoading: boolean) {
    this.engine = engine
    this.words = [name, address]
    this.plan = planTent(name, address, isLoading, (text) => widthOfText(TYPED, text))
    const { room, materials } = engine
    const { width, height } = this.plan
    this.paper = new Mesh(buildTent(width, height, { rect: [0, 0, 1, 1], length: pictureHeightOf(height) }), materials.nameCard)
    this.paper.castShadow = this.paper.receiveShadow = true
    this.group.position.set(room.deskBell.x, room.bookcase.top + 0.2, Z)
    this.group.rotation.y = 0.03
    this.group.add(this.paper)
  }

  /** The librarian writes in pencil how many books are there so far. */
  setStatus(status: string | null) {
    if (this.status === status) return
    this.status = status
    if (this.density > 0) this.print(this.density)
    this.engine.motor.redraw()
  }

  get texts(): readonly string[] {
    return [...this.words, this.status ?? '']
  }

  print(density: number) {
    this.density = density
    const { plan } = this
    const { width } = plan
    // The picture goes on over the fold, so the paper has no edge at the end of the words.
    const height = pictureHeightOf(plan.height)
    const fold = height - plan.height
    const canvas = document.createElement('canvas')
    const pixels = density * SHARPNESS
    canvas.width = Math.ceil(width * pixels)
    canvas.height = Math.ceil(height * pixels)
    const context = canvas.getContext('2d')
    if (!context) return
    context.scale(canvas.width / width, canvas.height / height)
    context.fillStyle = tokens['color.leather.light']
    context.fillRect(0, 0, width, height)
    drawFibers(context, width, height, BLANK_MM)
    context.fillStyle = tokens['color.night-ink.print']
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const { lines, size, y } of [plan.name, plan.address]) {
      for (const [index, line] of lines.entries()) writeLabel(context, TYPED, size, line, width / 2, fold + y + index * size * TENT.line, width)
    }
    if (this.status && plan.statusY !== null) {
      context.fillStyle = tokens['color.night-ink.pencil']
      writeLabel(context, PENCIL, TENT.status, this.status, width / 2, fold + plan.statusY, width)
    }

    this.texture?.dispose()
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
    const { nameCard } = this.engine.materials
    nameCard.map = this.texture
    nameCard.needsUpdate = true
  }

  dispose() {
    this.texture?.dispose()
    this.engine.materials.nameCard.map = null
    this.paper.geometry.dispose()
  }
}
