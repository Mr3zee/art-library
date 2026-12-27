import { CanvasTexture, Group, Mesh, SRGBColorSpace } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { hash } from '../../design/noise.ts'
import { planTent, TENT, type TentPlan } from './fitText.ts'
import { buildTent, pictureHeightOf } from './tentForm.ts'

const Z = -14
/** The address has small letters with worn edges, so the picture has so many pixels for one pixel of the window. */
const SHARPNESS = 2.5
/** The upper edge of the picture has no fibers, see `buildTent`. */
const BLANK_MM = 3.4

const fontOf = (family: string) => `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
const TYPED = fontOf(tokens['font.typewriter'])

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
  private status: string | null = null

  /** @param isLoading the card has a line for the number of the loaded books */
  constructor(engine: Engine, name: string, address: string, isLoading: boolean) {
    this.engine = engine
    const context = document.createElement('canvas').getContext('2d')
    if (context) context.font = `100px ${TYPED}`
    this.plan = planTent(name, address, isLoading, (text) => (context?.measureText(text).width ?? 0) / 100)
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
    drawFibers(context, width, height)
    context.fillStyle = tokens['color.night-ink.print']
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const { lines, size, y } of [plan.name, plan.address]) {
      context.font = `${String(size)}px ${TYPED}`
      for (const [index, line] of lines.entries()) context.fillText(line, width / 2, fold + y + index * size * TENT.line)
    }
    if (this.status && plan.statusY !== null) {
      context.fillStyle = tokens['color.night-ink.pencil']
      context.font = `600 ${String(TENT.status)}px ${fontOf(tokens['font.handwriting'])}`
      context.fillText(this.status, width / 2, fold + plan.statusY)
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

/** The short fibers in the paper, some darker and some brighter than it. */
function drawFibers(context: CanvasRenderingContext2D, width: number, height: number) {
  context.save()
  context.lineCap = 'round'
  const count = Math.round((width * height) / 26)
  for (let index = 0; index < count; index++) {
    const part = (salt: number) => hash(index, salt, 9)
    const [x, y, angle, long] = [part(1) * width, BLANK_MM + part(2) * height, part(3) * Math.PI, 0.7 + part(4) * 2.4]
    const [dx, dy] = [Math.cos(angle) * long, Math.sin(angle) * long]
    context.strokeStyle = tokens[part(5) < 0.6 ? 'color.night-ink.pencil' : 'color.paper.light']
    context.globalAlpha = 0.05 + part(6) * 0.1
    context.lineWidth = 0.07 + part(7) * 0.1
    context.beginPath()
    context.moveTo(x, y)
    context.quadraticCurveTo(x + dx / 2 - dy * (part(8) - 0.5), y + dy / 2 + dx * (part(8) - 0.5), x + dx, y + dy)
    context.stroke()
  }
  context.restore()
}
