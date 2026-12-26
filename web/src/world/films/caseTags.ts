import { BufferAttribute, CanvasTexture, Mesh, PlaneGeometry, SRGBColorSpace } from 'three'
import { tokens } from '../../design/design.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import type { MeshStandardMaterial } from 'three'
import { familyOf } from './paintBand.ts'
import { writeFit } from './paintStrip.ts'

const TAG = { width: 118, height: 24, bottom: 40 } as const
const PIXELS = 4

/** The two paper labels on the short sides of the cases of a long series, for example "Seasons 1 – 20". Both are in one picture. */
export class CaseTags {
  readonly meshes: readonly [active: Mesh, beside: Mesh]
  private readonly material: MeshStandardMaterial
  private readonly canvas = document.createElement('canvas')
  private texture: CanvasTexture | null = null

  constructor(material: MeshStandardMaterial) {
    this.material = material
    const create = (row: number) => {
      const geometry = new PlaneGeometry(TAG.width, TAG.height)
      geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(16).map((_, index) => [0, 0.5 - row / 2, 1, 0.5][index % 4] ?? 0), 4))
      const mesh = new Mesh(geometry, material)
      mesh.rotation.y = Math.PI / 2
      mesh.receiveShadow = true
      mesh.visible = false
      mesh.renderOrder = DRAW_ORDER.openBook
      return mesh
    }
    this.meshes = [create(0), create(1)]
  }

  /** Puts a label on the right side of a case. */
  place(mesh: Mesh, width: number, depth: number, isVisible: boolean) {
    mesh.visible = isVisible && this.texture !== null
    mesh.position.set(width + 0.5, TAG.bottom + TAG.height / 2, -depth / 2)
  }

  paint(active: string, beside: string) {
    this.canvas.width = TAG.width * PIXELS
    this.canvas.height = TAG.height * PIXELS * 2
    const context = this.canvas.getContext('2d')
    if (!context) return
    context.setTransform(PIXELS, 0, 0, PIXELS, 0, 0)
    ;[active, beside].forEach((text, row) => {
      const top = row * TAG.height
      context.fillStyle = tokens['color.paper.light']
      context.fillRect(0, top, TAG.width, TAG.height)
      context.strokeStyle = tokens['color.ink.faded']
      context.lineWidth = 0.7
      context.strokeRect(1.8, top + 1.8, TAG.width - 3.6, TAG.height - 3.6)
      context.fillStyle = tokens['color.ink.print']
      writeFit(context, text, familyOf('font.typewriter'), { x: TAG.width / 2, y: top + TAG.height / 2, size: 13, least: 8.2, width: TAG.width - 8 })
    })
    this.texture ??= new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.needsUpdate = true
    this.material.map = this.texture
  }

  clear() {
    this.texture?.dispose()
    this.texture = null
  }

  dispose() {
    this.clear()
    for (const { geometry } of this.meshes) geometry.dispose()
  }
}
