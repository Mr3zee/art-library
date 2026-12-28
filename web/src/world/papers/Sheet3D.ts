import { Mesh, PlaneGeometry, type Material, type Object3D } from 'three'
import type { Materials } from '../materials/materials.ts'
import { buildSheet, PAPER_MM, SheetCrop } from '../objects/paperSheet.ts'
import { SOLID } from '../solidMarks.ts'

/** The parts of a flat paper with its middle at the origin: the sheet, and the soft shadow under it. */
export function createPaperSheet(materials: Materials, width: number, height: number, material: Material = materials.slip, thickness = PAPER_MM.slip) {
  const edge = 3.4
  const paper = buildSheet({ width, height, thickness, seed: Math.round(width * 7 + height) }).translate(-width / 2, -height / 2, 0)
  const under = new PlaneGeometry(width + 2 * edge, height + 2 * edge).translate(0.4, -1.4, -0.5)
  const sheet = new Mesh(paper, material)
  // The paper is far in front of the room, so a real shadow would be a hard block on the wall. The soft one is under the paper.
  sheet.receiveShadow = true
  sheet.userData[SOLID] = true
  const shade = new Mesh(under, materials.shade)
  const crop = new SheetCrop(paper)
  let shown = 1
  return {
    parts: [shade, sheet] as Object3D[],
    sheet,
    shade,
    /** Shows only the upper part of the paper, from 0 to 1. The rest is still behind other things. */
    onPeek: (share: number) => {
      if (share === shown) return
      shown = share
      crop.show((0.5 - share) * height, Infinity)
      shade.scale.y = share
      shade.position.y = (height * (1 - share)) / 2
    },
    dispose: () => {
      paper.dispose()
      under.dispose()
    },
  }
}
