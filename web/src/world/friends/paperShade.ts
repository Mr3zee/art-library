import type { Patch } from '../objects/LiveForm.ts'
import { range, type Sheet } from './paperSlab.ts'

/**
 * The soft shadow of a sheet on the paper below it. Its outer edge has the brightness of this paper.
 *
 * @param soft how dark it is at the middle of its reach
 * @param round the radius of the corners of the sheet
 */
export function shade(sheet: Sheet, z: number, reach: number, dark: number, ground: (x: number) => number, soft = 0.36, round = 0): Patch {
  const [x, y, width, height] = [sheet.x + round, sheet.y + round, sheet.width - 2 * round, sheet.height - 2 * round]
  const steps = [0, 1 / 3, 2 / 3, 1].map((share) => (share * Math.PI) / 2)
  const along = range(x, x + width, 4)
  const [right, top] = [x + width, y + height]
  // Along the upper and the lower edge, the shadow needs places too: the page isn't as light everywhere, and a leaf that turns bends there.
  const outline = [
    ...steps.map((angle) => ({ x: right, y: top, angle })),
    ...along.slice(1, -1).reverse().map((at) => ({ x: at, y: top, angle: Math.PI / 2 })),
    ...steps.map((angle) => ({ x, y: top, angle: angle + Math.PI / 2 })),
    ...steps.map((angle) => ({ x, y, angle: angle + Math.PI })),
    ...along.slice(1, -1).map((at) => ({ x: at, y, angle: 1.5 * Math.PI })),
    ...steps.map((angle) => ({ x: right, y, angle: angle + 1.5 * Math.PI })),
    { x: right, y: top, angle: 0 },
  ]
  const inside = 0.4
  return {
    columns: outline.length, rows: 3, out: [0, 0, 1],
    at: (column, row, spot) => {
      const from = outline[column] ?? { x, y, angle: 0 }
      const away = ([-inside, reach * 0.4, reach] as const)[row as 0]
      const at = from.x + Math.cos(from.angle) * (away + round)
      Object.assign(spot, { x: at, y: from.y + Math.sin(from.angle) * (away + round) - reach * 0.32, z, tint: ground(at) * (1 - dark * ([1, soft, 0] as const)[row as 0]) })
    },
  }
}
