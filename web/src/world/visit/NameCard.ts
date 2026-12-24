import { CanvasTexture, Group, Mesh, SRGBColorSpace, type PlaneGeometry } from 'three'
import { tokens } from '../../design/design.ts'
import { fontFamilies, isFontFamily } from '../../design/fonts.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { at } from '../objects/furniture.ts'
import { createPaper } from '../objects/PaperSigns.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { fitText } from './fitText.ts'

/** A folded card, as the one with the words "Front desk", but larger. It stands in the place of the bell. */
const TENT = { width: 134, height: 37, lean: 0.24, thickness: 0.7 }
const Z = -14
const INSET = 5
const LINE = 1.14

/** The card on the bookcase that says whose room it is: the name and the complete address (T-101). */
export class NameCard implements RoomExtra {
  readonly group = new Group()
  readonly kind = 'thing'
  private readonly engine: Engine
  private readonly name: string
  private readonly address: string
  private readonly halves: Mesh
  private front: Mesh<PlaneGeometry> | null = null
  private texture: CanvasTexture | null = null
  private density = 0
  private status: string | null = null

  constructor(engine: Engine, name: string, address: string) {
    this.engine = engine
    this.name = name
    this.address = address
    const { room, materials } = engine
    const { width, height, thickness, lean } = TENT
    const paper = new SolidBuilder()
    for (const side of [1, -1]) {
      const half = new SolidBuilder()
      half.block({ x: -width / 2, y: -height, z: 0, width, height, depth: thickness, bevel: 0.15, grain: 'x', seed: 31 })
      paper.add(half.build(), at(0, height * Math.cos(lean), 0).multiply(at(0, 0, 0).makeRotationX(-lean * side)).multiply(at(0, 0, side > 0 ? 0 : -thickness)))
    }
    this.halves = new Mesh(paper.build(), materials.bellPaper)
    this.halves.castShadow = this.halves.receiveShadow = true
    this.group.position.set(room.deskBell.x, room.bookcase.top + 0.2, Z)
    this.group.rotation.y = 0.03
    this.group.add(this.halves)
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
    const [width, height] = [TENT.width - 1, TENT.height - 1]
    const canvas = document.createElement('canvas')
    // The address has small letters, so the card has more pixels than the other papers of the room.
    const pixels = density * 1.5
    canvas.width = Math.ceil(width * pixels)
    canvas.height = Math.ceil(height * pixels)
    const context = canvas.getContext('2d')
    if (!context) return
    context.scale(canvas.width / width, canvas.height / height)
    context.fillStyle = tokens['color.leather.light']
    context.fillRect(0, 0, width, height)
    context.fillStyle = tokens['color.ink.print']
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const fontOf = (family: string) => `"${family}", ${isFontFamily(family) ? fontFamilies[family] : 'serif'}`
    const write = (text: string, top: number, space: number, size: number, font = fontOf(tokens['font.typewriter'])) => {
      context.font = `600 100px ${font}`
      const { lines, size: used } = fitText(text, { width: width - 2 * INSET, height: space, size, line: LINE }, (part) => context.measureText(part).width / 100)
      context.font = `600 ${String(used)}px ${font}`
      lines.forEach((line, index) => {
        context.fillText(line, width / 2, top + space / 2 + (index - (lines.length - 1) / 2) * used * LINE)
      })
    }
    const { status } = this
    write(this.name, 3.2, status ? 12.4 : 15.6, 14)
    write(this.address, status ? 15.4 : 19, status ? 11 : 14, status ? 9 : 10.6)
    if (status) {
      context.fillStyle = tokens['color.ink.pencil']
      write(status, 26, 8, 7.4, fontOf(tokens['font.handwriting']))
    }

    this.texture?.dispose()
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
    const { nameCard } = this.engine.materials
    nameCard.map = this.texture
    nameCard.needsUpdate = true
    if (this.front) return
    this.front = new Mesh(createPaper(width, height, [0, 0, 1, 1]), nameCard)
    this.front.position.set(0, TENT.height * Math.cos(TENT.lean), TENT.thickness + 0.1)
    this.front.rotation.x = -TENT.lean
    this.front.receiveShadow = true
    this.group.add(this.front)
  }

  dispose() {
    this.texture?.dispose()
    this.engine.materials.nameCard.map = null
    this.front?.geometry.dispose()
    this.halves.geometry.dispose()
  }
}
