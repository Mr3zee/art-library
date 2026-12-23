import { Mesh, PlaneGeometry, type Material, type Object3D } from 'three'
import { createSheet } from '../books/sheetGeometry.ts'
import type { Materials } from '../materials/materials.ts'

/** The parts of a flat paper with its middle at the origin: the sheet, and the soft shadow under it. */
export function createPaperSheet(materials: Materials, width: number, height: number, material: Material = materials.slip) {
  const edge = 3.4
  const paper = createSheet({ left: 0, top: 0, width, height }, 'none').translate(-width / 2, -height / 2, 0)
  const under = new PlaneGeometry(width + 2 * edge, height + 2 * edge).translate(0.4, -1.4, -0.5)
  const sheet = new Mesh(paper, material)
  sheet.castShadow = true
  sheet.receiveShadow = true
  const shade = new Mesh(under, materials.shade)
  return {
    parts: [shade, sheet] as Object3D[],
    dispose: () => {
      paper.dispose()
      under.dispose()
    },
  }
}
